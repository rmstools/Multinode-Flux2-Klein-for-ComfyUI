"""Update an official Git clone without detaching its branch or replacing user edits."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

if __package__:
    from . import core
else:
    import core

REPOSITORY = 'rmstools/Multinode-Flux2-Klein-for-ComfyUI'
URL = 'https://github.com/' + REPOSITORY + '.git'


def run(node, *args, accepted=(0,)):
    env = {k: v for k, v in os.environ.items() if not k.startswith(('GIT_', 'GCM_'))}
    env.update(GIT_TERMINAL_PROMPT='0', GCM_INTERACTIVE='never', GIT_OPTIONAL_LOCKS='0')
    command = ['git', '-C', str(node), '-c', 'core.hooksPath=' + os.devnull,
               '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false',
               '-c', 'submodule.recurse=false', *args]
    try:
        result = subprocess.run(command, capture_output=True, env=env, timeout=180,
                                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except FileNotFoundError:
        raise ValueError('Git is not available. Install Git for Windows and restart ComfyUI.') from None
    except subprocess.TimeoutExpired:
        raise ValueError('Git did not finish in time. Check the connection and try again.') from None
    if result.returncode not in accepted:
        detail = result.stderr.decode('utf-8', errors='replace').strip()[-1500:]
        raise ValueError('Git update stopped: ' + detail)
    return result.stdout.decode('utf-8').strip()


def inspect(node, repository, *, base=None):
    node = core.plain(node, base=base)
    if repository != REPOSITORY or not core.plain(node / '.git', base=base).is_dir():
        raise ValueError('Internal Git updates require a regular clone of the official Multinode repository.')
    if Path(run(node, 'rev-parse', '--show-toplevel')).resolve() != node.resolve():
        raise ValueError('This Git repository does not belong to the Multinode folder.')
    origin = run(node, 'config', '--get', 'remote.origin.url')
    allowed = {URL, URL[:-4], 'git@github.com:' + REPOSITORY + '.git',
               'ssh://git@github.com/' + REPOSITORY + '.git'}
    if origin not in allowed:
        raise ValueError('This clone uses another repository. Update your own development copy manually.')
    branch = run(node, 'symbolic-ref', '--quiet', 'HEAD', accepted=(0, 1))
    if (branch != 'refs/heads/main' or run(node, 'config', '--get', 'branch.main.remote', accepted=(0, 1)) != 'origin'
            or run(node, 'config', '--get', 'branch.main.merge', accepted=(0, 1)) != 'refs/heads/main'):
        raise ValueError('This clone uses a custom or detached branch. Switch to the official main branch to update here.')
    for name in ('MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'index.lock'):
        if (node / '.git' / name).exists():
            raise ValueError('Another Git operation is unfinished. Finish it before updating Multinode.')
    head = run(node, 'rev-parse', 'HEAD')
    if not re.fullmatch('[0-9a-f]{40}', head):
        raise ValueError('Unsupported Git object format.')
    return {'branch': branch, 'head': head}


def clean(node):
    flags = run(node, 'ls-files', '-v', '-z')
    if any(row and not row.startswith('H ') for row in flags.split('\0')):
        raise ValueError('Git tracks hidden or skipped changes. Restore normal tracking before updating.')
    if run(node, 'status', '--porcelain=v1', '-z', '--untracked-files=no'):
        raise ValueError('This copy contains local code changes. Save your changes and update manually; nothing was overwritten.')
    # A file can have identical contents but a new timestamp after a manual edit/undo.
    run(node, 'update-index', '--refresh')


def verify(node, data, *, base=None):
    inspect(node, data['repository'], base=base)
    clean(node)
    committed = json.loads(run(node, 'show', 'HEAD:' + core.MANIFEST))
    if committed != data:
        raise ValueError('The Git release manifest changed. Check the installed version again.')


def tree(node, commit):
    result = {}
    for row in run(node, 'ls-tree', '-r', '-z', commit).split('\0'):
        if not row:
            continue
        metadata, name = row.split('\t', 1)
        mode, kind, sha = metadata.split()
        core.safe_name(name)
        if mode != '100644' or kind != 'blob':
            raise ValueError('The Git release contains unsupported links or file modes.')
        result[name] = sha
    return result


def check_collisions(node, before, after, *, base=None):
    for name in after.keys() - before.keys():
        if core.target(node, name, base=base).exists():
            raise ValueError('Git update would overwrite a user file: ' + name)


def prepare(node, point, stage, *, base=None):
    old = core.installation(node, base=base)
    new = core.manifest(core.read(stage / core.MANIFEST))
    if old['repository'] != new['repository'] or core.version(new['version']) <= core.version(old['version']):
        raise ValueError('Wrong repository or non-increasing update version.')
    verify(node, old, base=base)
    core.verify_tree(stage, new, base=base)
    if core.read(point / 'transaction.json'):
        raise ValueError('Restore point already exists.')
    before = inspect(node, old['repository'], base=base)
    run(node, 'fetch', '--no-tags', '--no-recurse-submodules', URL, 'refs/tags/v' + new['version'])
    head = run(node, 'rev-parse', 'FETCH_HEAD^{commit}')
    if not re.fullmatch('[0-9a-f]{40}', head):
        raise ValueError('Invalid Git release commit.')
    if run(node, 'merge-base', before['head'], head) != before['head']:
        raise ValueError('This branch has its own commits. Update your development copy manually.')
    after_tree = tree(node, head)
    expected = {row['path'] for row in new['files']} | {core.MANIFEST}
    if set(after_tree) != expected:
        raise ValueError('The Git release and verified ZIP contain different files.')
    for name, sha in after_tree.items():
        body = core.target(stage, name, base=base).read_bytes()
        if hashlib.sha1(b'blob ' + str(len(body)).encode() + b'\0' + body).hexdigest() != sha:
            raise ValueError('The Git release differs from the verified ZIP: ' + name)
    before_tree = tree(node, before['head'])
    old_case = {name.casefold(): name for name in before_tree}
    if any(name.casefold() in old_case and old_case[name.casefold()] != name for name in after_tree):
        raise ValueError('Case-only release renames are not supported.')
    check_collisions(node, before_tree, after_tree, base=base)
    need = sum(row['bytes'] for row in new['files']) + 128 * 1024**2
    if shutil.disk_usage(node).free < need:
        raise OSError('Not enough free disk space for the Git update.')
    if inspect(node, old['repository'], base=base) != before:
        raise ValueError('The Git branch changed while preparing the update.')
    clean(node)
    data = {'node': str(node), 'stage': str(core.plain(stage, base=base)), 'old': old, 'new': new,
            'files': [], 'phase': 'prepared',
            'git': {'branch': before['branch'], 'before': before['head'], 'after': head}}
    core.write(point / 'transaction.json', data)
    return data


def validate_saved(node, data):
    saved = data['git']
    if saved.get('branch') != 'refs/heads/main':
        raise ValueError('Invalid Git restore branch.')
    for key, manifest_key in (('before', 'old'), ('after', 'new')):
        head = saved.get(key)
        if not isinstance(head, str) or not re.fullmatch('[0-9a-f]{40}', head):
            raise ValueError('Invalid Git restore commit.')
        if json.loads(run(node, 'show', head + ':' + core.MANIFEST)) != data[manifest_key]:
            raise ValueError('The saved Git release does not match its restore point.')


def apply(node, point, data, fault=None, *, base=None):
    current = inspect(node, data['old']['repository'], base=base)
    if current != {'branch': data['git']['branch'], 'head': data['git']['before']}:
        raise ValueError('The Git branch changed after preparing this update.')
    verify(node, data['old'], base=base)
    check_collisions(node, tree(node, data['git']['before']), tree(node, data['git']['after']), base=base)
    core.verify_tree(Path(data['stage']), data['new'], base=base)
    data['phase'] = 'applying'; core.write(point / 'transaction.json', data)
    run(node, 'merge', '--ff-only', '--no-edit', data['git']['after'])
    if fault:
        fault(0)
    verify(node, data['new'], base=base)
    data['phase'] = 'installed'; core.write(point / 'transaction.json', data)


def check_restore(node, data, *, base=None):
    current = inspect(node, data['old']['repository'], base=base)
    if current['branch'] != data['git']['branch'] or current['head'] not in {data['git']['before'], data['git']['after']}:
        raise ValueError('The Git branch changed after this update. Restore manually to preserve your work.')
    clean(node)
    check_collisions(node, tree(node, current['head']), tree(node, data['git']['before']), base=base)


def restore(node, point, data, *, base=None):
    check_restore(node, data, base=base)
    data['phase'] = 'restoring'; core.write(point / 'transaction.json', data)
    run(node, 'reset', '--keep', data['git']['before'])
    verify(node, data['old'], base=base)
    data['phase'] = 'restored'; core.write(point / 'transaction.json', data)
