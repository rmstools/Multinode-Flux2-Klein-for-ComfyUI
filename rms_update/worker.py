"""Runs from an external snapshot; survives replacement of the node and its restart."""
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import time
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parent))
import core
import packages
import launch
import workflows
from progress import ProgressServer
import psutil


def get(url):
    with urlopen(Request(url, headers={'X-RMS-Update': 'local'}), timeout=3) as response:
        return json.load(response)


def process_root(process):
    args = process.cmdline()
    if not args or not Path(args[0]).stem.lower().startswith('python'):
        return None
    for arg in args[1:]:
        if arg in {'-c', '-m'}:
            return None
        if arg.startswith('-'):
            continue
        path = (Path(process.cwd()) / arg).resolve()
        if path.name == 'main.py' and all((path.parent / n).is_file() for n in ('server.py', 'execution.py', 'comfy/cli_args.py')):
            return path.parent
        return None


def matches(comfy):
    result = []
    for p in psutil.process_iter():
        try:
            if process_root(p) == comfy:
                result.append(p)
        except (OSError, psutil.Error):
            pass
    return result


def stop(job, recovery=False):
    comfy = Path(job['comfy'])
    processes = matches(comfy)
    if not recovery:
        if len(processes) != 1 or processes[0].pid != job['pid'] or abs(processes[0].create_time() - job['created']) > .01:
            raise ValueError('ComfyUI process changed or another instance uses this installation.')
    for p in processes:
        # The updater was spawned by ComfyUI: it is itself in this child tree.
        # It and its progress server must survive the parent shutdown.
        own = {os.getpid(), *(c.pid for c in psutil.Process().children(recursive=True))}
        children = [c for c in p.children(recursive=True) if c.pid not in own]
        shells = launch.owning_shells(p, comfy)
        p.kill()
        for child in children:
            try:
                child.kill()
            except psutil.NoSuchProcess:
                pass
        for shell in shells:
            try:
                shell.kill()
            except psutil.NoSuchProcess:
                pass
        _, alive = psutil.wait_procs([p, *children, *shells], timeout=15)
        if alive:
            raise RuntimeError('ComfyUI did not stop. Update aborted.')


def validate(job):
    base = Path(job['comfy']).absolute().parent
    node, comfy = core.plain(job['node'], base=base), core.plain(job['comfy'], base=base)
    if node.parent != comfy / 'custom_nodes' or node.name != core.PRODUCT:
        raise ValueError('Update target must be this installation\'s RMS_Multinode folder.')
    core.plain(job['home'], base=base)
    if Path(job['home']) != comfy.parent / 'RMS-Updates/Multinode':
        raise ValueError('Invalid update workspace.')
    if type(job.get('use_bundled_workflows', False)) is not bool:
        raise ValueError('Invalid workflow update choice.')
    if job.get('use_bundled_workflows'):
        if not Path(job['user_root']).is_absolute():
            raise ValueError('Invalid workflow profile.')
        core.plain(job['user_root'], base=workflows.profile_base(job['user_root'], base))
    from urllib.parse import urlsplit
    url = urlsplit(job['origin'])
    if url.scheme != 'http' or url.hostname != '127.0.0.1' or not url.port or url.path or url.query:
        raise ValueError('Invalid ComfyUI origin.')
    saved = job['launch']
    if Path(saved['command'][0]).resolve() != Path(sys.executable).resolve() or not Path(saved['cwd']).resolve().is_relative_to(comfy.parent):
        raise ValueError('Invalid saved ComfyUI launch.')
    script = next((a for a in saved['command'][1:] if not a.startswith('-')), '')
    if (Path(saved['cwd']) / script).resolve() != comfy / 'main.py':
        raise ValueError('Saved launch does not execute this ComfyUI.')
    if saved.get('console'):
        launch.validate(saved['console'], comfy)


def restart(job):
    validate(job)
    return launch.start(job['launch'], Path(job['comfy']), hidden=bool(job.get('test_origin')))


def ready(job, expected, timeout=180):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            state = get(job['origin'] + '/multinode/update/health')
            if state.get('version') == expected and state.get('pid') != job['pid'] and state.get('ready') is True:
                return True
        except (OSError, ValueError):
            pass
        time.sleep(1)
    return False


def clean_bytecode(node, data, *, base=None):
    for record in data['files']:
        path = core.target(node, record['path'], base=base)
        if path.suffix == '.py':
            cache = core.plain(path.parent / '__pycache__', base=base)
            if cache.is_dir():
                for file in cache.glob(path.stem + '.*.pyc'):
                    core.plain(file, base=base).unlink()


