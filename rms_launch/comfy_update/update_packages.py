"""Prepare only changed dependencies; keep their previous wheels for offline rollback."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import zipfile
from email.parser import BytesParser
from urllib.parse import urlsplit
from urllib.request import url2pathname


def normalized(name):
    return re.sub(r'[-_.]+', '-', name).lower()


def run(root, arguments, log=None):
    command = [str(root / 'python_embeded/python.exe'), '-s', *arguments]
    result = subprocess.run(command, cwd=root, stdin=subprocess.DEVNULL,
                            stdout=log or subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding='utf-8', errors='replace', timeout=1800,
                            creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == 'win32' else 0)
    if result.returncode:
        raise RuntimeError('Dependency command failed. See operation.log.' if log else result.stdout[-2000:])
    return result.stdout


def installed(root):
    script = "import importlib.metadata as m,json; print(json.dumps({d.metadata['Name']: {'version':d.version,'direct':d.read_text('direct_url.json')} for d in m.distributions() if d.metadata['Name']}))"
    return {normalized(name): data for name, data in json.loads(run(root, ['-c', script])).items()}


def custom_install(root, direct):
    if not direct:
        return False
    source = json.loads(direct)
    url = urlsplit(source.get('url', ''))
    if url.scheme != 'file' or url.netloc or source.get('dir_info', {}).get('editable'):
        return True
    path = Path(url2pathname(url.path)).resolve()
    return path.suffix != '.whl' or not path.is_relative_to(root / 'RMS-Updates/points')


def wheel_record(path, folder):
    with zipfile.ZipFile(path) as archive:
        names = [n for n in archive.namelist() if n.endswith('.dist-info/METADATA')]
        if len(names) != 1:
            raise ValueError('Invalid wheel metadata: ' + path.name)
        metadata = BytesParser().parsebytes(archive.read(names[0]))
    with path.open('rb') as stream:
        checksum = hashlib.file_digest(stream, 'sha256').hexdigest()
    return {'name': normalized(metadata['Name']), 'version': metadata['Version'],
            'path': path.relative_to(folder).as_posix(), 'sha256': checksum}


def download(root, folder, destination, specs, log):
    if not specs:
        return []
    target = folder / destination
    target.mkdir()
    run(root, ['-m', 'pip', 'download', '--disable-pip-version-check', '--no-input',
               '--only-binary=:all:', '--no-deps', '--dest', str(target), *specs], log)
    return [wheel_record(p, folder) for p in sorted(target.glob('*.whl'))]


def prepare(root, folder, requirements, report):
    folder.mkdir(parents=True)
    args = []
    for name, content in requirements.items():
        if name not in {'requirements.txt', 'manager_requirements.txt'}:
            raise ValueError('Unexpected requirements file.')
        path = folder / name
        path.write_text(content, encoding='utf-8')
        args += ['-r', str(path)]
    before = installed(root)
    plan_path = folder / 'pip-plan.json'
    with (root / 'RMS-Updates/operation.log').open('a', encoding='utf-8') as log:
        report('dependencies')
        run(root, ['-m', 'pip', 'install', '--dry-run', '--report', str(plan_path),
                   '--disable-pip-version-check', '--no-input', '--only-binary=:all:', *args], log)
        plan = json.loads(plan_path.read_text(encoding='utf-8'))['install']
        old_specs, new_specs, added, expected, hashes = [], [], [], {}, {}
        for item in plan:
            name = normalized(item['metadata']['name'])
            version = item['metadata']['version']
            if name == 'pip':
                raise ValueError('Updating pip itself requires the standard portable installer.')
            if name in before and before[name]['version'] == version:
                continue
            if name in before:
                if custom_install(root, before[name]['direct']):
                    raise ValueError(f'{name} is a local/custom installation. No packages were changed; resolve it manually before updating.')
                old_specs.append(name + '==' + before[name]['version'])
            else:
                added.append(name)
            info = item['download_info']
            checksum = info.get('archive_info', {}).get('hashes', {}).get('sha256')
            if not checksum:
                raise ValueError('No verified wheel hash for ' + name)
            new_specs.append(info['url'])
            expected[name] = version
            hashes[name] = checksum
        report('downloading', detail=f'{len(expected)} changed packages; downloading update and rollback wheels')
        old = download(root, folder, 'previous', old_specs, log)
        old_expected = {normalized(s.split('==')[0]): s.split('==')[1] for s in old_specs}
        if {p['name']: p['version'] for p in old} != old_expected:
            raise ValueError('Could not prepare all previous package versions. Nothing was installed.')
        new = download(root, folder, 'next', new_specs, log)
        if {p['name']: p['version'] for p in new} != expected or any(p['sha256'] != hashes[p['name']] for p in new):
            raise ValueError('Downloaded packages differ from the resolved update.')
        required = 256 * 1024**2
        for record in old + new:
            with zipfile.ZipFile(folder / record['path']) as archive:
                required += sum(item.file_size for item in archive.infolist())
        if shutil.disk_usage(root).free < required:
            raise OSError(f'Need {required / 1024**3:.2f} GiB free to install and roll back the changed packages.')
    (folder / 'next').mkdir(exist_ok=True)
    return {'old': old, 'new': new, 'added': added,
            'before': {name: item['version'] for name, item in before.items()}}


def verify_installed(root, packages):
    expected = {**packages['before'], **{p['name']: p['version'] for p in packages['new']}}
    actual = {name: item['version'] for name, item in installed(root).items()}
    if actual != expected:
        raise ValueError('The standard updater did not install the prepared dependencies. See operation.log.')


def verify(folder, packages, restore=False):
    for record in packages['old'] + ([] if restore else packages['new']):
        path = (folder / record['path']).resolve()
        if not path.is_relative_to(folder.resolve()) or path.suffix != '.whl' or path.is_symlink():
            raise ValueError('Invalid restore package path.')
        actual = wheel_record(path, folder)
        if any(actual[key] != record[key] for key in ['name', 'version', 'sha256']):
            raise ValueError('Restore package verification failed: ' + record['name'])


def apply(root, folder, packages, restore=False):
    verify(folder, packages, restore=restore)
    records = packages['old' if restore else 'new']
    with (root / 'RMS-Updates/operation.log').open('a', encoding='utf-8') as log:
        added = packages['added']
        if restore and added:
            run(root, ['-m', 'pip', 'uninstall', '--yes', *added], log)
        if records:
            run(root, ['-m', 'pip', 'install', '--no-index', '--no-deps', '--force-reinstall',
                       '--disable-pip-version-check', '--no-input',
                       *[str(folder / p['path']) for p in records]], log)
    actual = installed(root)
    if any(actual.get(p['name'], {}).get('version') != p['version'] for p in records):
        raise ValueError('Installed package versions do not match the restore point.')
    if restore and any(name in actual for name in added):
        raise ValueError('A newly added dependency could not be removed.')


def assert_current(root, packages):
    if 'before' in packages:
        if {name: item['version'] for name, item in installed(root).items()} != packages['before']:
            raise ValueError('Python dependencies changed during preparation. Nothing was installed; try again.')
        return
    if not packages['old'] and not packages['added']:
        return
    actual = installed(root)
    if (any(actual.get(p['name'], {}).get('version') != p['version'] for p in packages['old'])
            or any(name in actual for name in packages['added'])):
        raise ValueError('Python dependencies changed during preparation. Nothing was installed; try again.')
