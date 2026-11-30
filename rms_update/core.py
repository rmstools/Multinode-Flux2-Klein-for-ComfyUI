"""Verified release transport and recoverable managed-file transactions.

The same code handles GitHub and the explicitly enabled loopback test feed.
There is no update-from-arbitrary-URL endpoint and no execution of archive scripts.
"""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import ssl
import stat
import tempfile
import time
from urllib.parse import urlsplit
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPRedirectHandler, HTTPSHandler
import zipfile

if __package__:
    from . import credentials, git_install
else:  # External updater snapshot, launched independently of the node package.
    import credentials
    import git_install

PROTOCOL = 1
PRODUCT = 'RMS_Multinode'
MANIFEST = 'RELEASE_MANIFEST.json'
MAX_ARCHIVE = 256 * 1024**2
MAX_EXPANDED = 1024 * 1024**2
RUNTIME_DIRS = {'internal_nodes', 'web', 'workflows', 'licenses', 'rms_launch', 'rms_update'}
ROOT_FILES = {'__init__.py', 'startup_banner.py', 'bridge_nodes.py', 'browser_images.py',
              'browser_branding.py', 'dependencies.py', 'registry.py', 'model_dependencies.json',
              'README.md', 'ROADMAP.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'CONTRIBUTING.md',
              'requirements.txt', 'COPYRIGHT', 'MODEL_LICENSES.md', 'Install_Dependencies.bat'}


def read(path, default=None):
    try:
        return json.loads(Path(path).read_text(encoding='utf-8'))
    except FileNotFoundError:
        return default


def replace(source, destination):
    # Windows readers/antivirus can briefly hold a file without FILE_SHARE_DELETE.
    # Keep the old complete file visible while retrying the atomic replacement.
    for attempt in range(41):
        try:
            os.replace(source, destination)
            return
        except PermissionError:
            if attempt == 40:
                raise
            time.sleep(.05)


