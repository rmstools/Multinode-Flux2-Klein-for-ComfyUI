import ast
import hashlib
import os
from pathlib import Path
import re
import tempfile
import threading

_launcher_lock = threading.Lock()
_tokens = re.compile(r'"[^"\r\n]*"|[^\s"]+')


def _launcher_path(comfy_directory, launcher):
    from .desktop_shortcuts import find_launchers
    selected = next((item for item in find_launchers(comfy_directory) if item["id"] == launcher), None)
    if selected is None:
        raise ValueError("Select an available ComfyUI launcher.")
    path = Path(selected["path"])
    if not path.is_relative_to(Path(comfy_directory).resolve().parent):
        raise ValueError("The launcher must be inside this ComfyUI installation.")
    return path


def _launch_line(data):
    if b"\x00" in data:
        raise ValueError("This launcher's encoding is not supported for editing.")
    # Latin-1 round-trips bytes, including UTF-8 and Windows code pages.
    text = data.decode("latin-1")
    lines = text.splitlines(keepends=True)
    matches = []
    for index, line in enumerate(lines):
        body = line.removeprefix("\xef\xbb\xbf")
        tokens = list(_tokens.finditer(body))
        values = [token[0].strip('"') for token in tokens]
        main = [i for i, value in enumerate(values) if value.replace("\\", "/").split("/")[-1].lower() == "main.py"]
        if not main or not values or values[0].lower() in {"rem", "@rem", "echo", "@echo"} or body.lstrip().startswith("::"):
            continue
        executable = values[0].lstrip("@").replace("\\", "/").split("/")[-1].lower()
        if not re.fullmatch(r"python(?:[0-9.]+)?(?:\.exe)?", executable) or len(main) != 1 or "-c" in values or "-m" in values:
            raise ValueError("Select a launcher that runs Python main.py directly.")
        cursor = 0
        for token in tokens:
            if body[cursor:token.start()].strip() or (cursor and token.start() == cursor):
                raise ValueError("This launcher has unsupported command syntax.")
            if not token[0].startswith('"') and any(c in token[0] for c in "&|<>^()"):
                raise ValueError("Editing chained or multiline launch commands is unsupported.")
            cursor = token.end()
        if body[cursor:].strip():
            raise ValueError("This launcher has unsupported command syntax.")
        matches.append((index, body, tokens, values, main[0]))
    if len(matches) != 1:
        raise ValueError("The launcher must contain exactly one Python main.py command.")
    return lines, matches[0]


def _state(data, flags=("--cache-none",)):
    _, (_, _, _, values, main) = _launch_line(data)
    arguments = values[main + 1:]
    conflicts = [value for value in arguments if value.split("=", 1)[0] in {"--cache-classic", "--cache-lru", "--cache-ram"}] if '--cache-none' in flags else []
    enabled = all(flag in arguments for flag in flags)
    if "--disable-dynamic-vram" in flags and "--enable-dynamic-vram" in arguments:
        enabled = False  # ComfyUI gives the explicit enable flag precedence.
    return {"enabled": enabled, "version": hashlib.sha256(data).hexdigest(),
            "conflicts": conflicts, "activeFlags": [flag for flag in flags if flag in arguments]}


def read_launcher_cache(comfy_directory, launcher):
    with _launcher_lock:
        return _state(_launcher_path(comfy_directory, launcher).read_bytes())


def read_launcher_low_vram(comfy_directory, launcher):
    with _launcher_lock:
        return {**_state(_launcher_path(comfy_directory, launcher).read_bytes(), ('--disable-dynamic-vram',)),
                'supported': bool(_low_vram_flags(comfy_directory))}


def update_launcher_cache(comfy_directory, launcher, enabled, version):
    return _update_flags(comfy_directory, launcher, enabled, version, ("--cache-none",))


def update_launcher_low_vram(comfy_directory, launcher, enabled, version):
    if enabled is True and not _low_vram_flags(comfy_directory):
        raise ValueError('This ComfyUI version does not support Low VRAM mode. Update ComfyUI first.')
    # Remove the cache flag used by the previous RMS Low VRAM policy.
    # Other user tuning (port, reserve, attention, cache-lru/ram) is preserved.
    return _update_flags(comfy_directory, launcher, enabled, version, ('--disable-dynamic-vram',),
                         remove=('--enable-dynamic-vram', '--cache-none'))


def _low_vram_flags(comfy_directory):
    """Inspect CLI declarations without importing ComfyUI or starting CUDA.

    Older ComfyUI versions must not receive an unsupported startup argument.
    Low VRAM is optional; normal launch and Reset use ComfyUI's own defaults.
    """
    try:
        tree = ast.parse((Path(comfy_directory) / 'comfy/cli_args.py').read_text(encoding='utf-8-sig'))
    except (OSError, UnicodeError, SyntaxError):
        return ()
    for call in ast.walk(tree):
        if (isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute)
                and call.func.attr == 'add_argument'
                and any(isinstance(arg, ast.Constant) and arg.value == '--disable-dynamic-vram' for arg in call.args)):
            return ('--disable-dynamic-vram',)
    return ()


