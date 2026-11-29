"""Preserve profile overrides when an update selects the bundled workflows."""
from pathlib import Path
import re

if __package__:
    from . import core
else:
    import core


def locations(profile, point):
    root = core.plain(profile) / 'RMS_Multinode'
    return core.plain(root / 'workflows'), core.plain(root / 'workflow-backups' / point.name)


def prepare(profile, point, release):
    source, backup = locations(profile, point)
    modes = sorted({p['path'].split('/')[1] for p in release['files']
                    if re.fullmatch(r'workflows/[a-z0-9_]+/manifest\.json', p['path'])})
    records = []
    for mode in modes:
        name = mode + '.json'
        path = core.plain(source / name)
        if path.is_file():
            records.append({'name': name, 'sha256': core.digest(path)})
    if not records:
        return
    backup.mkdir(parents=True, exist_ok=False)
    for record in records:
        core.copy_atomic(source / record['name'], backup / record['name'])
        if core.digest(backup / record['name']) != record['sha256']:
            raise ValueError('Saved workflow changed while being backed up.')
    core.write(point / 'workflows.json', {'profile': str(core.plain(profile)), 'files': records})


def load(point):
    data = core.read(core.plain(point / 'workflows.json'))
    if data is None:
        return None
    source, backup = locations(data['profile'], point)
    for record in data['files']:
        if not re.fullmatch(r'[a-z0-9_]+\.json', record['name']):
            raise ValueError('Invalid saved workflow name.')
        core.plain(source / record['name'])
        saved = core.plain(backup / record['name'])
        if core.digest(saved) != record['sha256']:
            raise ValueError('Damaged workflow backup; recovery stopped.')
    return source, backup, data['files']


def apply(point):
    saved = load(point)
    if saved is None:
        return
    source, _, records = saved
    for record in records:
        if core.digest(source / record['name']) != record['sha256']:
            raise ValueError('Saved workflow changed after backup.')
    for record in records:
        (source / record['name']).unlink()


def restore(point):
    saved = load(point)
    if saved is None:
        return
    source, backup, records = saved
    for record in records:
        path = source / record['name']
        if path.is_file() and core.digest(path) != record['sha256']:
            # Keep edits made after the update too, including repeated recovery attempts.
            name = path.stem + '-' + core.digest(path) + '.json'
            core.copy_atomic(path, core.plain(backup / 'after-update' / name))
        core.copy_atomic(backup / record['name'], path)
