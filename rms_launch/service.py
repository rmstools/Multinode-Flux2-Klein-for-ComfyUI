"""One local service per ComfyUI process, shared by both RMS interfaces."""
import asyncio
import ctypes
from ctypes import wintypes
import hashlib
import json
import logging
import os
from pathlib import Path
import subprocess
import sys
import threading

from aiohttp import web
from . import desktop_shortcuts as shortcuts
from .launcher_settings import read_launcher_cache, update_launcher_cache, read_launcher_low_vram, update_launcher_low_vram
from .launcher_settings import read_launcher_reset, reset_launcher_flags

API_VERSION = 1


class LaunchService:
    def __init__(self, comfy, models, output, custom_nodes, running_cache_none, running_dynamic_vram_disabled=False):
        self.comfy = Path(comfy).resolve()
        self.folders = (models, output, custom_nodes)
        self.running_cache_none = running_cache_none
        self.running_dynamic_vram_disabled = running_dynamic_vram_disabled
        self.selection_path = self.comfy / 'user' / 'rms-launch' / 'selection.json'
        self.lock = threading.RLock()
        self.reset_launchers = set()

    def read_cache(self, comfy, launcher):
        with self.lock:
            return read_launcher_cache(comfy, launcher)

    def update_cache(self, comfy, launcher, enabled, version):
        with self.lock:
            return update_launcher_cache(comfy, launcher, enabled, version)

    def create_shortcut(self, request):
        with self.lock:
            return shortcuts.create_shortcut(request)

    def launchers(self):
        return shortcuts.find_launchers(self.comfy)

    def selected(self, launchers):
        try:
            selected = json.loads(self.selection_path.read_text(encoding='utf-8'))['launcher']
        except (FileNotFoundError, ValueError, KeyError, TypeError):
            selected = next((p['id'] for p in launchers if p['id'] == 'run_nvidia_gpu.bat'), launchers[0]['id'] if len(launchers) == 1 else '')
        return selected

    def specification(self, kind, launcher):
        return {**shortcuts.shortcut_request(kind, launcher, self.comfy, *self.folders), 'kind': kind}

    def specifications(self, launcher):
        specs = []
        for kind in shortcuts.SHORTCUTS:
            try:
                specs.append(self.specification(kind, launcher))
            except ValueError:
                # Missing configured directories/launcher must not hide existing links.
                installation = hashlib.sha256(str(self.comfy).casefold().encode('utf-8')).hexdigest()[:16]
                specs.append({'kind': kind, 'owner': f'RMS Helper:{installation}:{kind}',
                              'previousOwner': f'RMS Keeper:{installation}:{kind}'})
        return specs

    @staticmethod
    def version(links):
        pairs = sorted((p['path'], p['hash']) for p in links)
        return hashlib.sha256(json.dumps(pairs, sort_keys=True).encode()).hexdigest()

    def state(self):
        with self.lock:
            if sys.platform != 'win32':
                return {'supported': False, 'apiVersion': API_VERSION, 'reason': 'windows-only'}
            launchers = self.launchers()
            selected = self.selected(launchers)
            cache = None
            low_vram = None
            cache_error = None
            reset = None
            if selected:
                try:
                    data = read_launcher_cache(self.comfy, selected)
                    reset = {**read_launcher_reset(self.comfy, selected), 'restartRequired': selected in self.reset_launchers}
                    low = read_launcher_low_vram(self.comfy, selected)
                    low_vram = {**low, 'runningEnabled': self.running_dynamic_vram_disabled,
                                'restartRequired': (data['enabled'] != self.running_cache_none
                                                    or low['enabled'] != self.running_dynamic_vram_disabled)}
                    cache = {'enabled': not data['enabled'], 'version': data['version'],
                             'runningEnabled': not self.running_cache_none,
                             'restartRequired': data['enabled'] != self.running_cache_none,
                             'conflicts': data['conflicts']}
                except (ValueError, OSError) as error:
                    cache_error = str(error)
            specs = self.specifications(selected)
            links = shortcuts.inspect_shortcuts(specs)
            states = []
            for spec in specs:
                kind = spec['kind']
                owned = links[kind]
                healthy = bool(owned) and all(
                    item['targetExists'] and item['iconExists']
                    and os.path.normcase(item['target']) == os.path.normcase(spec.get('target', ''))
                    and item['arguments'] == spec.get('arguments')
                    and os.path.normcase(item['workingDirectory']) == os.path.normcase(spec.get('workingDirectory', ''))
                    for item in owned)
                if kind == 'comfyui' and 'runtimeDirectory' in spec:
                    healthy = healthy and (Path(spec['runtimeDirectory']) / 'console_launcher.py').is_file() and (Path(spec['runtimeDirectory']) / 'icons/ComfyUI.ico').is_file()
                states.append({'kind': kind, 'status': 'created' if healthy else 'repair' if owned else 'missing',
                               'count': len(owned), 'version': self.version(owned), 'canCreate': 'target' in spec})
            return {'supported': True, 'apiVersion': API_VERSION, 'launcher': selected,
                    'launchers': [{'id': p['id'], 'label': p['label']} for p in launchers],
                    'cache': cache, 'lowVram': low_vram, 'resetFlags': reset, 'cacheError': cache_error, 'shortcuts': states}

    def change(self, data):
        with self.lock:
            if not isinstance(data, dict) or not isinstance(data.get('launcher'), str):
                raise ValueError('Expected a launcher.')
            action, launcher = data.get('action'), data['launcher']
            choices = self.launchers()
            if action == 'select':
                if launcher not in {p['id'] for p in choices}:
                    raise ValueError('Select an available launcher.')
                if data.get('previous') != self.selected(choices):
                    raise ValueError('Launcher selection changed. Refresh and try again.')
                self.selection_path.parent.mkdir(parents=True, exist_ok=True)
                temporary = self.selection_path.with_suffix('.tmp')
                temporary.write_text(json.dumps({'launcher': launcher}), encoding='utf-8')
                os.replace(temporary, self.selection_path)
            else:
                if launcher != self.selected(choices):
                    raise ValueError('Launcher selection changed. Refresh and try again.')
                if action == 'resetFlags':
                    changed = reset_launcher_flags(self.comfy, launcher, data.get('version'))
                    verified = read_launcher_reset(self.comfy, launcher)
                    if verified['canReset']:
                        raise RuntimeError('The launcher changed after reset. Refresh and try again.')
                    if changed:
                        self.reset_launchers.add(launcher)
                    return {'action': action, 'changed': changed, 'launcher': launcher,
                            'path': next(p['path'] for p in choices if p['id'] == launcher),
                            'version': verified['version']}
                elif action == 'lowVram':
                    update_launcher_low_vram(self.comfy, launcher, data.get('enabled'), data.get('version'))
                elif action == 'cache':
                    if type(data.get('enabled')) is not bool or not isinstance(data.get('version'), str):
                        raise ValueError('Expected cache state and file version.')
                    update_launcher_cache(self.comfy, launcher, not data['enabled'], data['version'])
                elif action in {'create', 'remove'}:
                    kind = data.get('kind')
                    if kind not in shortcuts.SHORTCUTS:
                        raise ValueError('Unknown shortcut type.')
                    spec = next(s for s in self.specifications(launcher) if s['kind'] == kind)
                    owned = shortcuts.inspect_shortcuts([spec])[kind]
                    if data.get('version') != self.version(owned):
                        raise ValueError('Shortcuts changed. Refresh and try again.')
                    if action == 'remove':
                        shortcuts.remove_shortcuts(spec, owned)
                    else:
                        spec = self.specification(kind, launcher)
                        shortcuts.create_shortcut({**spec, 'expected': owned})
                else:
                    raise ValueError('Unknown launch action.')

    def migrate_existing_shortcuts(self):
        """Preserve each old RMS launch link's BAT; never create a missing link."""
        with self.lock:
            choices = self.launchers()
            specs = self.specifications(self.selected(choices))
            spec = next(s for s in specs if s['kind'] == 'comfyui')
            owned = shortcuts.inspect_shortcuts([spec])['comfyui']
            if len(owned) != 1:
                return
            old = owned[0]
            if 'console_launcher.py' not in old['arguments']:
                return
            # Match a complete quoted/unquoted known BAT token, not an arbitrary path.
            shell32 = ctypes.WinDLL('shell32')
            shell32.CommandLineToArgvW.argtypes = (wintypes.LPCWSTR, ctypes.POINTER(ctypes.c_int))
            shell32.CommandLineToArgvW.restype = ctypes.POINTER(wintypes.LPWSTR)
            count = ctypes.c_int()
            pointer = shell32.CommandLineToArgvW('python ' + old['arguments'], ctypes.byref(count))
            if not pointer:
                return
            try:
                arguments = [pointer[i] for i in range(count.value)]
            finally:
                kernel32 = ctypes.WinDLL('kernel32')
                kernel32.LocalFree.argtypes = (ctypes.c_void_p,)
                kernel32.LocalFree(pointer)
            match = next((p for p in choices if os.path.normcase(p['path']) in {os.path.normcase(a) for a in arguments}), None)
            if match is None:
                return
            new = self.specification('comfyui', match['id'])
            shortcuts.install_runtime(Path(new['runtimeDirectory']))
            if old['arguments'] != new['arguments'] or os.path.normcase(old['target']) != os.path.normcase(new['target']):
                shortcuts.create_shortcut({**new, 'expected': owned})


