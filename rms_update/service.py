"""Local API, cached release discovery and the ComfyUI maintenance boundary."""
import asyncio
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from urllib.parse import urlsplit

from aiohttp import web
import psutil
from . import core, launch, workflows

TERMINAL = {'complete', 'restored', 'rolled_back', 'error'}
AUTO_CHECK_INTERVAL = 30 * 60


def cache(path, default=None):
    """Optional status/cache damage must never prevent the node from loading."""
    try:
        result = core.read(path, default)
        return default if isinstance(default, dict) and not isinstance(result, dict) else result
    except (OSError, ValueError):
        return default


def cached_release(path):
    release = cache(path)
    try:
        core.version(release['version'])
    except (ValueError, KeyError, TypeError):
        return None
    return release


class Service:
    def __init__(self, server, node, comfy, port, test_origin=None):
        self.server, self.node, self.comfy = server, Path(node).resolve(), Path(comfy).resolve()
        self.port, self.test_origin = port, test_origin
        self.home = self.comfy.parent / 'RMS-Updates/Multinode'
        self.worker = None
        self.preparing = False
        self.prompts = 0
        self.maintenance = False
        self.checking = False
        self.first_check = True
        self.operation_since = time.time()
        if not hasattr(server, '_rms_update_gate'):
            server._rms_update_gate = asyncio.Lock()
        self.gate = server._rms_update_gate
        self.error = ''
        self.reason = ''
        self.current = None
        try:
            self.current = core.installation(self.node, base=self.comfy.parent)
            if os.name != 'nt' or Path(sys.executable).resolve() != self.comfy.parent / 'python_embeded/python.exe':
                raise ValueError('Internal updates currently support Windows Portable only.')
        except (OSError, ValueError, KeyError, TypeError) as error:
            self.reason = str(error)
        self.supported = self.current is not None and not self.reason
        self.release = cached_release(self.home / 'release.json') if self.supported else None
        self.maintenance = bool(self.supported and (self.home / 'pending.json').exists())

    def busy(self):
        if self.preparing:
            return True
        status = cache(self.home / 'status.json', {})
        if self.worker and self.worker.poll() is None and status.get('phase') not in TERMINAL:
            return True
        if self.supported and (self.home / 'operation.lock').exists():
            try:
                with core.lock(self.home, base=self.comfy.parent):
                    pass
            except RuntimeError:
                return True  # Also recognizes a worker from before the server restart.
        return False

    def state(self, user_root=None):
        if self.supported:
            self.release = cached_release(self.home / 'release.json') or self.release
        pending = self.supported and (self.home / 'pending.json').exists()
        status_path = self.home / 'status.json'
        operation = cache(status_path, {}) if self.supported else {}
        running = self.busy()
        if operation and not running and not pending and status_path.stat().st_mtime < self.operation_since:
            operation = {}
        version = self.current['version'] if self.current else None
        available = bool(self.release and version and core.version(self.release['version']) > core.version(version))
        return {'supported': self.supported, 'reason': self.reason, 'current': version, 'pid': os.getpid(),
                'release': {**self.release, 'available': available} if self.release else None,
                'checking': self.checking, 'busy': running, 'error': self.error, 'operation': operation,
                'recoveryRequired': bool(pending and not running),
                'canStop': self.maintenance and not self.prompts and not self.server.prompt_queue.get_tasks_remaining(),
                'progressUrl': cache(self.home / 'progress.json', {}).get('url') if self.supported else None,
                'canRestore': bool(self.supported and (pending or cache(self.home / 'last-good.json'))),
                **({'useBundledWorkflows': cache(self.preference_path(user_root), {}).get('useBundledWorkflows') is not False}
                   if user_root is not None else {})}

    def preference_path(self, user_root):
        return Path(user_root) / 'RMS_Multinode/update-preferences.json'

    def save_preference(self, user_root, value):
        if user_root is None or type(value) is not bool:
            raise ValueError('A profile and a boolean workflow preference are required.')
        base = workflows.profile_base(user_root, self.comfy.parent)
        core.write(core.plain(self.preference_path(user_root), base=base), {'useBundledWorkflows': value})

    async def check(self, force=False):
        if not self.supported or self.checking or self.busy():
            return
        # Background retries back off; a new session or manual check asks for fresh data.
        stamp = cache(self.home / 'check.json', {}).get('at', 0)
        if not isinstance(stamp, (int, float)) or stamp > time.time():
            stamp = 0
        if not self.first_check and not force and time.time() - stamp < AUTO_CHECK_INTERVAL:
            return
        self.checking = True
        self.first_check = False
        self.operation_since = time.time()
        try:
            core.write(core.plain(self.home / 'check.json', base=self.comfy.parent), {'at': time.time()})
            self.release = await asyncio.to_thread(core.Feed(self.current['repository'], self.test_origin).latest, self.current['version'])
            core.write(core.plain(self.home / 'release.json', base=self.comfy.parent), self.release)
            self.error = ''
        except (OSError, ValueError, KeyError, TypeError) as error:
            self.error = 'Could not check updates: ' + str(error)
        finally:
            self.checking = False

    def prepare_runtime(self):
        core.plain(self.home, base=self.comfy.parent).mkdir(parents=True, exist_ok=True)
        runtime = core.plain(self.home / 'runtime', base=self.comfy.parent)
        runtime.mkdir(exist_ok=True)
        for name in ('core.py', 'worker.py', 'packages.py', 'progress.py', 'credentials.py', 'launch.py', 'workflows.py', 'git_install.py'):
            core.copy_atomic(Path(__file__).with_name(name), runtime / name, base=self.comfy.parent)
        # Launch outside the replaced node; no dependency on RMS Helper or Setup EXE.
        script = '@echo off\r\n"%~dp0..\\..\\python_embeded\\python.exe" -s "%~dp0runtime\\worker.py" "%~dp0job.json" --recover\r\npause\r\n'
        (self.home / 'Restore Multinode.bat').write_text(script, encoding='utf-8')
        return runtime

    async def start(self, data, *, user_root=None):
        async with self.gate:
            if not self.supported or self.busy():
                raise ValueError(self.reason or 'An update is already running.')
            action = data.get('action')
            if action not in {'update', 'restore'}:
                raise ValueError('Unknown update action.')
            use_bundled = data.get('useBundledWorkflows', False)
            if type(use_bundled) is not bool or (use_bundled and user_root is None):
                raise ValueError('Invalid workflow update choice or missing profile.')
            if self.prompts or self.server.prompt_queue.get_tasks_remaining():
                raise ValueError('Finish or cancel queued generations before updating.')
            pending = core.read(self.home / 'pending.json')
            if action == 'update' and pending:
                raise ValueError('Recover the interrupted update first.')
            if action == 'update' and (not self.release or not self.release['available'] or data.get('version') != self.release['version']):
                raise ValueError('Check and select the current release first.')
            # A full workflow snapshot is mandatory, including the node\'s serialized state.
            workflow = data.get('workflow')
            if not isinstance(workflow, dict) or not isinstance(workflow.get('nodes'), list):
                raise ValueError('Save the active workflow before updating.')
            self.maintenance = True
            self.preparing = True
            try:
                # Same lock as Helper's core updater; never change Python concurrently.
                with core.lock(self.home.parent, base=self.comfy.parent):
                    runtime = await asyncio.to_thread(self.prepare_runtime)
                original = getattr(sys, 'orig_argv', [sys.executable, *sys.argv])
                job = {'action': action, 'node': str(self.node), 'comfy': str(self.comfy), 'home': str(self.home),
                       'pid': os.getpid(), 'created': psutil.Process().create_time(),
                       'origin': f'http://127.0.0.1:{self.port}',
                       'launch': {'command': [sys.executable, *original[1:]], 'cwd': os.getcwd(),
                                  'console': launch.capture(psutil.Process(), self.comfy)},
                       'release': self.release, 'test_origin': self.test_origin}
                if action == 'update' and 'useBundledWorkflows' in data:
                    self.save_preference(user_root, use_bundled)
                    job.update(use_bundled_workflows=use_bundled,
                               user_root=str(core.plain(user_root, base=workflows.profile_base(user_root, self.comfy.parent))))
                if action == 'restore':
                    point = pending or core.read(self.home / 'last-good.json')
                    if not point:
                        raise ValueError('No previous version to restore.')
                    job['point'] = point['point']
                core.write(self.home / 'workflow-before-update.json', workflow)
                core.write(self.home / 'job.json', job)
                core.write(self.home / 'status.json', {'phase': 'preparing'})
                (self.home / 'progress.json').unlink(missing_ok=True)
                self.worker = subprocess.Popen([sys.executable, '-s', str(runtime / 'worker.py'), str(self.home / 'job.json')],
                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
                for _ in range(100):
                    if self.worker.poll() is not None:
                        raise RuntimeError('Update worker could not start.')
                    if (self.home / 'progress.json').exists():
                        return self.state(user_root)
                    await asyncio.sleep(.05)
                raise RuntimeError('Update worker did not provide a progress endpoint.')
            except Exception:
                self.maintenance = False
                raise
            finally:
                self.preparing = False


def register(server, node, comfy, port):
    if hasattr(server, '_rms_multinode_updater'):
        return server._rms_multinode_updater
    service = Service(server, node, comfy, port)
    server._rms_multinode_updater = service

    def allowed(request):
        return (request.remote in {'127.0.0.1', '::1', '::ffff:127.0.0.1'}
                and urlsplit('http://' + request.host).hostname in {'127.0.0.1', 'localhost', '::1'}
                and request.headers.get('X-RMS-Update') == 'local'
                and request.headers.get('Sec-Fetch-Site', 'same-origin') in {'same-origin', 'none'}
                and (not request.headers.get('Origin') or urlsplit(request.headers['Origin']).netloc == request.host))

    def profile(request):
        try:
            return server.user_manager.get_request_user_filepath(request, None, create_dir=False)
        except KeyError:
            return None  # The worker polls state without a multi-user browser header.

    @web.middleware
    async def maintenance(request, handler):
        if service.maintenance and not service.busy() and not (service.home / 'pending.json').exists():
            service.maintenance = False
        if service.maintenance and request.method != 'GET' and not request.path.startswith('/multinode/update/'):
            return web.json_response({'error': 'Multinode update in progress. Please wait.'}, status=503)
        prompt = request.method == 'POST' and request.path in {'/prompt', '/api/prompt'}
        if prompt:
            service.prompts += 1
        try:
            return await handler(request)
        finally:
            if prompt:
                service.prompts -= 1
    server.app.middlewares.append(maintenance)

    @server.routes.get('/multinode/update/health')
    async def health(request):
        if not allowed(request):
            raise web.HTTPForbidden()
        import nodes
        return web.json_response({'version': service.current['version'] if service.current else None,
                                  'pid': os.getpid(), 'ready': 'RMSMultinode' in nodes.NODE_CLASS_MAPPINGS}, headers={'Cache-Control': 'no-store'})

    @server.routes.get('/multinode/update/state')
    async def state(request):
        if not allowed(request):
            raise web.HTTPForbidden()
        return web.json_response(service.state(profile(request)), headers={'Cache-Control': 'no-store'})

    @server.routes.get('/multinode/update/workflow')
    async def workflow(request):
        if not allowed(request):
            raise web.HTTPForbidden()
        return web.json_response(core.read(service.home / 'workflow-before-update.json', {}), headers={'Cache-Control': 'no-store'})

    @server.routes.post('/multinode/update/action')
    async def action(request):
        if not allowed(request):
            raise web.HTTPForbidden()
        try:
            data = await request.json()
            if not isinstance(data, dict):
                raise ValueError('Invalid update request.')
            if data.get('action') == 'check':
                await service.check(force=True)
                return web.json_response(service.state(profile(request)))
            root = profile(request)
            if data.get('action') == 'preferences':
                if service.busy():
                    raise ValueError('An update is already running.')
                service.save_preference(root, data.get('useBundledWorkflows'))
                return web.json_response(service.state(root))
            return web.json_response(await service.start(data, user_root=root))
        except (ValueError, OSError, RuntimeError, psutil.Error) as error:
            return web.json_response({'error': str(error)}, status=409)

    async def poll():
        await asyncio.sleep(12)
        while True:
            await service.check()
            await asyncio.sleep(AUTO_CHECK_INTERVAL)

    async def startup(_):
        if service.supported:
            service.task = asyncio.create_task(poll())

    async def cleanup(_):
        if getattr(service, 'task', None):
            service.task.cancel()
            await asyncio.gather(service.task, return_exceptions=True)
    server.app.on_startup.append(startup)
    server.app.on_cleanup.append(cleanup)
    return service
