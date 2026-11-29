"""Git operations run only by the external updater."""
import hashlib
import json
import os
import stat
from pathlib import Path
import re
import sys
import uuid

import pygit2
from pygit2.enums import CheckoutNotify, CheckoutStrategy, ConfigLevel, FileMode, FileStatus

PROTECTED = {'models', 'custom_nodes', 'input', 'output', 'temp', 'user'}
ORIGIN = 'https://github.com/Comfy-Org/ComfyUI.git'


def repository(comfy):
    repo = pygit2.Repository(str(comfy))
    config = repo.config
    if os.name == 'nt' and 'core.autocrlf' not in config and 'core.eol' not in config:
        # Portable Git may lack the Windows default. Add it only in this worker;
        # never write the installation's config or override an explicit choice.
        config.add_file(Path(__file__).with_name('windows-git.cfg'), ConfigLevel.APP)
    return repo


def version_in(data):
    match = re.search(rb'__version__\s*=\s*[\'"]([0-9]+\.[0-9]+\.[0-9]+)[\'"]', data)
    if not match:
        raise ValueError('Could not read the ComfyUI version.')
    return match[1].decode('ascii')


def core_entries(repo, tree, prefix=''):
    result = {}
    for entry in tree:
        path = prefix + entry.name
        if path.split('/')[0].lower() in PROTECTED:
            continue
        if entry.type_str == 'tree':
            result.update(core_entries(repo, repo[entry.id], path + '/'))
        else:
            result[path] = entry
    return result


def inspect(comfy):
    repo = repository(comfy)
    origin = repo.remotes['origin'].url.rstrip('/').removesuffix('.git').lower()
    if origin not in {'https://github.com/comfy-org/comfyui', 'https://github.com/comfyanonymous/comfyui'}:
        raise ValueError('Only the official ComfyUI repository is supported.')
    status = repo.status()
    changes = [p for p, flag in status.items()
               if p.split('/')[0].lower() not in PROTECTED and flag != FileStatus.WT_NEW]
    # libgit2 status can report CRLF files as modified before filtering their
    # contents. Materialize only core patches; leave staged changes untouched.
    candidates = {p for p in changes if status[p] == FileStatus.WT_MODIFIED}
    diff = repo.diff()
    unchanged = {delta.old_file.path for i, delta in enumerate(diff.deltas)
                 if delta.old_file.path in candidates and not diff[i].data}
    changes = [p for p in changes if p not in unchanged]
    match = re.search(r'__version__\s*=\s*[\'"]([0-9]+\.[0-9]+\.[0-9]+)[\'"]',
                      (comfy / 'comfyui_version.py').read_text(encoding='utf-8'))
    if not match:
        raise ValueError('Could not read the installed ComfyUI version.')
    return {'current': match[1], 'commit': str(repo.head.target), 'modified': changes,
            'trackedData': sorted(e.path for e in repo.index if e.path.split('/')[0].lower() in PROTECTED),
            'headVersion': version_in(repo.head.peel(pygit2.Commit).tree['comfyui_version.py'].data),
            'modifiedDetails': [{'path': p, 'status': int(status[p])} for p in changes],
            'head': None if repo.head_is_detached else repo.head.name}


