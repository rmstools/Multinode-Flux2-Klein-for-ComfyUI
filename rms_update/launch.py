"""Recognize the owning Portable launcher without closing an interactive shell."""
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys

import psutil


def batch_path(value, cwd, comfy):
    path = (Path(cwd) / value).resolve()
    if (not path.is_relative_to(comfy.parent) or path.suffix.lower() not in {'.bat', '.cmd'}
            or not path.is_file() or 'main.py' not in path.read_text(encoding='utf-8', errors='replace').lower()):
        raise ValueError('Unrecognized ComfyUI batch launcher.')
    return path


def command_for(batch, comfy, wrapped=False):
    if wrapped:
        wrapper = comfy / 'user/rms-launch/runtime/console_launcher.py'
        identity = hashlib.sha256(str(comfy).casefold().encode('utf-8')).hexdigest()[:16]
        return [sys.executable, '-I', str(wrapper), str(batch), f'RMS.Helper.ComfyUI.{identity}']
    cmd = str(Path(os.environ['SystemRoot']) / 'System32/cmd.exe')
    # Match the existing RMS launcher: expand a quoted path once, no shell interpolation.
    return f'"{cmd}" /d /v:off /s /c ""%RMS_HELPER_LAUNCHER%""'


def recognize(process, comfy):
    """Return only a dedicated CMD /c BAT and its exact RMS wrapper, if any."""
    comfy = Path(comfy).resolve()
    shell = process.parent()
    cmd = Path(os.environ['SystemRoot']) / 'System32/cmd.exe'
    if not shell or Path(shell.exe()).resolve() != cmd.resolve():
        return None
    # Interactive CMD (/k or no /c), compound commands and BAT arguments are not ours.
    command = ' '.join(shell.cmdline()[1:])
    match = re.fullmatch(r'(?:(?:/d|/v:off|/s)\s+)*/c\s+(?:call\s+)?(.+)', command, re.I)
    if not match:
        return None
    value = match[1].strip().strip('"')
    if value.casefold() == '%rms_helper_launcher%':
        value = shell.environ().get('RMS_HELPER_LAUNCHER', '')
    if not value:
        return None
    batch = batch_path(value, shell.cwd(), comfy)
    parents = [shell]
    wrapper = shell.parent()
    wrapped = bool(wrapper and wrapper.cmdline() == command_for(batch, comfy, wrapped=True))
    if wrapped:
        parents.append(wrapper)
    return batch, wrapped, parents


def capture(process, comfy):
    if os.name != 'nt':
        return None
    try:
        found = recognize(process, comfy)
        if found:
            batch, wrapped, _ = found
            return {'batch': str(batch), 'sha256': hashlib.sha256(batch.read_bytes()).hexdigest(),
                    'wrapped': wrapped}
    except (OSError, ValueError, psutil.Error):
        pass
    return None


def validate(plan, comfy):
    comfy = Path(comfy).resolve()
    batch = batch_path(plan['batch'], comfy.parent, comfy)
    if hashlib.sha256(batch.read_bytes()).hexdigest() != plan['sha256']:
        raise ValueError('ComfyUI launcher changed. Check updates again before installing.')
    if not isinstance(plan['wrapped'], bool):
        raise ValueError('Invalid ComfyUI console launcher.')
    if plan['wrapped'] and not (comfy / 'user/rms-launch/runtime/console_launcher.py').is_file():
        raise ValueError('RMS console launcher is missing. Repair the desktop shortcut first.')
    return batch


def owning_shells(process, comfy):
    if os.name != 'nt':
        return []
    try:
        found = recognize(process, comfy)
        if not found:
            return []
        parents = found[2]
        child = process
        console_host = (Path(os.environ['SystemRoot']) / 'System32/conhost.exe').resolve()
        for parent in parents:
            if any(p.pid != child.pid and Path(p.exe()).resolve() != console_host for p in parent.children()):
                # A shared shell/wrapper may own other work. Leave it alone.
                return []
            child = parent
        return parents
    except (OSError, ValueError, psutil.Error):
        return []


def start(saved, comfy, hidden=False):
    command, cwd = saved['command'], saved['cwd']
    environment = os.environ.copy()
    plan = saved.get('console')
    if os.name == 'nt' and plan and not hidden:
        batch = validate(plan, comfy)
        command, cwd = command_for(batch, Path(comfy).resolve(), plan['wrapped']), str(batch.parent)
        environment['RMS_HELPER_LAUNCHER'] = str(batch)
    if hidden:
        return subprocess.Popen(command, cwd=cwd, env=environment, close_fds=True,
                                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
    # Do not set even stdin here: Popen would then set STARTF_USESTDHANDLES and
    # copy the hidden updater's NUL stdout/stderr into the otherwise visible console.
    return subprocess.Popen(command, cwd=cwd, env=environment, close_fds=True,
                            creationflags=subprocess.CREATE_NEW_CONSOLE if os.name == 'nt' else 0)