def write(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix='.rms-', dir=path.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as stream:
            json.dump(data, stream, ensure_ascii=False, indent=2)
            stream.flush()
            os.fsync(stream.fileno())
        replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def version(value):
    if not isinstance(value, str) or not re.fullmatch(r'(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)', value):
        raise ValueError('Expected a stable version, for example 1.0.1.')
    return tuple(map(int, value.split('.')))


def plain(path, *, base=None):
    path = Path(os.path.abspath(path))
    base = Path(os.path.abspath(base)) if base is not None else None
    if base is not None and not path.is_relative_to(base):
        raise ValueError('Update path is outside its installation or profile.')
    for part in (path, *path.parents):
        try:
            info = part.lstat()
        except FileNotFoundError:
            info = None
        if info and (stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise ValueError('Update paths must not contain links or junctions.')
        if part == base:
            break  # The caller owns this root; its parent can be a mounted disk.
    return path


def safe_name(name):
    if not isinstance(name, str) or not name or any(c in name for c in '\\:<>"|?*') or any(ord(c) < 32 for c in name):
        raise ValueError('Unsafe release path.')
    parts = name.split('/')
    if PurePosixPath(name).is_absolute() or any(
        p in {'', '.', '..'} or p.startswith('.') or p.endswith((' ', '.'))
        or re.fullmatch(r'(?i)(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?', p)
        for p in parts
    ):
        raise ValueError('Unsafe release path: ' + name)
    if name != MANIFEST and name not in ROOT_FILES and (len(parts) < 2 or parts[0] not in RUNTIME_DIRS):
        raise ValueError('Release contains a non-runtime path: ' + name)
    if '__pycache__' in parts or PurePosixPath(name).suffix.lower() in {'.pyc', '.pyo', '.safetensors', '.pth', '.pt', '.onnx', '.ckpt'}:
        raise ValueError('Release contains generated files or model weights.')
    return name


def target(root, name, *, base=None):
    return plain(Path(root) / safe_name(name), base=base)


def manifest(data):
    if not isinstance(data, dict) or data.get('format') != 'rms-multinode-release-v1':
        raise ValueError('Invalid Multinode release manifest.')
    if data.get('update_protocol') != PROTOCOL or data.get('product') != PRODUCT:
        raise ValueError('This release requires a different updater.')
    version(data.get('version'))
    repo = data.get('repository')
    if not isinstance(repo, str) or not re.fullmatch(r'rmstools/[A-Za-z0-9_.-]+', repo):
        raise ValueError('The release must identify its RMS Tools repository.')
    entries = data.get('files')
    if not isinstance(entries, list) or not 1 <= len(entries) <= 20000:
        raise ValueError('Invalid release file list.')
    found, total = {}, 0
    for entry in entries:
        name = safe_name(entry['path'])
        key = name.casefold()
        if name == MANIFEST or key in found:
            raise ValueError('Duplicate/reserved release path.')
        if type(entry.get('bytes')) is not int or not 0 <= entry['bytes'] <= MAX_EXPANDED:
            raise ValueError('Invalid release file size.')
        if not re.fullmatch('[0-9a-f]{64}', entry.get('sha256', '')):
            raise ValueError('Invalid release checksum.')
        found[key] = entry
        total += entry['bytes']
    if total > MAX_EXPANDED or not {'__init__.py', 'requirements.txt', 'rms_update/__init__.py'} <= found.keys():
        raise ValueError('Incomplete or oversized release.')
    names = set(found)
    if any('/'.join(name.split('/')[:i]) in names for name in names for i in range(1, len(name.split('/')))):
        raise ValueError('File/directory collision in release.')
    return data


def installation(node, *, base=None):
    node = plain(node, base=base)
    if (node / '.rms-local-deploy.json').exists():
        raise ValueError('This development runtime is managed by RMS Local Deploy. Apply local changes through that tool; test release updates on a separate installation.')
    if any((node / name).exists() for name in ('.tracking', 'pyproject.toml')):
        raise ValueError('This copy is managed by Registry. Use its installation manager to update.')
    data = manifest(read(node / MANIFEST))
    if (node / '.git').exists():
        git_install.inspect(node, data['repository'], base=base)
    return data


def verify_tree(root, data, *, base=None):
    manifest(data)
    if (Path(root) / '.git').exists():
        git_install.verify(root, data, base=base)
        return
    for entry in data['files']:
        path = target(root, entry['path'], base=base)
        if not path.is_file() or path.stat().st_size != entry['bytes'] or digest(path) != entry['sha256']:
            raise ValueError('Local file changed or missing: ' + entry['path'] + '. Nothing will be overwritten.')


def tls_context():
    """Keep system trust and add Mozilla roots for fresh Windows Portable PCs."""
    context = ssl.create_default_context()
    try:
        import certifi
    except ImportError:
        # Older installations can still use their system certificates securely.
        # certifi is an explicit dependency for newly packaged installations.
        return context
    context.load_verify_locations(cafile=certifi.where())
    return context


class Feed:
    def __init__(self, repository, test_origin=None):
        if not re.fullmatch(r'rmstools/[A-Za-z0-9_.-]+', repository or ''):
            raise ValueError('A confirmed RMS repository is required.')
        self.repository = repository
        self.test_origin = test_origin
        if test_origin:
            url = urlsplit(test_origin)
            if url.scheme != 'http' or url.hostname != '127.0.0.1' or not url.port or url.path not in ('', '/') or url.query or url.fragment:
                raise ValueError('Test feeds must be explicit loopback HTTP origins.')
        self._token = None if test_origin else credentials.load(repository)

    def api_url(self, value):
        u = urlsplit(value)
        return (u.scheme == 'https' and u.hostname == 'api.github.com' and u.port in (None, 443)
                and not (u.username or u.password or u.query or u.fragment)
                and bool(re.fullmatch('/repos/' + re.escape(self.repository) + r'/releases/(latest|assets/[1-9]\d*)', u.path)))

    def allowed(self, value, redirect=False):
        u = urlsplit(value)
        if u.username or u.password or u.fragment:
            return False
        if self.test_origin:
            base = urlsplit(self.test_origin)
            return u.scheme == 'http' and u.hostname == '127.0.0.1' and u.port == base.port
        if u.scheme != 'https' or u.port not in (None, 443):
            return False
        if redirect and u.hostname in {'release-assets.githubusercontent.com', 'objects.githubusercontent.com'}:
            return True
        return (self.api_url(value)
                or (u.hostname == 'github.com' and u.path.startswith('/' + self.repository + '/releases/download/')))

    def open(self, url, *, binary=False):
        if not self.allowed(url):
            raise ValueError('Release URL is outside the configured repository.')
        feed = self

        class Redirect(HTTPRedirectHandler):
            def redirect_request(self, req, fp, code, msg, headers, newurl):
                if not feed.allowed(newurl, redirect=True):
                    raise ValueError('Untrusted download redirect.')
                redirected = super().redirect_request(req, fp, code, msg, headers, newurl)
                if redirected:
                    # urllib copies normal request headers across origins. Never send
                    # the GitHub token to the signed asset CDN (or GitHub's web UI).
                    redirected.remove_header('Authorization')
                    if feed._token and feed.api_url(newurl):
                        redirected.add_unredirected_header('Authorization', 'Bearer ' + feed._token)
                return redirected

        request = Request(url, headers={'User-Agent': 'RMS-Multinode-Updater/1',
                          'Accept': 'application/octet-stream' if binary else 'application/vnd.github+json'})
        if self._token and self.api_url(url):
            request.add_unredirected_header('Authorization', 'Bearer ' + self._token)
        try:
            handlers = [Redirect()]
            if not self.test_origin:
                handlers.append(HTTPSHandler(context=tls_context()))
            return build_opener(*handlers).open(request, timeout=20)
        except HTTPError as error:
            code = error.code
            error.close()
            if code in {401, 403, 404}:
                raise ValueError(f'GitHub HTTP {code}: check repository, published release and read access. '
                                 'Private repositories require a valid read-only token; 403 may also mean a rate limit.') from None
            raise ValueError(f'GitHub download/check failed (HTTP {code}). Try again later.') from None
        except URLError as error:
            if isinstance(error.reason, ssl.SSLCertVerificationError):
                raise ValueError('HTTPS certificate verification failed. Check the certifi package, '
                                 'Windows certificates and any HTTPS-inspecting proxy. '
                                 'Certificate verification remains enabled.') from None
            raise

    def latest(self, current):
        base = self.test_origin or 'https://api.github.com'
        with self.open(base.rstrip('/') + '/repos/' + self.repository + '/releases/latest') as response:
            body = response.read(1024**2 + 1)
        if len(body) > 1024**2:
            raise ValueError('Release response is too large.')
        data = json.loads(body)
        if not isinstance(data, dict) or not isinstance(data.get('tag_name'), str) or not isinstance(data.get('assets'), list):
            raise ValueError('Invalid release response.')
        tag = data.get('tag_name', '')
        release_version = tag.removeprefix('v')
        version(release_version)
        if data.get('draft') or data.get('prerelease'):
            raise ValueError('Only published stable releases are accepted.')
        assets = [a for a in data['assets'] if isinstance(a, dict) and a.get('name') == f'RMS_Multinode-{release_version}.zip']
        if len(assets) != 1:
            raise ValueError('The release does not have exactly one Multinode update package.')
        asset = assets[0]
        checksum = asset.get('digest')
        if not isinstance(checksum, str) or not checksum.startswith('sha256:'):
            raise ValueError('Release package SHA-256 is not available yet. Try checking again later.')
        checksum = checksum.removeprefix('sha256:')
        download_url = asset.get('browser_download_url')
        if self._token:
            download_url = asset.get('url')
            if not isinstance(download_url, str) or not self.api_url(download_url) or '/releases/assets/' not in download_url:
                raise ValueError('Private release package API URL is missing/invalid.')
        if not re.fullmatch('[0-9a-f]{64}', checksum) or not isinstance(download_url, str) or not self.allowed(download_url):
            raise ValueError('Release package checksum or URL is missing/invalid.')
        if type(asset.get('size')) is not int or not 0 < asset['size'] <= MAX_ARCHIVE:
            raise ValueError('Invalid release package size.')
        return {'version': release_version, 'available': version(release_version) > version(current),
                'notes': str(data.get('body') or '')[:16000], 'url': download_url,
                'sha256': checksum, 'bytes': asset['size'], 'checked_at': time.time()}

    def download(self, release, path):
        received, start = 0, time.monotonic()
        with self.open(release['url'], binary=True) as response, Path(path).open('xb') as output:
            while chunk := response.read(1024 * 1024):
                received += len(chunk)
                if received > release['bytes'] or received > MAX_ARCHIVE or time.monotonic() - start > 900:
                    raise ValueError('Download exceeded the declared size/time limit.')
                output.write(chunk)
        if received != release['bytes'] or digest(path) != release['sha256']:
            raise ValueError('Incomplete or damaged download; installed files were not changed.')


def unpack(archive, stage, release, repository, *, base=None):
    stage = plain(stage, base=base)
    stage.mkdir()
    with zipfile.ZipFile(archive) as z:
        infos = z.infolist()
        if len(infos) > 20001 or sum(i.file_size for i in infos) > MAX_EXPANDED:
            raise ValueError('Oversized update archive.')
        names = {}
        for info in infos:
            if not info.filename.startswith(PRODUCT + '/') or info.is_dir():
                raise ValueError('Invalid archive root.')
            name = safe_name(info.filename[len(PRODUCT) + 1:])
            mode = info.external_attr >> 16
            if stat.S_ISLNK(mode) or (stat.S_IFMT(mode) not in (0, stat.S_IFREG)) or name.casefold() in names:
                raise ValueError('Archive contains links or duplicate files.')
            names[name.casefold()] = info
        if MANIFEST.casefold() not in names or names[MANIFEST.casefold()].file_size > 8 * 1024**2:
            raise ValueError('Missing/oversized release manifest.')
        data = manifest(json.loads(z.read(names[MANIFEST.casefold()])))
        if data['version'] != release['version'] or data['repository'] != repository:
            raise ValueError('Package identity does not match the selected release.')
        expected = {entry['path'].casefold(): entry for entry in data['files']}
        if set(names) != {*expected, MANIFEST.casefold()}:
            raise ValueError('Archive and manifest file lists differ.')
        for key, info in names.items():
            if key in expected and (info.filename != PRODUCT + '/' + expected[key]['path'] or info.file_size != expected[key]['bytes']):
                raise ValueError('Archive path/size differs from manifest.')
            path = target(stage, info.filename[len(PRODUCT) + 1:], base=base)
            path.parent.mkdir(parents=True, exist_ok=True)
            with z.open(info) as source, path.open('xb') as output:
                shutil.copyfileobj(source, output)
    verify_tree(stage, data, base=base)
    return data


@contextmanager
def lock(home, *, base=None):
    home = plain(home, base=base)
    home.mkdir(parents=True, exist_ok=True)
    path = plain(home / 'operation.lock', base=base)
    with path.open('a+b') as stream:
        if path.stat().st_size == 0:
            stream.write(b'0'); stream.flush()
        stream.seek(0)
        try:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise RuntimeError('Another Multinode update/recovery is running.') from exc
        try:
            yield
        finally:
            if os.name == 'nt':
                stream.seek(0); msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(stream, fcntl.LOCK_UN)


def copy_atomic(source, destination, *, base=None):
    destination = plain(destination, base=base)
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix='.rms-', dir=destination.parent)
    try:
        with os.fdopen(fd, 'wb') as output, Path(source).open('rb') as input_file:
            shutil.copyfileobj(input_file, output)
            output.flush(); os.fsync(output.fileno())
        replace(temporary, destination)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


class Transaction:
    def __init__(self, node, point, *, base=None):
        self.base = base
        self.node, self.point = plain(node, base=self.base), plain(point, base=self.base)
        self.journal = self.point / 'transaction.json'

    def prepare(self, stage):
        if (self.node / '.git').exists():
            return git_install.prepare(self.node, self.point, plain(stage, base=self.base), base=self.base)
        old, new = installation(self.node, base=self.base), manifest(read(Path(stage) / MANIFEST))
        if old['repository'] != new['repository'] or version(new['version']) <= version(old['version']):
            raise ValueError('Wrong repository or non-increasing update version.')
        verify_tree(self.node, old, base=self.base)
        verify_tree(stage, new, base=self.base)
        if read(self.journal):
            raise ValueError('Restore point already exists.')
        old_files = {e['path']: e for e in old['files']}
        new_files = {e['path']: e for e in new['files']}
        old_case = {n.casefold(): n for n in old_files}
        if any(n.casefold() in old_case and old_case[n.casefold()] != n for n in new_files):
            raise ValueError('Case-only release renames are not supported.')
        for name in new_files.keys() - old_files.keys():
            if target(self.node, name, base=self.base).exists():
                raise ValueError('New release would overwrite a user file: ' + name)
        changes = sorted(n for n in old_files.keys() | new_files.keys() if old_files.get(n) != new_files.get(n))
        changes.append(MANIFEST)
        need = sum(e['bytes'] for e in old['files']) + sum(e['bytes'] for e in new['files']) + 128 * 1024**2
        if shutil.disk_usage(self.node).free < need or shutil.disk_usage(self.point.parent).free < need:
            raise OSError('Not enough free disk space for update and recovery.')
        backup = self.point / 'previous'
        backup.mkdir(parents=True)
        for name in changes:
            source = target(self.node, name, base=self.base)
            if source.exists():
                copy_atomic(source, target(backup, name, base=self.base), base=self.base)
        records = [{'path': n, 'before': digest(target(backup, n, base=self.base)) if target(backup, n, base=self.base).exists() else None,
                    'after': digest(target(stage, n, base=self.base)) if target(stage, n, base=self.base).exists() else None} for n in changes]
        data = {'node': str(self.node), 'stage': str(plain(stage, base=self.base)), 'old': old, 'new': new,
                'files': records, 'phase': 'prepared'}
        write(self.journal, data)
        return data

    def load(self):
        data = read(self.journal)
        if not data or data['node'] != str(self.node):
            raise ValueError('Restore point belongs to another installation.')
        manifest(data['old']); manifest(data['new'])
        stage = plain(data['stage'], base=self.base)
        if not stage.is_relative_to(self.point):
            raise ValueError('Invalid staged update path.')
        if 'git' in data:
            git_install.validate_saved(self.node, data)
        for record in data['files']:
            safe_name(record['path'])
            if record['before'] and digest(target(self.point / 'previous', record['path'], base=self.base)) != record['before']:
                raise ValueError('Damaged restore point; recovery stopped.')
        return data

    def apply(self, fault=None):
        data = self.load()
        if data['phase'] != 'prepared':
            raise ValueError('Update transaction is not prepared.')
        if 'git' in data:
            git_install.apply(self.node, self.point, data, fault, base=self.base)
            return
        verify_tree(self.node, data['old'], base=self.base)
        verify_tree(data['stage'], data['new'], base=self.base)
        data['phase'] = 'applying'; write(self.journal, data)
        try:
            for index, record in enumerate(data['files']):
                path = target(self.node, record['path'], base=self.base)
                if record['after']:
                    copy_atomic(target(data['stage'], record['path'], base=self.base), path, base=self.base)
                elif path.exists():
                    path.unlink()
                if fault:
                    fault(index)
            verify_tree(self.node, data['new'], base=self.base)
            data['phase'] = 'installed'; write(self.journal, data)
        except Exception:
            self.restore()
            raise

    def check_restore(self):
        data = self.load()
        if 'git' in data:
            git_install.check_restore(self.node, data, base=self.base)
            return data
        # Reject edits made after installation; recovery never silently destroys user changes.
        for record in data['files']:
            path = target(self.node, record['path'], base=self.base)
            actual = digest(path) if path.is_file() else None
            if actual not in {record['before'], record['after']}:
                raise ValueError('File changed after update: ' + record['path'])
        return data

    def restore(self):
        data = self.check_restore()
        if 'git' in data:
            git_install.restore(self.node, self.point, data, base=self.base)
            return
        data['phase'] = 'restoring'; write(self.journal, data)
        for record in reversed(data['files']):
            path = target(self.node, record['path'], base=self.base)
            if record['before']:
                copy_atomic(target(self.point / 'previous', record['path'], base=self.base), path, base=self.base)
            elif path.exists():
                path.unlink()
        verify_tree(self.node, data['old'], base=self.base)
        data['phase'] = 'restored'; write(self.journal, data)

    def commit(self):
        data = self.load()
        verify_tree(self.node, data['new'], base=self.base)
        data['phase'] = 'complete'; write(self.journal, data)
