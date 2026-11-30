"""External portable updater. Runs from its own Python, outside ComfyUI.

Git restore points and cached wheels keep rollback small. Preparation finishes
before ComfyUI is stopped; an interrupted install is recoverable offline.
"""
import argparse
import contextlib
import ctypes
from ctypes import wintypes
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import stat
import subprocess
import sys
import tempfile
import time
import urllib.request
from urllib.parse import urlsplit
import uuid

import pygit2

import update_packages
import update_native
from update_progress import ProgressServer

if os.name == 'nt':
    import msvcrt

STABLE_ORIGIN = 'https://github.com/Comfy-Org/ComfyUI.git'
CHECK_INTERVAL = 3600
ID_PATTERN = r'[0-9]{8}T[0-9]{6}-[a-f0-9]{8}'


def now():
    return datetime.now(timezone.utc).isoformat()


def read_json(path, default=None):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return default


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + '.tmp')
    with temporary.open('w', encoding='utf-8') as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)
        stream.flush()
        os.fsync(stream.fileno())
    for attempt in range(20):
        try:
            os.replace(temporary, path)
            break
        except PermissionError as error:
            # Windows readers briefly hold status.json without delete sharing.
            if getattr(error, 'winerror', None) not in {5, 32, 33} or attempt == 19:
                raise
            time.sleep(0.05)


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def plain(path):
    info = path.lstat()
    if path.is_symlink() or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError(f'Linked folders/files are not supported in the backup: {path}')
    return info


def confined(base, relative):
    path = base / relative
    if not path.resolve().is_relative_to(base.resolve()) or path.resolve() == base.resolve():
        raise ValueError('Path is outside the update directory.')
    current = path
    while current != base:
        if current.exists() or current.is_symlink():
            plain(current)
        current = current.parent
    return path


def update_home(root):
    home = confined(root, 'RMS-Updates')
    home.mkdir(exist_ok=True)
    return home


def restore_point(root, identifier):
    if not re.fullmatch(ID_PATTERN, identifier):
        raise ValueError('Invalid restore point identifier.')
    folder = confined(update_home(root), 'points/' + identifier)
    manifest = read_json(folder / 'manifest.json')
    if not manifest or manifest.get('format') != 2 or manifest.get('root') != str(root):
        raise ValueError('This restore point does not belong to this installation.')
    update_packages.verify(folder, manifest['packages'], restore=True)
    verify_database(folder, manifest)
    if 'updater' in manifest:
        update_native.verify(root, folder, manifest['updater'])
    return folder, manifest


def database_path(root, launch):
    if any(arg.split('=')[0] in {'--database-url', '--user-directory', '--base-directory'} for arg in launch['command']):
        raise ValueError('Automatic database rollback requires the default ComfyUI user/database paths.')
    return confined(root, 'ComfyUI/user/comfyui.db')


def snapshot_database(source, folder):
    if not source.exists():
        return {'present': False}
    target = folder / 'core-database.sqlite'
    with contextlib.closing(sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True)) as connection:
        with contextlib.closing(sqlite3.connect(target)) as output:
            connection.backup(output)
    return {'present': True, 'sha256': digest(target)}


def verify_database(folder, manifest):
    if 'database' not in manifest:
        raise ValueError('This restore point has no database snapshot. Recovery needs the pre-update database.')
    if manifest['database']['present'] and digest(confined(folder, 'core-database.sqlite')) != manifest['database']['sha256']:
        raise ValueError('The saved ComfyUI database failed verification.')


def restore_database(root, folder, manifest):
    verify_database(folder, manifest)
    live = database_path(root, manifest['launch'])
    live.parent.mkdir(parents=True, exist_ok=True)
    staged = folder / 'database-restore.tmp'
    if manifest['database']['present']:
        shutil.copy2(folder / 'core-database.sqlite', staged)
    # Keep the newer catalog, including WAL data, rather than discarding it.
    archived = folder / ('database-after-restore-' + uuid.uuid4().hex[:8])
    archived.mkdir()
    for suffix in ['', '-wal', '-shm']:
        path = Path(str(live) + suffix)
        if path.exists():
            plain(path)
            os.replace(path, archived / path.name)
    if manifest['database']['present']:
        os.replace(staged, live)


