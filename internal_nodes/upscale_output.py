"""Folder selections and collision-safe batch copies; no inference dependencies."""
from pathlib import Path
import re
import shutil
import uuid

SELECTIONS = {}
EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".avif"}


def select_folder(directory):
    root = Path(directory).resolve(strict=True)
    if not root.is_dir():
        raise ValueError("Choose a folder")
    files = sorted((p.resolve() for p in root.rglob("*")
                    if p.is_file() and not p.is_symlink() and p.suffix.lower() in EXTENSIONS
                    and p.resolve().is_relative_to(root)), key=lambda p: str(p).casefold())
    token = uuid.uuid4().hex
    SELECTIONS[token] = (root, files)
    return {"selection": token, "folder": root.name, "files": [
        {"name": p.name, "webkitRelativePath": p.relative_to(root).as_posix(),
         "sourceSelection": {"token": token, "index": i}} for i, p in enumerate(files)]}


def resolve_source(selection):
    try:
        root, files = SELECTIONS[selection["token"]]
        index = selection["index"]
        if type(index) is not int or index < 0:
            raise ValueError()
        path = files[index]
        if path.resolve(strict=True) != path or not path.is_relative_to(root) or not path.is_file():
            raise ValueError()
        return path
    except (KeyError, IndexError, TypeError, OSError, ValueError):
        raise ValueError("Source folder is no longer available. Choose it again.") from None


def output_options(options, item):
    options = options or {}
    if not isinstance(options, dict) or not isinstance(item, dict):
        raise ValueError("Invalid upscale save options")
    same_folder = options.get("source_folder") is True and bool(item.get("source_selection"))
    keep_name = options.get("keep_name") is True
    if not same_folder and not keep_name:
        return None
    selection = item.get("source_selection")
    source = resolve_source(selection) if same_folder else None
    name = source.name if source else str(item.get("filename", "image")).replace("\\", "/").rsplit("/", 1)[-1]
    # Only a basename may influence naming; the destination always comes from a selection.
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", Path(name).stem).strip(" .") or "image"
    return {"source_folder": same_folder, "selection": selection if same_folder else None,
            "name": f"{stem[:160]} (upscale)" if keep_name else None}


def apply_output_options(prompt, options, item):
    import json
    settings = output_options(options, item)
    outputs = [node for node in prompt.values() if node.get("class_type") == "RMSBridgeOutput"]
    if settings and not outputs:
        raise ValueError("Upscale save settings require RMSBridgeOutput in the workflow")
    for node in outputs:
        # Explicitly clear a stale setting saved in an edited workflow when both toggles are off.
        node.setdefault("inputs", {})["save_options"] = json.dumps(settings) if settings else ""


def save_unique_image(image, directory, stem, **kwargs):
    directory = Path(directory)
    for index in range(1, 1000000):
        name = f"{stem}{f' ({index})' if index > 1 else ''}.png"
        path = directory / name
        try:
            handle = path.open("xb")
        except FileExistsError:
            continue
        try:
            with handle:
                image.save(handle, format="PNG", **kwargs)
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        return path
    raise OSError("No available output filename")


def copy_to_source(saved, options):
    if not options or not options.get("source_folder"):
        return
    source = resolve_source(options.get("selection"))
    saved = Path(saved)
    if saved.parent.resolve() == source.parent:
        return
    for index in range(1, 1000000):
        destination = source.parent / f"{saved.stem}{f' ({index})' if index > 1 else ''}{saved.suffix}"
        try:
            handle = destination.open("xb")
        except FileExistsError:
            continue
        try:
            with handle, saved.open("rb") as incoming:
                shutil.copyfileobj(incoming, handle)
        except BaseException:
            destination.unlink(missing_ok=True)
            raise
        return
    raise OSError("No available output filename")