def remove_point_path(path, points, *, base=None):
    """Delete only within the verified points directory, never through links."""
    points = core.plain(points, base=base).resolve(strict=True)
    path = core.plain(path, base=base).resolve(strict=True)
    if path == points or not path.is_relative_to(points):
        raise ValueError('Cleanup target is outside restore points.')

    def inspect(candidate):
        info = candidate.lstat()
        if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError('Cleanup does not follow links or reparse points.')

    inspect(path)
    if path.is_dir():
        def walk_error(error):
            raise error
        for directory, folders, files in os.walk(path, followlinks=False, onerror=walk_error):
            for name in folders + files:
                inspect(Path(directory) / name)
        journal = path / ('transaction.json' if (path / 'transaction.json').is_file() else 'point.json')
        if path.parent == points and journal.is_file():
            # Keep ownership metadata until last, so a locked file can be retried
            # on the next successful update even after a partial cleanup.
            for child in path.iterdir():
                if child == journal:
                    continue
                if child.is_dir():
                    shutil.rmtree(child)
                else:
                    child.unlink()
            journal.unlink()
            path.rmdir()
        else:
            shutil.rmtree(path)
    else:
        path.unlink()


def cleanup_points(node, home, *, base=None):
    """Keep one verified rollback point after a successful update, under both locks.

    Housekeeping failures must not roll back an otherwise healthy installation.
    Unknown directories and unfinished recovery are deliberately left untouched.
    """
    result = {'kept': None, 'removed': [], 'trimmed': [], 'warnings': []}
    try:
        node, home = core.plain(node, base=base).resolve(), core.plain(home, base=base).resolve()
        if node.name != core.PRODUCT or home != node.parent.parent.parent / 'RMS-Updates/Multinode':
            raise ValueError('Invalid cleanup workspace.')
        points = core.plain(home / 'points', base=base).resolve(strict=True)
        if (home / 'pending.json').exists():
            raise ValueError('Unfinished recovery: restore points were preserved.')
        name = core.read(home / 'last-good.json', {}).get('point')
        if not isinstance(name, str) or not re.fullmatch(r'\d{8}-\d{6}-[0-9a-f]{8}', name):
            raise ValueError('No recognized last-good restore point.')
        keep = core.plain(points / name, base=base)
        data = core.Transaction(node, keep, base=base).load()
        if data['phase'] != 'complete':
            raise ValueError('The latest update is not committed.')
        core.verify_tree(node, data['new'], base=base)
        # Check the material needed for rollback before removing any older point.
        packages.verify(keep / 'dependencies', core.read(keep / 'packages.json'), restore=True)
        workflows.load(keep, base=base)
        result['kept'] = name
        for point in sorted(points.iterdir()):
            if point == keep or not re.fullmatch(r'\d{8}-\d{6}-[0-9a-f]{8}', point.name):
                continue
            try:
                core.plain(point, base=base)
                owner = core.read(core.plain(point / 'point.json', base=base))
                if owner != {'format': 'rms-multinode-point-v1', 'node': str(node)}:
                    # Backward compatibility with points made before retention.
                    old = core.read(core.plain(point / 'transaction.json', base=base))
                    if not isinstance(old, dict) or old.get('node') != str(node):
                        raise ValueError('Unrecognized restore point; preserved.')
                    core.manifest(old['old']); core.manifest(old['new'])
                remove_point_path(point, points, base=base)
                result['removed'].append(point.name)
            except Exception as error:
                result['warnings'].append(point.name + ': ' + str(error))
        # Restore uses previous/ and saved wheels, not the downloaded new package.
        for name in ('package.zip', 'staged'):
            path = keep / name
            try:
                if path.exists() or path.is_symlink():
                    remove_point_path(path, points, base=base)
                    result['trimmed'].append(name)
            except Exception as error:
                result['warnings'].append(name + ': ' + str(error))
    except Exception as error:
        result['warnings'].append(str(error))
    return result