@contextlib.contextmanager
def operation_lock(home):
    # flock is unnecessary here: this updater deliberately supports Windows only.
    with (home / 'operation.lock').open('a+b') as stream:
        if stream.tell() == 0:
            stream.write(b'0')
            stream.flush()
        stream.seek(0)
        try:
            msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise RuntimeError('Another update/check/restore is already running.') from None
        try:
            yield
        finally:
            stream.seek(0)
            msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)


def release_info():
    # The stock --stable script selects the highest numeric Git tag, which can
    # be newer than the release with downloadable Portable archives.
    # A redirected TEMP can be a shared/RAM drive without per-user ownership.
    local = os.environ.get('LOCALAPPDATA') if os.name == 'nt' else None
    with tempfile.TemporaryDirectory(prefix='rms-stable-tags-', dir=local) as folder:
        repo = pygit2.init_repository(folder, bare=True)
        connect_timeout, server_timeout = pygit2.settings.server_connect_timeout, pygit2.settings.server_timeout
        try:
            pygit2.settings.server_connect_timeout = 20000
            pygit2.settings.server_timeout = 30000
            refs = {head.name: str(head.oid) for head in repo.remotes.create_anonymous(STABLE_ORIGIN).list_heads()}
        finally:
            repo.free()
            pygit2.settings.server_connect_timeout = connect_timeout
            pygit2.settings.server_timeout = server_timeout
    tags = [name for name in refs if re.fullmatch(r'refs/tags/v[0-9]+\.[0-9]+\.[0-9]+', name)]
    if not tags:
        raise ValueError('GitHub did not return a stable ComfyUI tag.')
    selected = max(tags, key=lambda name: tuple(map(int, name.removeprefix('refs/tags/v').split('.'))))
    tag = selected.removeprefix('refs/tags/')
    commit = refs.get(selected + '^{}', refs[selected])
    if not re.fullmatch(r'[0-9a-f]{40}', commit):
        raise ValueError('Invalid release commit.')
    return {'latest': tag[1:], 'tag': tag, 'target': commit, 'source': 'git-stable-tags',
            'url': 'https://github.com/Comfy-Org/ComfyUI/tree/' + tag}


def run(command, cwd, log=None, timeout=1800):
    options = {'cwd': str(cwd), 'stdin': subprocess.DEVNULL, 'timeout': timeout,
               'creationflags': subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0}
    if log:
        result = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, **options)
        if result.returncode:
            raise RuntimeError(f'{Path(command[0]).name} failed ({result.returncode}). See operation.log.')
        return ''
    result = subprocess.run(command, capture_output=True, text=True, encoding='utf-8', errors='replace', **options)
    if result.returncode:
        raise RuntimeError(result.stderr.strip()[-2000:] or f'Command failed: {result.returncode}')
    return result.stdout


def git(root, action, *arguments):
    return json.loads(run([sys.executable, '-I', str(Path(__file__).with_name('update_git.py')),
                           action, str(root / 'ComfyUI'), *arguments], root, timeout=300))


def inspect_installation(root):
    return git(root, 'inspect')



def check(root, home, force=False):
    current = inspect_installation(root)
    cached = read_json(home / 'release.json', {})
    if cached.get('source') != 'git-stable-tags':
        cached = {}
    timestamp = time.time()
    try:
        checked = datetime.fromisoformat(cached.get('checked', '')).timestamp()
    except (ValueError, TypeError):
        checked = 0
    usable = bool(checked and re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', cached.get('latest', ''))
                  and cached.get('tag') == 'v' + cached['latest']
                  and re.fullmatch(r'[0-9a-f]{40}', cached.get('target', '')))
    result = {**cached, **current, 'source': 'git-stable-tags', 'cached': True}
    # A failed check must not invalidate an already verified release/commit pair.
    if usable and result.get('error'):
        result['checkError'] = result['error']
        result['checkIssue'] = 'unavailable'
    next_check = max(cached.get('nextCheckAt', 0), checked + CHECK_INTERVAL if usable else 0)
    if force or timestamp >= next_check:
        result['attempted'] = now()
        try:
            latest = release_info()
        except (OSError, ValueError, KeyError, pygit2.GitError) as error:
            result.update(checkError=str(error), checkIssue='unavailable', nextCheckAt=timestamp + 300)
        else:
            result.update(latest, checked=now(), checkError='', checkIssue='', cached=False,
                          nextCheckAt=timestamp + CHECK_INTERVAL)
            usable = True
    else:
        result['nextCheckAt'] = next_check
    result['available'] = bool(usable and tuple(map(int, result['latest'].split('.'))) > tuple(map(int, current['current'].split('.'))))
    result['error'] = '' if usable else result.get('checkError') or result.get('error') or 'No verified release is available yet.'
    write_json(home / 'release.json', result)
    return result