def same_file(comfy, path, blob):
    file = comfy / path
    # Do not follow links outside the installation while verifying a baseline.
    for part in [file, *file.parents]:
        if part == comfy:
            break
        if part.is_symlink() or (part.exists() and getattr(part.lstat(), 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            return False
    if not file.is_file():
        return False
    data = file.read_bytes()
    if data == blob:
        return True
    # A Windows checkout may use CRLF; no other whitespace/content is ignored.
    if b'\x00' in data or b'\x00' in blob:
        return False
    try:
        data.decode('utf-8'); blob.decode('utf-8')
    except UnicodeDecodeError:
        return False
    return data.replace(b'\r\n', b'\n') == blob.replace(b'\r\n', b'\n')


def installed_release(repo, version):
    tag = 'v' + version
    repo.remotes.create_anonymous(ORIGIN).fetch([f'refs/tags/{tag}'])
    target = repo.revparse_single('FETCH_HEAD').peel(pygit2.Commit)
    if version_in(target.tree['comfyui_version.py'].data) != version:
        raise ValueError('The installed release does not match the official tag.')
    return target


def align_installed(comfy, expected):
    """Repair an archive overlay only after verifying ALL core files against its official tag.

    Never discard local edits or change worktree files. The original Git HEAD and
    index remain recoverable. Called only during an explicit update, not a check.
    """
    before = inspect(comfy)
    if before['commit'] != expected or before['headVersion'] == before['current']:
        raise ValueError('The Git baseline cannot be aligned automatically.')
    repo = repository(comfy)
    head = repo.head.peel(pygit2.Commit)
    old = core_entries(repo, head.tree)
    index = {e.path: e for e in repo.index if e.path.split('/')[0].lower() not in PROTECTED}
    if index.keys() != old.keys() or any(index[p].id != old[p].id or index[p].mode != old[p].filemode for p in old):
        raise ValueError('Staged ComfyUI changes must be resolved before updating.')
    target = installed_release(repo, before['current'])
    entries = core_entries(repo, target.tree)
    def verify():
        mismatches = [p for p, e in entries.items()
                      if e.filemode not in {FileMode.BLOB, FileMode.BLOB_EXECUTABLE}
                      or not same_file(comfy, p, repo[e.id].data)]
        mismatches += [p for p, e in old.items() if p not in entries and (comfy / p).exists()
                       and (e.type_str != 'blob' or not same_file(comfy, p, repo[e.id].data))]
        if mismatches:
            raise ValueError('Files differ from the official installed release; nothing was reset: ' + ', '.join(mismatches[:6]))
        if inspect(comfy) != before:
            raise ValueError('ComfyUI changed while verifying the installed release.')
    verify()
    saved = Path(repo.path) / 'rms-helper-baselines' / uuid.uuid4().hex
    saved.mkdir(parents=True)
    index_path = Path(repo.path) / 'index'
    original_index = index_path.read_bytes()
    (saved / 'index').write_bytes(original_index)
    (saved / 'head.json').write_text(json.dumps(before, indent=2), encoding='utf-8')
    repo.references.create('refs/heads/rms-helper/baseline-' + saved.name, head.id)
    preserved = [e for e in repo.index if e.path.split('/')[0].lower() in PROTECTED]
    verify()
    if index_path.read_bytes() != original_index:
        raise ValueError('The Git index changed while verifying the installed release.')
    try:
        repo.index.read_tree(target.tree)
        for e in list(repo.index):
            if e.path.split('/')[0].lower() in PROTECTED:
                repo.index.remove(e.path)
        for e in preserved:
            repo.index.add(e)
        repo.index.write()
        repo.set_head(target.id)
    except Exception:
        recovery = saved / 'index.tmp'
        recovery.write_bytes(original_index)
        os.replace(recovery, index_path)
        repo.set_head(before['head'] or head.id)
        raise
    return inspect(comfy)


def fetch(comfy, tag, commit):
    if not re.fullmatch(r'v[0-9]+\.[0-9]+\.[0-9]+', tag) or not re.fullmatch(r'[a-f0-9]{40}', commit):
        raise ValueError('Invalid stable release.')
    repo = repository(comfy)
    remote = repo.remotes.create_anonymous(ORIGIN)
    remote.fetch([f'+refs/tags/{tag}:refs/tags/{tag}'])
    target = repo.revparse_single(f'refs/tags/{tag}').peel(pygit2.Commit)
    if str(target.id) != commit:
        raise ValueError('The release changed since the check. Check for updates again.')
    version = target.tree['comfyui_version.py'].data.decode('utf-8')
    if not re.search(r'__version__\s*=\s*[\'"]' + re.escape(tag[1:]) + r'[\'"]', version):
        raise ValueError('The release version does not match its tag.')
    return {name: target.tree[name].data.decode('utf-8') for name in
            ['requirements.txt', 'manager_requirements.txt'] if name in target.tree}


def checkpoint(comfy, identifier, commit):
    repo = repository(comfy)
    if not re.fullmatch(r'[0-9]{8}T[0-9]{6}-[a-f0-9]{8}', identifier) or str(repo.head.target) != commit:
        raise ValueError('The installed revision changed before the restore point was saved.')
    name = 'refs/heads/rms-helper/' + identifier
    repo.references.create(name, repo.head.target)
    return name


class NativeConflicts(pygit2.CheckoutCallbacks):
    def __init__(self):
        super().__init__()
        self.paths = []

    def checkout_notify_flags(self):
        return CheckoutNotify.CONFLICT

    def checkout_notify(self, reason, path, baseline, target, workdir):
        self.paths.append(path)


def prepare_native(comfy, archive=False):
    """Preserve pristine archive leftovers which block the stock master checkout."""
    repo = repository(comfy)
    before = inspect(comfy)
    if before['modified'] or before['headVersion'] != before['current']:
        raise ValueError('Resolve the installed ComfyUI Git baseline first.')
    ref = 'refs/heads/master' if 'refs/heads/master' in repo.references else 'refs/remotes/origin/master'
    if ref not in repo.references:
        # A tag-only Portable has neither branch; the stock updater fetches it too.
        repo.remotes.create_anonymous(ORIGIN).fetch(['+refs/heads/master:refs/remotes/origin/master'])
    target = repo.revparse_single(ref).peel(pygit2.Commit)
    callbacks = NativeConflicts()
    try:
        repo.checkout_tree(target, strategy=CheckoutStrategy.SAFE | CheckoutStrategy.DRY_RUN,
                           callbacks=callbacks)
    except pygit2.GitError:
        if not callbacks.paths:
            raise
    status = repo.status()
    entries = core_entries(repo, target.tree)
    leftovers = []
    for name in sorted(set(callbacks.paths)):
        # The stock updater stashes tracked edits, including tracked examples.
        if status.get(name) != FileStatus.WT_NEW:
            continue
        entry = entries.get(name)
        if (entry is None or entry.filemode not in {FileMode.BLOB, FileMode.BLOB_EXECUTABLE}
                or not same_file(comfy, name, repo[entry.id].data)):
            raise ValueError('An untracked file blocks the standard update: ' + name
                             + '. Its contents were preserved; move it outside ComfyUI first.')
        leftovers.append({'path': name, 'sha256': hashlib.sha256((comfy / name).read_bytes()).hexdigest()})
    result = {'files': leftovers, 'backup': None}
    if not archive or not leftovers:
        return result
    home = comfy.parent / 'RMS-Updates'
    saved = home / 'git-leftovers' / uuid.uuid4().hex
    for part in [saved, *saved.parents]:
        if part == comfy.parent:
            break
        if part.is_symlink() or (part.exists() and getattr(part.lstat(), 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise ValueError('Linked Git backup folders are not supported.')
    if not saved.resolve().is_relative_to(comfy.parent.resolve()):
        raise ValueError('Git backup is outside this installation.')
    saved.mkdir(parents=True)
    result['backup'] = str(saved)
    (saved / 'manifest.json').write_text(json.dumps({**result, 'comfy': str(comfy), 'commit': before['commit']}, indent=2), encoding='utf-8')
    moved = []
    try:
        if inspect(comfy) != before:
            raise ValueError('ComfyUI changed while preparing the standard update.')
        for record in leftovers:
            name = record['path']
            source = comfy / name
            target_file = saved / name
            if (not source.resolve().is_relative_to(comfy.resolve())
                    or not target_file.resolve().is_relative_to(saved.resolve())
                    or not same_file(comfy, name, repo[entries[name].id].data)
                    or hashlib.sha256(source.read_bytes()).hexdigest() != record['sha256']
                    or repo.status_file(name) != FileStatus.WT_NEW):
                raise ValueError('An untracked ComfyUI file changed during preparation: ' + name)
            target_file.parent.mkdir(parents=True, exist_ok=True)
            source.rename(target_file)
            moved.append(name)
    except Exception:
        for name in reversed(moved):
            # rename refuses to overwrite a file that appeared during recovery.
            (saved / name).rename(comfy / name)
        raise
    return result


def checkout(comfy, commit, force=False, head=None):
    if not re.fullmatch(r'[a-f0-9]{40}', commit):
        raise ValueError('Invalid Git revision.')
    repo = repository(comfy)
    target = repo[commit].peel(pygit2.Commit)
    # Scope checkout to core files. Even tracked example files in user folders
    # must not be restored, deleted or overwritten by a version switch.
    paths = set()
    def collect(tree, prefix=''):
        for entry in tree:
            path = prefix + entry.name
            if path.split('/')[0].lower() in PROTECTED:
                continue
            if entry.type_str == 'tree':
                collect(repo[entry.id], path + '/')
            else:
                paths.add(path)
    collect(repo.head.peel(pygit2.Commit).tree)
    collect(target.tree)
    # Also include paths from an interrupted checkout, before HEAD was changed.
    paths.update(e.path for e in repo.index if e.path.split('/')[0].lower() not in PROTECTED)
    strategy = CheckoutStrategy.FORCE if force else CheckoutStrategy.SAFE
    repo.checkout_tree(target, paths=sorted(paths), strategy=strategy | CheckoutStrategy.DRY_RUN)
    repo.checkout_tree(target, paths=sorted(paths), strategy=strategy)
    if head and head.startswith('refs/heads/') and head in repo.references and str(repo.references[head].target) == commit:
        repo.set_head(head)
    else:
        repo.set_head(target.id)
    return inspect(comfy)


if __name__ == '__main__':
    root = Path(sys.argv[2]).resolve()
    action = sys.argv[1]
    if action == 'inspect':
        result = inspect(root)
    elif action == 'fetch':
        result = fetch(root, sys.argv[3], sys.argv[4])
    elif action == 'checkpoint':
        result = checkpoint(root, sys.argv[3], sys.argv[4])
    elif action == 'align-installed':
        result = align_installed(root, sys.argv[3])
    elif action in {'check-native', 'prepare-native'}:
        result = prepare_native(root, archive=action == 'prepare-native')
    elif action in {'checkout', 'recover'}:
        result = checkout(root, sys.argv[3], force=action == 'recover', head=sys.argv[4] or None)
    else:
        raise ValueError('Unknown Git operation.')
    print(json.dumps(result))