def _set_flags(data, add, remove):
    lines, (index, body, tokens, values, main) = _launch_line(data)
    updated = body
    for i in reversed(range(main + 1, len(tokens))):
        if values[i] in remove:
            updated = updated[:tokens[i - 1].end()] + updated[tokens[i].end():]
    remaining = [value for value in values[main + 1:] if value not in remove]
    missing = [flag for flag in add if flag not in remaining]
    if missing:
        end = list(_tokens.finditer(updated))[-1].end()
        updated = updated[:end] + ' ' + ' '.join(missing) + updated[end:]
    prefix = '\xef\xbb\xbf' if lines[index].startswith('\xef\xbb\xbf') else ''
    lines[index] = prefix + updated
    return ''.join(lines).encode('latin-1')


def _default_command(data):
    lines, (index, body, tokens, values, main) = _launch_line(data)
    # Reset launch tuning while keeping Manager available and CPU selection.
    # Keep paths, Python switches and BAT control commands. Remove informational
    # echo text (including the stock driver/VC Runtime links) on explicit reset.
    arguments = values[main + 1:]
    defaults = [flag for flag in ("--cpu", "--windows-standalone-build") if flag in arguments]
    if "python_embeded" in values[0].replace("\\", "/").lower().split("/") and "--windows-standalone-build" not in defaults:
        defaults.append("--windows-standalone-build")
    defaults.append("--enable-manager")
    updated = body[:tokens[main].end()] + (" " + " ".join(defaults) if defaults else "") + body[tokens[-1].end():]
    prefix = "\xef\xbb\xbf" if lines[index].startswith("\xef\xbb\xbf") else ""
    lines[index] = prefix + updated
    bom = "\xef\xbb\xbf" if data.startswith(b"\xef\xbb\xbf") else ""
    if bom:
        lines[0] = lines[0].removeprefix(bom)
    # Removing the sole body of an IF/FOR block could invalidate the BAT.
    structured = any(re.match(r"@?(?:if|for|else)\b|[()]", line.strip(), re.IGNORECASE) for line in lines)
    def keep(line):
        command = line.strip()
        # Redirected/chained echo can write configuration or run another command.
        # Leave these intact, along with echo on/off and conditional BAT wrappers.
        if structured or any(char in command for char in "&|<>^()"):
            return True
        return (not re.match(r"@?echo(?:\s|[.:/])", command, re.IGNORECASE)
                or bool(re.fullmatch(r"@?echo\s+(?:off|on)", command, re.IGNORECASE)))
    return (bom + "".join(line for line in lines if keep(line))).encode("latin-1")


def read_launcher_reset(comfy_directory, launcher):
    with _launcher_lock:
        data = _launcher_path(comfy_directory, launcher).read_bytes()
        return {"version": hashlib.sha256(data).hexdigest(), "canReset": _default_command(data) != data}


def reset_launcher_flags(comfy_directory, launcher, version):
    if not isinstance(version, str):
        raise ValueError("Expected a launcher version.")
    with _launcher_lock:
        path = _launcher_path(comfy_directory, launcher)
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != version:
            raise ValueError("The launcher changed outside this settings window. Reload its settings and try again.")
        replacement = _default_command(data)
        if replacement == data:
            return False
        _write_launcher(path, data, replacement)
        return True


def _write_launcher(path, data, replacement):
    backup = path.with_name(path.name + ".rms-helper.bak")
    try:
        with backup.open("xb") as stream:
            stream.write(data)
    except FileExistsError:
        pass
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=path.name + ".", suffix=".tmp", delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(replacement)
            stream.flush()
            os.fsync(stream.fileno())
        if path.read_bytes() != data:
            raise ValueError("The launcher changed outside this settings window. Reload its settings and try again.")
        os.replace(temporary, path)
        if path.read_bytes() != replacement:
            raise RuntimeError("The launcher changed immediately after saving. Reload its settings and try again.")
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def _update_flags(comfy_directory, launcher, enabled, version, flags, remove=()):
    if type(enabled) is not bool or not isinstance(version, str):
        raise ValueError("Expected an enabled boolean and launcher version.")
    with _launcher_lock:
        path = _launcher_path(comfy_directory, launcher)
        data = path.read_bytes()
        current = _state(data, flags)
        if version != current["version"]:
            raise ValueError("The launcher changed outside this settings window. Reload its settings and try again.")
        if enabled and current["conflicts"]:
            raise ValueError("Another cache mode is already set: " + ", ".join(current["conflicts"]) + ". The launcher was not changed.")
        add = flags if enabled else ()
        remove = remove + (() if enabled else flags)
        replacement = _set_flags(data, add, remove)
        if replacement == data:
            return current
        _write_launcher(path, data, replacement)
        return _state(replacement, flags)