class _ProcessEntry(ctypes.Structure):
    _fields_ = [('dwSize', wintypes.DWORD), ('cntUsage', wintypes.DWORD),
                ('th32ProcessID', wintypes.DWORD), ('th32DefaultHeapID', ctypes.c_size_t),
                ('th32ModuleID', wintypes.DWORD), ('cntThreads', wintypes.DWORD),
                ('th32ParentProcessID', wintypes.DWORD), ('pcPriClassBase', wintypes.LONG),
                ('dwFlags', wintypes.DWORD), ('szExeFile', wintypes.WCHAR * 260)]


def portable_processes(root):
    # Toolhelp works even when WMI's Win32_Process class is unavailable.
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateToolhelp32Snapshot.argtypes = (wintypes.DWORD, wintypes.DWORD)
    kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    for name in ('Process32FirstW', 'Process32NextW'):
        function = getattr(kernel, name)
        function.argtypes = (wintypes.HANDLE, ctypes.POINTER(_ProcessEntry))
        function.restype = wintypes.BOOL
    kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.QueryFullProcessImageNameW.argtypes = (wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD))
    kernel.QueryFullProcessImageNameW.restype = wintypes.BOOL
    kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    kernel.CloseHandle.restype = wintypes.BOOL
    snapshot = kernel.CreateToolhelp32Snapshot(0x2, 0)
    if snapshot == wintypes.HANDLE(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    processes = []
    python = (root / 'python_embeded').resolve()
    try:
        entry = _ProcessEntry()
        entry.dwSize = ctypes.sizeof(entry)
        present = kernel.Process32FirstW(snapshot, ctypes.byref(entry))
        while present:
            if entry.szExeFile.casefold() in {'python.exe', 'pythonw.exe'}:
                handle = kernel.OpenProcess(0x1000, False, entry.th32ProcessID)
                if not handle:
                    error = ctypes.get_last_error()
                    if error != 87:  # The process may have exited since the snapshot.
                        raise OSError(f'Cannot inspect Python process {entry.th32ProcessID}: {ctypes.WinError(error)}')
                else:
                    try:
                        name = ctypes.create_unicode_buffer(32768)
                        size = wintypes.DWORD(len(name))
                        if not kernel.QueryFullProcessImageNameW(handle, 0, name, ctypes.byref(size)):
                            raise ctypes.WinError(ctypes.get_last_error())
                        if Path(name.value).resolve().is_relative_to(python):
                            processes.append(entry.th32ProcessID)
                    finally:
                        kernel.CloseHandle(handle)
            present = kernel.Process32NextW(snapshot, ctypes.byref(entry))
        if ctypes.get_last_error() != 18:  # ERROR_NO_MORE_FILES
            raise ctypes.WinError(ctypes.get_last_error())
    finally:
        kernel.CloseHandle(snapshot)
    return processes


def check_processes(root, expected):
    running = portable_processes(root)
    unexpected = sorted(set(running) - {p['pid'] for p in expected})
    write_json(update_home(root) / 'process-check.json', {
        'checked': now(), 'expected': expected, 'running': running, 'unexpected': unexpected})
    if unexpected:
        raise ValueError('Another process uses this portable Python (PID: ' + ', '.join(map(str, unexpected))
                         + '). Close it before updating/restoring. Details: RMS-Updates/process-check.json.')


def stop_process(record, root):
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    kernel.QueryFullProcessImageNameW.argtypes = (wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD))
    kernel.GetProcessTimes.argtypes = (wintypes.HANDLE,) + (ctypes.POINTER(wintypes.FILETIME),) * 4
    kernel.TerminateProcess.argtypes = (wintypes.HANDLE, wintypes.UINT)
    kernel.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
    handle = kernel.OpenProcess(0x1000 | 0x0001 | 0x00100000, False, record['pid'])
    if not handle:
        if ctypes.get_last_error() == 87:
            return
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        name = ctypes.create_unicode_buffer(32768)
        size = wintypes.DWORD(len(name))
        times = [wintypes.FILETIME() for _ in range(4)]
        if not kernel.QueryFullProcessImageNameW(handle, 0, name, ctypes.byref(size)) or not kernel.GetProcessTimes(handle, *[ctypes.byref(t) for t in times]):
            raise ctypes.WinError(ctypes.get_last_error())
        created = ((times[0].dwHighDateTime << 32) | times[0].dwLowDateTime) / 10000000 - 11644473600
        if not Path(name.value).resolve().is_relative_to(root / 'python_embeded') or abs(created - record['created']) > .01:
            raise ValueError('ComfyUI process identity changed. Nothing was stopped.')
        if not kernel.TerminateProcess(handle, 0) or kernel.WaitForSingleObject(handle, 15000) != 0:
            raise OSError('Could not stop ComfyUI. No files were replaced.')
    finally:
        kernel.CloseHandle(handle)