def execute(job, report):
    validate(job)
    node, home, portable = Path(job['node']), Path(job['home']), Path(job['comfy']).parent
    with core.lock(home.parent, base=portable), core.lock(home, base=portable):
        if job['action'] == 'restore':
            point = core.plain(home / 'points' / job['point'], base=portable)
            if point.parent != home / 'points':
                raise ValueError('Invalid restore point.')
            tx = core.Transaction(node, point, base=portable)
            data = tx.check_restore()
            deps = core.read(point / 'packages.json', {'old': [], 'new': [], 'added': []})
            packages.verify(point / 'dependencies', deps, restore=True)
            workflows.load(point, base=portable)
            core.write(home / 'pending.json', {'point': point.name})
            report('stopping')
            if matches(Path(job['comfy'])):
                stop(job, recovery=job.get('manual', False))
            tx.restore()
            workflows.restore(point, base=portable)
            packages.apply(portable, point / 'dependencies', deps, restore=True)
            clean_bytecode(node, data, base=portable)
            report('starting')
            restart(job)
            if not ready(job, data['old']['version']):
                raise RuntimeError('Previous files restored, but ComfyUI startup could not be verified. See its console.')
            (home / 'pending.json').unlink(missing_ok=True)
            if core.read(home / 'last-good.json', {}).get('point') == point.name:
                (home / 'last-good.json').unlink(missing_ok=True)
            report('restored', version=data['old']['version'])
            return
        current = core.installation(node, base=portable)
        if core.read(home / 'pending.json'):
            raise ValueError('An interrupted update requires recovery first.')
        feed = core.Feed(current['repository'], job.get('test_origin'))
        report('checking')
        release = feed.latest(current['version'])
        if not release['available'] or release['sha256'] != job['release']['sha256'] or release['version'] != job['release']['version']:
            core.write(home / 'release.json', release)
            raise ValueError('Release changed. The available version was refreshed. Review it and click Update again.')
        point = home / 'points' / (time.strftime('%Y%m%d-%H%M%S') + '-' + os.urandom(4).hex())
        point.mkdir(parents=True)
        # Identifies aborted downloads too; they have no transaction journal yet.
        core.write(point / 'point.json', {'format': 'rms-multinode-point-v1', 'node': str(node.resolve())})
        report('downloading')
        archive = point / 'package.zip'
        feed.download(release, archive)
        stage = point / 'staged'
        new = core.unpack(archive, stage, release, current['repository'], base=portable)
        report('verifying')
        tx = core.Transaction(node, point, base=portable)
        data = tx.prepare(stage)
        deps = {'old': [], 'new': [], 'added': []}
        if (stage / 'requirements.txt').read_bytes() != (node / 'requirements.txt').read_bytes():
            deps = packages.prepare(portable, point / 'dependencies',
                                    {'requirements.txt': (stage / 'requirements.txt').read_text(encoding='utf-8')},
                                    lambda phase, **kwargs: report(phase, **kwargs))
        core.write(point / 'packages.json', deps)
        packages.verify(point / 'dependencies', deps)
        packages.assert_current(portable, deps)
        state = get(job['origin'] + '/multinode/update/state')
        if not state.get('canStop') or state.get('pid') != job['pid']:
            raise ValueError('ComfyUI is busy; nothing was stopped or replaced.')
        core.verify_tree(node, current, base=portable)
        # Downloads can take minutes; do not stop ComfyUI if its BAT changed meanwhile.
        validate(job)
        core.write(point / 'job.json', job)
        core.write(home / 'pending.json', {'point': point.name})
        stopped = False
        try:
            report('stopping')
            stop(job)
            stopped = True
            if job.get('use_bundled_workflows'):
                workflows.prepare(job['user_root'], point, new, base=portable)
            report('installing')
            tx.apply()
            packages.apply(portable, point / 'dependencies', deps)
            workflows.apply(point, base=portable)
            clean_bytecode(node, data, base=portable)
            report('starting')
            restart(job)
            if not ready(job, new['version']):
                raise RuntimeError('New Multinode did not pass the startup check.')
            tx.commit()
            core.write(home / 'last-good.json', {'point': point.name})
            (home / 'pending.json').unlink()
        except Exception as failure:
            if not stopped and matches(Path(job['comfy'])):
                (home / 'pending.json').unlink(missing_ok=True)
                raise
            report('rolling_back', error=str(failure))
            try:
                stop(job, recovery=True)
                tx.restore()
                workflows.restore(point, base=portable)
                packages.apply(portable, point / 'dependencies', deps, restore=True)
                clean_bytecode(node, data, base=portable)
                restart(job)
                if not ready(job, current['version']):
                    raise RuntimeError('Previous files restored; startup verification failed.')
                (home / 'pending.json').unlink(missing_ok=True)
                report('rolled_back', error=str(failure), version=current['version'])
            except Exception as recovery_error:
                raise RuntimeError(f'{failure} Recovery needs attention: {recovery_error}. Run Restore Multinode.bat.') from recovery_error
            return
        # Only a healthy, committed update can retire older recovery material.
        # Keep this outside the install/rollback exception boundary.
        cleanup = cleanup_points(node, home, base=portable)
        report('complete', version=new['version'], cleanup=cleanup)


def main():
    job_path = Path(sys.argv[1])
    job = core.read(job_path)
    if len(sys.argv) > 2 and sys.argv[2] == '--recover':
        home = Path(job['home'])
        pending = core.read(home / 'pending.json') or core.read(home / 'last-good.json')
        if not pending:
            raise RuntimeError('No Multinode restore point exists.')
        if input('Restore previous Multinode version? Type RESTORE: ').strip() != 'RESTORE':
            return
        job = core.read(home / 'points' / pending['point'] / 'job.json')
        job.update(action='restore', point=pending['point'], manual=True)
        if job['launch'].get('console'):
            try:
                launch.validate(job['launch']['console'], Path(job['comfy']))
            except (OSError, ValueError):
                # An old restore point must still work after BAT edits/removal.
                # Its original Python command remains independently validated below.
                job['launch'].pop('console')
    validate(job)
    home = Path(job['home'])
    def report(phase, **extra):
        core.write(home / 'status.json', {'phase': phase, 'updated_at': time.time(), **extra})
    progress = ProgressServer(home, job['origin'])
    core.write(home / 'progress.json', {'url': progress.url})
    report('preparing')
    try:
        execute(job, report)
        if job['action'] == 'restore':
            (home / 'pending.json').unlink(missing_ok=True)
    except Exception as error:
        report('error', error=str(error))
        with (home / 'operation.log').open('a', encoding='utf-8') as stream:
            import traceback
            traceback.print_exc(file=stream)
    finally:
        # Independent read-only progress remains visible during browser reconnection.
        time.sleep(90)
        progress.close()


if __name__ == '__main__':
    main()