def register(server, comfy, models, output, custom_nodes, running_cache_none, running_dynamic_vram_disabled=False):
    # Older Helper releases may own v1/v2/v3 and their previous flag policy.
    # Keep those routes working without letting them serve the new controls.
    existing = getattr(server, '_rms_launch_service_v4', None)
    if existing is not None:
        return existing
    service = LaunchService(comfy, models, output, custom_nodes, running_cache_none, running_dynamic_vram_disabled)
    server._rms_launch_service_v4 = service
    prefixes = ['/rms/launch/v4']
    for version, prefix in ((3, '/rms/launch/v3'), (2, '/rms/launch/v2'), (1, '/rms/launch')):
        previous = getattr(server, f'_rms_launch_service_v{version}', None)
        if previous is None:
            setattr(server, f'_rms_launch_service_v{version}', service)
            prefixes.append(prefix)
        else:
            # Both implementations edit the same selection/BAT. Serialize writes.
            service.lock = previous.lock

    def allowed(request):
        return request.remote in {'127.0.0.1', '::1', '::ffff:127.0.0.1'}

    async def state(request):
        if not allowed(request):
            return web.json_response({'error': 'Local computer only.'}, status=403)
        try:
            result = await asyncio.to_thread(service.state)
        except (OSError, RuntimeError, subprocess.SubprocessError) as error:
            return web.json_response({'error': str(error)}, status=500)
        return web.json_response(result, headers={'Cache-Control': 'no-store'})

    async def change(request):
        if not allowed(request) or request.headers.get('X-RMS-Launch-Action') != 'change':
            return web.json_response({'error': 'Local computer only.'}, status=403)
        if sys.platform != 'win32':
            return web.json_response({'error': 'Windows only.'}, status=501)
        try:
            data = await request.json()
            result = await asyncio.to_thread(service.change, data)
        except (ValueError, UnicodeDecodeError) as error:
            return web.json_response({'error': str(error)}, status=409)
        except (OSError, RuntimeError, subprocess.SubprocessError) as error:
            return web.json_response({'error': str(error)}, status=500)
        server.send_sync('rms-launch-changed', {})
        return web.json_response({'ok': True, 'result': result})

    async def asset(request):
        name = request.match_info['asset']
        if name in {'client.js', 'client.css', 'recovery_client.js'}:
            return web.FileResponse(Path(__file__).parent / name, headers={'Cache-Control': 'no-cache'})
        if name in {icon for _, icon in shortcuts.SHORTCUTS.values()}:
            return web.FileResponse(shortcuts.ICON_DIRECTORY / name)
        raise web.HTTPNotFound()

    # Register aliases only when no older pack has already registered them.
    for prefix in prefixes:
        server.routes.get(prefix + '/state')(state)
        server.routes.post(prefix + '/change')(change)
        server.routes.get(prefix + '/{asset}')(asset)

    async def startup(_):
        if sys.platform == 'win32':
            try:
                await asyncio.to_thread(service.migrate_existing_shortcuts)
            except (OSError, RuntimeError, ValueError, subprocess.SubprocessError) as error:
                logging.warning('[RMS] Existing shortcut migration skipped: %s', error)
    server.app.on_startup.append(startup)
    return service
