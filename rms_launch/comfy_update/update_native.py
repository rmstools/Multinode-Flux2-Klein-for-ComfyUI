"""Run the installed stable updater with a prepared, recoverable package set."""
import hashlib
import os
from pathlib import Path
import shutil
import stat
import subprocess

from update_git import PROTECTED

UPDATER_FILES = ('update.py', 'update_new.py', 'update_comfyui_stable.bat', 'current_requirements.txt')


def safe_file(root, relative):
    path = root / relative
    if path.resolve() == root.resolve() or not path.resolve().is_relative_to(root.resolve()):
        raise ValueError('Updater file is outside this installation.')
    for part in [path, *path.parents]:
        if part == root:
            break
        if part.is_symlink() or (part.exists() and getattr(part.lstat(), 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise ValueError('Linked updater files are not supported.')
    return path


def data_file(root, name):
    parts = name.split('/')
    if (parts[0].lower() not in PROTECTED or '\\' in name
            or any(part in {'', '.', '..'} for part in parts)):
        raise ValueError('Invalid user-data backup path.')
    return safe_file(root / 'ComfyUI', name)


def prepare(root, folder, data_paths=()):
    records = []
    for name in UPDATER_FILES:
        source = safe_file(root, 'update/' + name)
        record = {'name': name, 'present': source.is_file()}
        if record['present']:
            target = folder / 'updater-before' / name
            target.parent.mkdir(exist_ok=True)
            shutil.copy2(source, target)
            record['sha256'] = hashlib.sha256(target.read_bytes()).hexdigest()
        elif name in {'update.py', 'update_comfyui_stable.bat'}:
            raise ValueError('The standard portable updater is missing: ' + name)
        records.append(record)
    data = []
    for name in data_paths:
        source = data_file(root, name)
        record = {'name': name, 'present': source.is_file()}
        if record['present']:
            target = folder / 'data-before' / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
            record['sha256'] = hashlib.sha256(target.read_bytes()).hexdigest()
        data.append(record)
    return {'files': records, 'data': data}


def verify(root, folder, snapshot, unchanged=False):
    records = snapshot['files']
    if {r['name'] for r in records} != set(UPDATER_FILES) or len(records) != len(UPDATER_FILES):
        raise ValueError('Invalid standard-updater backup.')
    for record in records:
        source = safe_file(root, 'update/' + record['name'])
        backup = safe_file(folder, 'updater-before/' + record['name'])
        if record['present'] and hashlib.sha256(backup.read_bytes()).hexdigest() != record['sha256']:
            raise ValueError('Standard-updater backup is damaged.')
        if unchanged and (source.is_file() != record['present'] or
                          (record['present'] and hashlib.sha256(source.read_bytes()).hexdigest() != record['sha256'])):
            raise ValueError('The standard updater changed during preparation. Try again.')
    for record in snapshot['data']:
        source = data_file(root, record['name'])
        backup = safe_file(folder, 'data-before/' + record['name'])
        if record['present'] and hashlib.sha256(backup.read_bytes()).hexdigest() != record['sha256']:
            raise ValueError('Tracked user-data backup is damaged.')
        if unchanged and (source.is_file() != record['present'] or
                          (record['present'] and hashlib.sha256(source.read_bytes()).hexdigest() != record['sha256'])):
            raise ValueError('User files changed during preparation. Try again.')


def restore_data(root, folder, snapshot):
    pending = folder / 'data-restore-pending'
    if not pending.exists():
        return
    verify(root, folder, snapshot)
    for record in snapshot['data']:
        target = data_file(root, record['name'])
        if record['present']:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(folder / 'data-before' / record['name'], target)
        else:
            target.unlink(missing_ok=True)
    pending.unlink()


def restore(root, folder, snapshot):
    verify(root, folder, snapshot)
    for record in snapshot['files']:
        target = safe_file(root, 'update/' + record['name'])
        if record['present']:
            shutil.copy2(folder / 'updater-before' / record['name'], target)
        else:
            target.unlink(missing_ok=True)
    restore_data(root, folder, snapshot)


def run(root, folder, packages, timeout=1800):
    versions = {**packages['before'], **{p['name']: p['version'] for p in packages['new']}}
    constraints = folder / 'native-constraints.txt'
    constraints.write_text(''.join(f'{name}=={version}\n' for name, version in sorted(versions.items())), encoding='utf-8')
    environment = {key: value for key, value in os.environ.items() if not key.upper().startswith('PIP_')}
    environment.update(PIP_CONFIG_FILE=os.devnull, PIP_NO_INDEX='1', PIP_ONLY_BINARY=':all:',
                       PIP_FIND_LINKS=(folder / 'next').resolve().as_uri(), PIP_CONSTRAINT=constraints.resolve().as_uri(),
                       PIP_DISABLE_PIP_VERSION_CHECK='1', PIP_NO_INPUT='1', PYTHONIOENCODING='utf-8')
    # Make the official script run its dependency step even after an earlier partial update.
    safe_file(root, 'update/current_requirements.txt').unlink(missing_ok=True)
    safe_file(root, 'update/update_new.py').unlink(missing_ok=True)
    command = [str(Path(os.environ['SystemRoot']) / 'System32/cmd.exe'), '/d', '/v:off', '/c',
               'update_comfyui_stable.bat', 'nopause']
    with (root / 'RMS-Updates/operation.log').open('a', encoding='utf-8') as log:
        log.write('\nRunning standard update_comfyui_stable.bat\n')
        log.flush()
        process = subprocess.Popen(command, cwd=root / 'update', env=environment, stdin=subprocess.DEVNULL,
                                   stdout=log, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
        try:
            code = process.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            # Stop this batch's children before rollback; killing cmd alone leaves pip alive.
            subprocess.run([str(Path(os.environ['SystemRoot']) / 'System32/taskkill.exe'),
                            '/PID', str(process.pid), '/T', '/F'], stdout=log, stderr=subprocess.STDOUT,
                           creationflags=subprocess.CREATE_NO_WINDOW, timeout=30, check=True)
            process.wait(timeout=30)
            raise RuntimeError('The standard updater timed out. See operation.log.') from None
        if code:
            raise RuntimeError(f'The standard updater failed ({code}). See operation.log.')