def validate_launch(root, launch):
    command = launch['command']
    if not isinstance(command, list) or not command or not all(isinstance(a, str) for a in command):
        raise ValueError('Invalid saved launch command.')
    if Path(command[0]).resolve() != root / 'python_embeded/python.exe' or not Path(launch['cwd']).resolve().is_relative_to(root):
        raise ValueError('The saved launch must belong to this portable installation.')
    if not any(a.replace('\\', '/').endswith('main.py') for a in command[1:]):
        raise ValueError('No ComfyUI entry point in the launch command.')


def restart(root, launch):
    validate_launch(root, launch)
    command = launch['command']
    launcher = launch.get('launcher')
    console = root / 'ComfyUI/user/rms-launch/runtime/console_launcher.py'
    if launcher and console.is_file() and Path(launcher).is_file() and Path(launcher).resolve().is_relative_to(root):
        installation = hashlib.sha256(str(root / 'ComfyUI').casefold().encode('utf-8')).hexdigest()[:16]
        command = [command[0], '-I', str(console), launcher, 'RMS.Helper.ComfyUI.' + installation]
    return subprocess.Popen(command, cwd=launch['cwd'], close_fds=True, creationflags=subprocess.CREATE_NEW_CONSOLE)


def local_url(url):
    parsed = urlsplit(url)
    if parsed.scheme != 'http' or parsed.hostname != '127.0.0.1' or parsed.path or not parsed.port:
        raise ValueError('Invalid local ComfyUI address.')
    return url + '/rms/comfy-update/state'


def assert_idle(url):
    with urllib.request.urlopen(local_url(url), timeout=5) as response:
        if json.load(response).get('canStop') is not True:
            raise ValueError('ComfyUI is no longer idle. Nothing was stopped.')


def wait_ready(url, version, timeout=180):
    endpoint = local_url(url)
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(endpoint, timeout=3) as response:
                if json.load(response).get('current') == version:
                    return True
        except (OSError, ValueError):
            pass
        time.sleep(2)
    return False


def restore_versions(root, folder, manifest, report):
    report('restoring')
    verify_database(folder, manifest)
    update_packages.apply(root, folder, manifest['packages'], restore=True)
    git(root, 'recover', manifest['version']['commit'], manifest['version'].get('head') or '')
    if 'updater' in manifest:
        update_native.restore(root, folder, manifest['updater'])
    restore_database(root, folder, manifest)


