"""Local UI boundary. Internet access and installation changes belong to the worker."""
import asyncio
import ctypes
from ctypes import wintypes
from datetime import datetime, timezone
import hashlib
from importlib import metadata
import json
import os
import platform
import stat
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit

from aiohttp import web
import psutil

if os.name == 'nt':
    import msvcrt


def read(path, default=None):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return default


def write(path, data):
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
    os.replace(temporary, path)


def local_update_path(path, root):
    if not path.resolve().is_relative_to(root):
        raise ValueError('The update folder must stay inside this installation.')
    for item in [path, *path.parents]:
        if item == root:
            break
        if item.is_symlink() or (item.exists() and getattr(item.lstat(), 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise ValueError('Linked update folders or files are not supported.')
    return path


def support_text(text):
    text = re.sub(r'(https?://)[^\s/@]+:[^\s/@]+@', r'\1[REDACTED]@', text)
    text = re.sub(r'(?i)(authorization[\"\s]*[:=]\s*\"?)(?:Bearer|Basic)\s+[^\s\",]+', r'\1[REDACTED]', text)
    text = re.sub(r'(?i)(\b(?:token|api[_-]?key|password|secret)[\"\s]*[:=]\s*\"?)[^\s\",&]+', r'\1[REDACTED]', text)
    return re.sub(r'\b(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]+|hf_[A-Za-z0-9]{10,})\b', '[REDACTED]', text)


class UpdateService:
    def __init__(self, server, comfy, recovery):
        self.server = server
        self.recovery = recovery
        self.comfy = Path(comfy).resolve()
        self.root = self.comfy.parent
        self.home = self.root / 'RMS-Updates'
        self.runtime = self.home / 'comfy-runtime'
        self.worker = None
        self.startup_task = None
        self.maintenance = False
        self.preparing = False
        self.prompts = 0
        self.operation_since = time.time()
        if not hasattr(server, '_rms_update_gate'):
            server._rms_update_gate = asyncio.Lock()
        self.gate = server._rms_update_gate
        self.legacy_routes = False
        self.supported = (os.name == 'nt' and self.comfy.name == 'ComfyUI'
                          and Path(sys.executable).resolve() == self.root / 'python_embeded/python.exe'
                          and (self.comfy / '.git').is_dir()
                          and (self.root / 'update/update_comfyui_stable.bat').is_file())

    def busy(self):
        if self.preparing:
            return True
        if self.worker is not None and self.worker.poll() is None:
            return True
        path = self.home / 'operation.lock'
        if os.name != 'nt' or not path.exists():
            return False
        with path.open('r+b') as stream:
            try:
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError:
                return True
            msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)
        return False

    def launch(self):
        original = getattr(sys, 'orig_argv', [sys.executable, *sys.argv])
        launcher = os.environ.get('RMS_HELPER_LAUNCHER', '')
        return {'command': [sys.executable, *original[1:]], 'cwd': os.getcwd(), 'launcher': launcher}

    def install_runtime(self):
        # Keep a small updater runtime independent of the main site's packages.
        for path in [self.home, self.runtime]:
            if path.is_symlink() or (path.exists() and getattr(path.lstat(), 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
                raise ValueError('RMS-Updates must be a regular local folder.')
            path.mkdir(exist_ok=True)
        source = self.root / 'python_embeded'
        files = [p for p in source.iterdir() if p.is_file() and p.suffix.lower() in {'.exe', '.dll', '.pyd', '.zip'}]
        for item in files + [Path(__file__).with_name(name) for name in
                             ['update_worker.py', 'update_git.py', 'update_packages.py', 'update_progress.py', 'update_native.py', 'windows-git.cfg']]:
            target = self.runtime / item.name
            if target.is_symlink():
                raise ValueError('The updater runtime must not contain links.')
            if target.exists() and target.stat().st_size == item.stat().st_size and target.stat().st_mtime_ns == item.stat().st_mtime_ns:
                continue
            shutil.copy2(item, target.with_suffix(target.suffix + '.tmp'))
            os.replace(target.with_suffix(target.suffix + '.tmp'), target)
        # Git recovery must not depend on packages that pip may be replacing.
        site = source / 'Lib/site-packages'
        for name in ['pygit2', 'cffi']:
            shutil.copytree(site / name, self.runtime / name, dirs_exist_ok=True,
                            ignore=shutil.ignore_patterns('__pycache__'))
        for item in site.glob('_cffi_backend*.pyd'):
            shutil.copy2(item, self.runtime / item.name)
        libraries = list(source.glob('python[0-9]*.zip'))
        if len(libraries) != 1:
            raise ValueError('Unsupported embedded Python layout.')
        (self.runtime / (libraries[0].stem + '._pth')).write_text(libraries[0].name + '\n.\n', encoding='utf-8')
        # %~dp0 is expanded once inside quotes; paths containing spaces stay intact.
        script = '@echo off\r\n"%~dp0comfy-runtime\\python.exe" -I "%~dp0comfy-runtime\\update_worker.py" recover --root "%~dp0.."\r\npause\r\n'
        (self.home / 'Restore ComfyUI.bat').write_bytes(script.encode('ascii'))
        write(self.home / 'launch.json', self.launch())

    def state(self):
        text = (self.comfy / 'comfyui_version.py').read_text(encoding='utf-8')
        match = re.search(r'__version__\s*=\s*[\'"]([^\'"]+)', text)
        status_path = self.home / 'status.json'
        operation = read(status_path, {})
        busy = self.busy()
        recovery_required = (self.home / 'transaction.json').exists()
        if not busy and recovery_required and operation.get('phase') == 'checked':
            operation = read(self.home / 'last-operation.json', operation)
        if not busy and operation.get('phase') not in {None, 'checked', 'failed', 'restarted', 'attention'}:
            operation = {**operation, 'phase': 'interrupted', 'error': 'The updater stopped unexpectedly. Open the recovery folder.'}
        last_update = read(self.home / 'last-update.json')
        last_operation = read(self.home / 'last-operation.json', {})
        if not last_update and last_operation.get('action') == 'update' and last_operation.get('phase') == 'restarted':
            last_update = last_operation
        current = match[1] if match else '?'
        release = read(self.home / 'release.json', {})
        backup = read(self.home / 'last-backup.json')
        failed_version = operation.get('installedVersion')
        if (not failed_version and backup and operation.get('action') == 'update'
                and operation.get('started') and operation.get('updated') and backup.get('created')
                and operation.get('started', '') <= backup.get('created', '') <= operation.get('updated', '')):
            failed_version = backup.get('version')
        if (not busy and not recovery_required and operation.get('phase') == 'failed'
                and failed_version and re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', current) and failed_version != current):
            # A manual version switch makes the old failure historical; keep
            # its log, but do not present it as this installation's state.
            operation = {**operation, 'phase': 'checked', 'error': '', 'detail': ''}
        if not busy and not recovery_required and operation and status_path.stat().st_mtime < self.operation_since:
            operation = {}
        release_path = self.home / 'release.json'
        if release and release_path.stat().st_mtime < self.operation_since:
            release = {**release, 'error': '', 'checkError': '', 'checkIssue': ''}
        if release.get('latest') and re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', current) and tuple(map(int, current.split('.'))) >= tuple(map(int, release['latest'].split('.'))):
            release = {**release, 'available': False}
        return {'supported': self.supported, 'mode': 'native-batch', 'current': current,
                'release': release, 'backup': backup,
                'operation': operation, 'lastUpdate': last_update, 'busy': busy, 'progressUrl': read(self.home / 'progress.json', {}).get('url'),
                'recoveryRequired': recovery_required,
                'canStop': self.maintenance and not self.prompts and not self.server.prompt_queue.get_tasks_remaining(),
                'recoveryPath': str(self.home / 'Restore ComfyUI.bat')}

    def spawn(self, action, job=None, workflow=None):
        self.install_runtime()
        if workflow is not None:
            write(self.home / 'workflow-before-comfy-update.json', workflow)
        (self.home / 'progress.json').unlink(missing_ok=True)
        command = [str(self.runtime / 'python.exe'), '-I', str(self.runtime / 'update_worker.py'), action, '--root', str(self.root)]
        if action == 'check':
            command.append('--force-check')
        if job:
            write(self.home / 'job.json', job)
            write(self.home / 'launch.json', job['launch'])
            command += ['--job', 'job.json']
        with (self.home / 'worker.log').open('ab') as log:
            self.worker = subprocess.Popen(command, cwd=self.home, stdin=subprocess.DEVNULL, stdout=log,
                                           stderr=subprocess.STDOUT, close_fds=True, creationflags=subprocess.CREATE_NO_WINDOW)

    def process_records(self):
        # psutil can lose the mount path for a volume without a drive letter.
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        kernel.OpenProcess.restype = wintypes.HANDLE
        kernel.QueryFullProcessImageNameW.argtypes = (wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD))
        kernel.QueryFullProcessImageNameW.restype = wintypes.BOOL
        kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
        kernel.CloseHandle.restype = wintypes.BOOL
        python = (self.root / 'python_embeded').resolve()
        records = []
        recovery = self.recovery['process']
        recovery_pid = recovery.pid if recovery is not None and recovery.poll() is None else None
        for process in psutil.process_iter(['name']):
            try:
                if process.info['name'].casefold() not in {'python.exe', 'pythonw.exe'}:
                    continue
                handle = kernel.OpenProcess(0x1000, False, process.pid)
                if not handle:
                    error = ctypes.get_last_error()
                    if error == 87:  # The process exited after enumeration.
                        continue
                    raise ctypes.WinError(error)
                try:
                    name = ctypes.create_unicode_buffer(32768)
                    size = wintypes.DWORD(len(name))
                    if not kernel.QueryFullProcessImageNameW(handle, 0, name, ctypes.byref(size)):
                        raise ctypes.WinError(ctypes.get_last_error())
                    if Path(name.value).resolve().parent == python:
                        records.append({'pid': process.pid, 'created': process.create_time()})
                finally:
                    kernel.CloseHandle(handle)
            except psutil.NoSuchProcess:
                continue
        records.sort(key=lambda record: record['pid'] != recovery_pid)
        return records

    def export_logs(self):
        folder = local_update_path(self.home / 'Logs', self.root)
        folder.mkdir(parents=True, exist_ok=True)
        destination = local_update_path(folder / 'Logs.txt', self.root)
        sections = ['RMS / ComfyUI update logs', 'Created (UTC): ' + datetime.now(timezone.utc).isoformat(),
                    'Windows: ' + platform.platform(), 'Python: ' + sys.version,
                    'Python executable: ' + sys.executable, 'Portable: ' + str(self.root),
                    'Updater source: ' + str(Path(__file__)),
                    'Manual updater: update/update_comfyui_stable.bat',
                    'Recovery launcher: RMS-Updates/Restore ComfyUI.bat']
        for name in ['pygit2', 'cffi', 'psutil', 'pip']:
            try:
                version = metadata.version(name)
            except metadata.PackageNotFoundError:
                version = 'not found'
            sections.append(name + ': ' + version)
        for label, base in [('node', Path(__file__).parent), ('worker runtime', self.runtime)]:
            for name in ['update_service.py', 'update_worker.py', 'update_git.py']:
                file = local_update_path(base / name, base) if label == 'node' else local_update_path(base / name, self.root)
                if file.is_file():
                    sections.append(f'{label}/{name} SHA256: ' + hashlib.sha256(file.read_bytes()).hexdigest())
        files = [('ComfyUI version', self.comfy / 'comfyui_version.py'),
                 ('Updater package', Path(__file__).parents[2] / 'RELEASE_MANIFEST.json'),
                 ('Worker pygit2 version', self.runtime / 'pygit2/_build.py')]
        files += [(name, self.home / name) for name in
                  ['status.json', 'last-operation.json', 'last-update.json', 'release.json',
                   'last-backup.json', 'transaction.json', 'process-check.json', 'local-changes.json',
                   'git-leftovers.json', 'worker.log', 'operation.log']]
        files += [('Multinode/' + name, self.home / 'Multinode' / name) for name in
                  ['release.json', 'check.json', 'status.json', 'pending.json', 'last-good.json', 'operation.log']]
        for name in ['transaction.json', 'last-backup.json']:
            try:
                record = read(local_update_path(self.home / name, self.root), {})
            except (OSError, ValueError):
                continue
            identifier = record.get('id') if isinstance(record, dict) else None
            if isinstance(identifier, str) and re.fullmatch(r'[0-9]{8}T[0-9]{6}-[a-f0-9]{8}', identifier):
                entry = ('Restore point ' + identifier, self.home / 'points' / identifier / 'manifest.json')
                if entry not in files:
                    files.append(entry)
        for label, file in files:
            sections.append('\n===== ' + label + ' =====')
            try:
                boundary = Path(__file__).parents[2] if label == 'Updater package' else self.root
                local_update_path(file, boundary)
                with file.open('rb') as stream:
                    size = os.fstat(stream.fileno()).st_size
                    limit = 2 * 1024 * 1024
                    stream.seek(max(0, size - limit))
                    body = stream.read(limit).decode('utf-8-sig', errors='replace')
                sections.append('Modified (UTC): ' + datetime.fromtimestamp(file.stat().st_mtime, timezone.utc).isoformat())
                if size > limit:
                    sections.append('[Only the last 2 MiB of this file are included]')
                sections.append(support_text(body))
            except FileNotFoundError:
                sections.append('[Not created]')
            except (OSError, ValueError) as error:
                sections.append('[Could not include file: ' + str(error) + ']')
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(dir=folder, suffix='.tmp', delete=False) as stream:
                temporary = Path(stream.name)
                stream.write(('\n'.join(sections) + '\n').encode('utf-8-sig'))
            os.replace(temporary, destination)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
        return folder

    async def start(self, data, url):
        async with self.gate:
            if not self.supported:
                raise ValueError('Updates require the Windows portable installation.')
            if self.busy():
                raise ValueError('Another check/update/restore is already running.')
            action = data.get('action')
            if action == 'open-logs':
                folder = await asyncio.to_thread(self.export_logs)
                os.startfile(folder)
                return
            if action == 'open-manual-update':
                batch = local_update_path(self.root / 'update/update_comfyui_stable.bat', self.root)
                if not batch.is_file():
                    raise ValueError('update_comfyui_stable.bat was not found in the update folder.')
                os.startfile(batch.parent)
                return
            if action == 'open-folder':
                self.home.mkdir(exist_ok=True)
                os.startfile(self.home)
                return
            if action not in {'check', 'update', 'restore'}:
                raise ValueError('Unknown update action.')
            if action == 'check':
                self.operation_since = time.time()
            job = None
            workflow = data.get('workflow')
            if workflow is not None and (not isinstance(workflow, dict) or not isinstance(workflow.get('nodes'), list)):
                raise ValueError('Save the active workflow before updating.')
            if action != 'check':
                if (self.home / 'transaction.json').exists():
                    raise ValueError('Close ComfyUI and run Restore ComfyUI.bat to recover the interrupted operation.')
                if self.prompts or self.server.prompt_queue.get_tasks_remaining():
                    raise ValueError('Finish or clear the generation queue first.')
                release = read(self.home / 'release.json', {})
                backup = read(self.home / 'last-backup.json')
                if action == 'update' and (not release.get('available') or release.get('error')
                                           or data.get('target') != release.get('target') or data.get('commit') != release.get('commit')):
                    raise ValueError('Check for updates again before installing.')
                if action == 'restore' and (not backup or data.get('backup') != backup['id']):
                    raise ValueError('No matching completed backup is available.')
                self.maintenance = True
                job = {'launch': {**self.launch(), 'url': url}, 'processes': self.process_records(), 'url': url,
                       'notBefore': time.time() + 2,
                       'target': release.get('target'), 'commit': release.get('commit'), 'backup': data.get('backup')}
            try:
                self.preparing = True
                await asyncio.to_thread(self.spawn, action, job, workflow)
                if job:
                    for _ in range(40):
                        if (self.home / 'progress.json').exists() or not self.busy():
                            break
                        await asyncio.sleep(.1)
            except Exception:
                self.maintenance = False
                raise
            finally:
                self.preparing = False


def register_routes(server, service, prefix):
    def allowed(request):
        return (request.remote in {'127.0.0.1', '::1', '::ffff:127.0.0.1'}
                and urlsplit('http://' + request.host).hostname in {'127.0.0.1', 'localhost', '::1'}
                and request.headers.get('Sec-Fetch-Site', 'same-origin') in {'same-origin', 'none'}
                and (not request.headers.get('Origin') or urlsplit(request.headers['Origin']).netloc == request.host))

    @server.routes.get(prefix + '/state')
    async def state(request):
        if not allowed(request):
            raise web.HTTPForbidden()
        return web.json_response(await asyncio.to_thread(service.state), headers={'Cache-Control': 'no-store'})

    @server.routes.post(prefix + '/action')
    async def action(request):
        legacy = prefix == '/rms-helper/update'
        header, value = ('X-RMS-Helper-Action', 'update') if legacy else ('X-RMS-Update', 'local')
        if not allowed(request) or request.headers.get(header) != value:
            raise web.HTTPForbidden()
        try:
            data = await request.json()
            if not isinstance(data, dict):
                raise ValueError('Expected an update action.')
            if not legacy and data.get('action') in {'update', 'restore'} and not isinstance(data.get('workflow'), dict):
                raise ValueError('Save the active workflow before updating.')
            await service.start(data, 'http://127.0.0.1:' + str(request.url.port))
        except (ValueError, OSError, RuntimeError, psutil.Error) as error:
            return web.json_response({'error': str(error)}, status=409)
        return web.json_response(await asyncio.to_thread(service.state), headers={'Cache-Control': 'no-store'})


def register(server, comfy, recovery, legacy=False):
    existing = getattr(server, '_rms_comfy_updater_v1', None)
    if existing is not None:
        if legacy and not existing.legacy_routes:
            register_routes(server, existing, '/rms-helper/update')
            existing.legacy_routes = True
        return existing
    service = UpdateService(server, comfy, recovery)
    server._rms_comfy_updater_v1 = service
    register_routes(server, service, '/rms/comfy-update')
    if legacy:
        register_routes(server, service, '/rms-helper/update')
        service.legacy_routes = True

    @web.middleware
    async def maintenance(request, handler):
        prompt = request.method == 'POST' and request.path in {'/prompt', '/api/prompt'}
        if service.maintenance and not service.busy():
            service.maintenance = False
        if service.maintenance and request.method != 'GET' and not request.path.startswith(('/rms/comfy-update/', '/rms-helper/update/')):
            return web.json_response({'error': 'ComfyUI is preparing an update/restore. Please wait.'}, status=503)
        if prompt:
            service.prompts += 1
        try:
            return await handler(request)
        finally:
            if prompt:
                service.prompts -= 1
    server.app.middlewares.append(maintenance)

    async def deferred_check():
        await asyncio.sleep(8)
        if service.busy() or (service.home / 'transaction.json').exists():
            return
        try:
            await service.start({'action': 'check'}, '')
        except (ValueError, OSError):
            # Startup must still succeed if the updater folder is unavailable.
            pass

    async def startup(_):
        if service.supported:
            service.startup_task = asyncio.create_task(deferred_check())

    async def cleanup(_):
        if service.startup_task:
            service.startup_task.cancel()
            await asyncio.gather(service.startup_task, return_exceptions=True)
    server.app.on_startup.append(startup)
    server.app.on_cleanup.append(cleanup)
    return service
