"""Preserve profile overrides when an update selects the bundled workflows."""
from pathlib import Path
import re

if __package__:
    from . import core
else:
    import core


def profile_base(profile, installation):
    if installation is None:
        return None
    profile = Path(profile).absolute()
    return installation if profile.is_relative_to(installation) else profile


def locations(profile, point, *, base=None):
    base = profile_base(profile, base)
    root = core.plain(profile, base=base) / 'RMS_Multinode'
    return core.plain(root / 'workflows', base=base), core.plain(root / 'workflow-backups' / point.name, base=base)


def prepare(profile, point, release, *, base=None):
    source, backup = locations(profile, point, base=base)
    profile_root = profile_base(profile, base)
    modes = sorted({p['path'].split('/')[1] for p in release['files']
                    if re.fullmatch(r'workflows/[a-z0-9_]+/manifest\.json', p['path'])})
    records = []
    for mode in modes:
        name = mode + '.json'
        path = core.plain(source / name, base=profile_root)
        if path.is_file():
            records.append({'name': name, 'sha256': core.digest(path)})
    if not records:
        return
    backup.mkdir(parents=True, exist_ok=False)
    for record in records:
        core.copy_atomic(source / record['name'], backup / record['name'], base=profile_root)
        if core.digest(backup / record['name']) != record['sha256']:
            raise ValueError('Saved workflow changed while being backed up.')
    core.write(point / 'workflows.json', {'profile': str(core.plain(profile, base=profile_root)), 'files': records})


def load(point, *, base=None):
    data = core.read(core.plain(point / 'workflows.json', base=base))
    if data is None:
        return None
    source, backup = locations(data['profile'], point, base=base)
    profile_root = profile_base(data['profile'], base)
    for record in data['files']:
        if not re.fullmatch(r'[a-z0-9_]+\.json', record['name']):
            raise ValueError('Invalid saved workflow name.')
        core.plain(source / record['name'], base=profile_root)
        saved = core.plain(backup / record['name'], base=profile_root)
        if core.digest(saved) != record['sha256']:
            raise ValueError('Damaged workflow backup; recovery stopped.')
    return source, backup, data['files']


def apply(point, *, base=None):
    saved = load(point, base=base)
    if saved is None:
        return
    source, _, records = saved
    for record in records:
        if core.digest(source / record['name']) != record['sha256']:
            raise ValueError('Saved workflow changed after backup.')
    for record in records:
        (source / record['name']).unlink()


def restore(point, *, base=None):
    saved = load(point, base=base)
    if saved is None:
        return
    source, backup, records = saved
    profile_root = profile_base(source.parent.parent, base)
    for record in records:
        path = source / record['name']
        if path.is_file() and core.digest(path) != record['sha256']:
            # Keep edits made after the update too, including repeated recovery attempts.
            name = path.stem + '-' + core.digest(path) + '.json'
            core.copy_atomic(path, core.plain(backup / 'after-update' / name, base=profile_root), base=profile_root)
        core.copy_atomic(backup / record['name'], path, base=profile_root)