def execute(root, action, job, report):
    home = update_home(root)
    journal = home / 'transaction.json'
    launch = job['launch']
    validate_launch(root, launch)
    database = database_path(root, launch)
    stopped = False
    changed = False
    try:
        if journal.exists():
            raise ValueError('An interrupted update must be recovered first. Run Restore ComfyUI.bat.')
        current = inspect_installation(root)
        if action == 'update':
            release = read_json(home / 'release.json', {})
            if not release.get('available') or release.get('error') or release.get('target') != job.get('target') or current['commit'] != job.get('commit'):
                raise ValueError('The installed/available version changed. Check for updates again.')
        if action == 'update' and current['modified']:
            # RMS Setup archive updates used to leave the old .git in place.
            # Align only an exact official release, never an arbitrary dirty tree.
            write_json(home / 'local-changes.json', current)
            if current.get('headVersion') and current['headVersion'] != current['current'] and current['commit'] == job.get('commit'):
                report('baseline')
                current = git(root, 'align-installed', current['commit'])
                job = {**job, 'commit': current['commit']}
                # Keep retries coherent even if package preparation later fails.
                write_json(home / 'release.json', {**release, **current})
        if current['modified']:
            write_json(home / 'local-changes.json', current)
            raise ValueError('Local ComfyUI code changes must be resolved first: ' + ', '.join(current['modified'][:6])
                             + f" ({len(current['modified'])} files). Details: RMS-Updates/local-changes.json. No files were overwritten.")
        check_processes(root, job.get('processes', []))
        if action == 'update':
            release = read_json(home / 'release.json', {})
            if not release.get('available') or release.get('error') or release.get('target') != job.get('target') or current['commit'] != job.get('commit'):
                raise ValueError('The installed/available version changed. Check for updates again.')
            # A cached check is sufficient for the UI, not for preparing the
            # packages which the stock batch will request now.
            latest = release_info()
            release = {**release, **latest, **current, 'checked': now(), 'nextCheckAt': time.time() + CHECK_INTERVAL,
                       'cached': False, 'error': '', 'checkError': '', 'checkIssue': ''}
            release['available'] = tuple(map(int, release['latest'].split('.'))) > tuple(map(int, current['current'].split('.')))
            write_json(home / 'release.json', release)
            if not release['available']:
                raise ValueError('ComfyUI already has the current stable version. Nothing was installed.')
            report('fetching', detail='ComfyUI ' + release['latest'])
            requirements = git(root, 'fetch', release['tag'], release['target'])
            git(root, 'check-native')
            # The standard stable updater installs requirements.txt only.
            requirements.pop('manager_requirements.txt', None)
            identifier = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S-') + uuid.uuid4().hex[:8]
            folder = confined(home, 'points/' + identifier)
            packages = update_packages.prepare(root, folder, requirements, report)
            updater = update_native.prepare(root, folder, current.get('trackedData', []))
            # Git objects and wheels are ready; no live files have changed yet.
            if inspect_installation(root) != current:
                raise ValueError('ComfyUI changed while preparing the update. Nothing was installed.')
            report('checkpoint')
            reference = git(root, 'checkpoint', identifier, current['commit'])
            manifest = {'format': 2, 'id': identifier, 'root': str(root), 'created': now(),
                        'version': current, 'reference': reference, 'launch': launch, 'packages': packages, 'updater': updater}
            write_json(folder / 'manifest.json', manifest)
            update_packages.verify(folder, packages)
            update_native.verify(root, folder, updater, unchanged=True)
            version = release['latest']
        else:
            report('verifying')
            folder, manifest = restore_point(root, job['backup'])
            identifier = manifest['id']
            version = manifest['version']['current']
        check_processes(root, job.get('processes', []))
        time.sleep(max(0, job.get('notBefore', 0) - time.time()))
        if job.get('processes'):
            assert_idle(job['url'])
        report('stopping')
        stopped = True
        for record in job.get('processes', []):
            stop_process(record, root)
        if portable_processes(root):
            raise ValueError('Portable Python is still running. Nothing was installed.')
        # Recheck after shutdown, before making the transaction recoverable.
        if inspect_installation(root) != current:
            raise ValueError('ComfyUI changed before shutdown. Nothing was installed.')
        if action == 'update':
            update_packages.assert_current(root, packages)
            update_native.verify(root, folder, updater, unchanged=True)
            leftovers = git(root, 'prepare-native')
            write_json(home / 'git-leftovers.json', leftovers)
            manifest['database'] = snapshot_database(database, folder)
            write_json(folder / 'manifest.json', manifest)
        write_json(journal, {'format': 2, 'id': identifier, 'launch': launch})
        changed = True
        if action == 'update':
            write_json(home / 'last-backup.json', {'format': 2, 'id': identifier,
                       'version': current['current'], 'created': manifest['created']})
            report('installing', detail='Standard update_comfyui_stable.bat')
            (folder / 'data-restore-pending').touch()
            update_native.run(root, folder, packages)
            update_native.restore_data(root, folder, updater)
            installed = inspect_installation(root)
            if installed['commit'] != release['target'] or installed['current'] != version:
                raise ValueError(f"The standard updater installed {installed['current']}, expected {version}. See operation.log.")
            update_packages.verify_installed(root, packages)
        else:
            restore_versions(root, folder, manifest, report)
        report('starting')
        restart(root, launch)
        journal.unlink()
        changed = False
        url = job.get('url') or launch.get('url')
        ready = wait_ready(url, version) if url else False
        report('restarted' if ready else 'attention', version=version)
    except Exception as error:
        if changed:
            if portable_processes(root):
                raise RuntimeError('The updater still has running Python processes. Close them and run Restore ComfyUI.bat.') from error
            # Leave the journal intact if recovery itself fails.
            restore_versions(root, folder, manifest, report)
            journal.unlink()
        if stopped and not portable_processes(root):
            restart(root, launch)
        raise error


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['check', 'update', 'restore', 'recover'])
    parser.add_argument('--root', required=True)
    parser.add_argument('--job')
    parser.add_argument('--force-check', action='store_true')
    options = parser.parse_args()
    if os.name != 'nt':
        raise ValueError('The updater supports Windows portable installations only.')
    root = Path(options.root).resolve()
    home = update_home(root)
    progress = None
    result_code = 0
    with operation_lock(home):
        started = now()
        def report(phase, error='', detail='', version=''):
            data = {'action': options.action, 'phase': phase, 'error': error, 'detail': detail,
                    'started': started, 'updated': now()}
            if version:
                data['version'] = version
            version_file = root / 'ComfyUI/comfyui_version.py'
            if phase in {'failed', 'restarted', 'attention'} and options.action != 'check' and version_file.is_file():
                text = version_file.read_text(encoding='utf-8')
                match = re.search(r'__version__\s*=\s*[\'\"]([^\'\"]+)', text)
                if match:
                    data['installedVersion'] = match[1]
            write_json(home / 'status.json', data)
            if options.action != 'check':
                write_json(home / 'last-operation.json', data)
            if options.action == 'update' and phase == 'restarted':
                write_json(home / 'last-update.json', data)
            print(phase + (': ' + error if error else '') + (' ' + detail if detail else ''), flush=True)
        try:
            if options.action == 'check':
                report('checking')
                result = check(root, home, force=options.force_check)
                report('failed' if result['error'] else 'checked', result['error'])
            elif options.action == 'recover':
                if portable_processes(root):
                    raise ValueError('Close ComfyUI and its launch window first, then try again.')
                transaction = read_json(home / 'transaction.json')
                backup = transaction or read_json(home / 'last-backup.json')
                if not backup or backup.get('format') != 2:
                    raise ValueError('No Git restore point is available yet.')
                folder, manifest = restore_point(root, backup['id'])
                print('Restore ComfyUI ' + manifest['version']['current'] + ' and its changed dependencies?')
                if input('Type RESTORE to continue: ').strip() != 'RESTORE':
                    return 0
                write_json(home / 'transaction.json', {'format': 2, 'id': manifest['id'], 'launch': manifest['launch']})
                restore_versions(root, folder, manifest, report)
                (home / 'transaction.json').unlink(missing_ok=True)
                restart(root, manifest['launch'])
                report('restarted')
            else:
                job = read_json(confined(home, options.job))
                report('preflight')
                progress = ProgressServer(home, job['url'])
                write_json(home / 'progress.json', {'url': progress.url, 'pid': os.getpid()})
                execute(root, options.action, job, report)
        except Exception as error:
            report('failed', str(error))
            if options.action == 'check':
                result = read_json(home / 'release.json', {})
                write_json(home / 'release.json', {**result, 'available': False, 'error': str(error)})
            print(str(error), file=sys.stderr)
            result_code = 1
        finally:
            if progress:
                # Give the disconnected browser one polling interval to read the final status.
                time.sleep(6)
                progress.close()
    return result_code


if __name__ == '__main__':
    raise SystemExit(main())
