import ctypes
from ctypes import wintypes
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import os
import tempfile


SHORTCUTS = {
    "comfyui": ("ComfyUI", "ComfyUI.ico"),
    "models": ("ComfyUI - Models", "Models.ico"),
    "output": ("ComfyUI - Output", "Output.ico"),
    "custom_nodes": ("ComfyUI - Custom nodes", "Custom_nodes.ico"),
}
ICON_DIRECTORY = Path(__file__).parent / "icons"


def find_launchers(comfy_directory):
    comfy_directory = Path(comfy_directory).resolve()
    portable_directory = comfy_directory.parent
    candidates = []
    for directory in (portable_directory, portable_directory / "advanced", comfy_directory):
        if not directory.is_dir():
            continue
        for path in sorted(directory.iterdir()):
            if path.suffix.lower() not in {".bat", ".cmd"} or not path.is_file():
                continue
            if not path.resolve().is_relative_to(portable_directory.resolve()):
                continue
            content = path.read_text(encoding="utf-8", errors="replace").lower()
            if "main.py" not in content:
                continue
            relative = path.relative_to(portable_directory).as_posix()
            candidates.append({"id": relative, "label": relative, "path": str(path.resolve())})
    return candidates


def shortcut_request(kind, launcher, comfy_directory, models_directory, output_directory, custom_nodes_directory):
    if kind not in SHORTCUTS:
        raise ValueError("Unknown shortcut type.")
    comfy_directory = Path(comfy_directory).resolve()
    if kind == "comfyui":
        selected = next((item for item in find_launchers(comfy_directory) if item["id"] == launcher), None)
        if selected is None:
            raise ValueError("Select an available ComfyUI launcher.")
        target = Path(selected["path"])
        working_directory = target.parent
    else:
        target = Path({"models": models_directory, "output": output_directory, "custom_nodes": custom_nodes_directory}[kind]).resolve()
        if not target.is_dir():
            raise ValueError("The target folder does not exist.")
        working_directory = target
    name, icon_name = SHORTCUTS[kind]
    icon = (ICON_DIRECTORY / icon_name).resolve()
    if not icon.is_file():
        raise ValueError("Shortcut icon is missing. Reinstall the RMS extension.")
    installation = hashlib.sha256(str(comfy_directory).casefold().encode("utf-8")).hexdigest()[:16]
    request = {
        "name": name,
        "target": str(target),
        "workingDirectory": str(working_directory),
        "icon": str(icon),
        "owner": f"RMS Helper:{installation}:{kind}",
        "previousOwner": f"RMS Keeper:{installation}:{kind}",
        "arguments": "",
    }
    if kind == "comfyui":
        runtime = comfy_directory / "user" / "rms-launch" / "runtime"
        if not runtime.resolve().is_relative_to(comfy_directory):
            raise ValueError("The RMS launcher directory must stay inside ComfyUI.")
        request["appId"] = f"RMS.Helper.ComfyUI.{installation}"
        request["runtimeDirectory"] = str(runtime)
        request["arguments"] = subprocess.list2cmdline(["-I", str(runtime / "console_launcher.py"), str(target), request["appId"]])
        request["target"] = sys.executable
    return request


def create_shortcut(request):
    if request.get("runtimeDirectory"):
        install_runtime(Path(request["runtimeDirectory"]))
    script = Path(__file__).with_name("desktop_shortcuts.ps1").read_text(encoding="utf-8")
    result = subprocess.run(
        ["powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
        input=json.dumps(request, ensure_ascii=True),
        capture_output=True, text=True, encoding="utf-8", timeout=20,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    if result.returncode:
        raise RuntimeError("Windows could not create the shortcut. Check desktop write permissions.")
    shortcut = json.loads(result.stdout.lstrip("\ufeff"))
    if request.get("appId"):
        for path in shortcut.get('paths', [shortcut['path']]):
            identity = subprocess.run(
                [sys.executable, "-I", str(Path(__file__).with_name("console_launcher.py")), "--shortcut", path, request["appId"]],
                capture_output=True, timeout=20, creationflags=subprocess.CREATE_NO_WINDOW,
            )
            if identity.returncode:
                raise RuntimeError("Windows could not set the shortcut taskbar identity.")
    refresh_desktop(Path(shortcut['path']).parent)
    return shortcut


def install_runtime(directory):
    # Shortcuts must survive removal or clean replacement of either extension.
    for source, destination in ((Path(__file__).with_name("console_launcher.py"), directory / "console_launcher.py"),
                                (ICON_DIRECTORY / "ComfyUI.ico", directory / "icons" / "ComfyUI.ico")):
        data = source.read_bytes()
        destination.parent.mkdir(parents=True, exist_ok=True)
        if destination.is_file() and destination.read_bytes() == data:
            continue
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as stream:
                temporary = Path(stream.name)
                stream.write(data)
            os.replace(temporary, destination)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)


def inspect_shortcuts(specifications):
    return shell_operation({"operation": "inspect", "specifications": specifications})


def remove_shortcuts(specification, expected):
    result = shell_operation({**specification, "operation": "remove", "expected": expected})
    if result['count']:
        refresh_desktop(Path(expected[0]['path']).parent)
    return result


def refresh_desktop(directory):
    notify = ctypes.WinDLL('shell32').SHChangeNotify
    notify.argtypes = (wintypes.LONG, wintypes.UINT, wintypes.LPCWSTR, ctypes.c_void_p)
    notify.restype = None
    # SHCNE_UPDATEDIR, SHCNF_PATHW | SHCNF_FLUSHNOWAIT: refresh without waiting on Explorer.
    notify(0x1000, 0x0005 | 0x3000, str(directory), None)


def shell_operation(request):
    result = subprocess.run(
        ["powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-Command",
         Path(__file__).with_suffix(".ps1").read_text(encoding="utf-8")],
        input=json.dumps(request, ensure_ascii=True), capture_output=True, text=True, encoding="utf-8",
        timeout=20, creationflags=subprocess.CREATE_NO_WINDOW,
    )
    if result.returncode:
        raise RuntimeError("Could not inspect or change desktop shortcuts. Refresh and try again.")
    return json.loads(result.stdout.lstrip("\ufeff"))
