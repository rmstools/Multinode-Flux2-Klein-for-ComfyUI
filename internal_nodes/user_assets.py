"""Shared, locally editable card and font assets outside the installed node."""
import json
from pathlib import Path


CARD_IMAGE_TYPES = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"}


def child(directory, name):
    if not name or name in {".", ".."} or "/" in name or "\\" in name or ":" in name:
        raise ValueError("Invalid asset name")
    path = directory / name
    if path.resolve() != path:
        raise ValueError("Asset location must not contain links")
    return path


def library(user_dir, group):
    return child(child(Path(user_dir).resolve(), "RMS_Multinode_assets"), group)


def card_asset(bundled, personal, filename):
    if filename != "prompts.json" and Path(filename).suffix.lower() not in CARD_IMAGE_TYPES:
        return None
    override = child(personal, filename)
    if override.is_file():
        if filename != "prompts.json":
            return override
        try:
            actions = json.loads(override.read_text(encoding="utf-8-sig"))
            if isinstance(actions, list) and all(isinstance(action, dict) and
                    all(isinstance(action.get(k), str) for k in ("id", "label", "text"))
                    and isinstance(action.get("image", ""), str) for action in actions):
                return override
        except (ValueError, OSError):
            pass
        print(f"[RMS Multinode] Could not load {override}. Using the bundled cards.")
    source = child(bundled, filename)
    return source if source.is_file() else None


def open_card_directory(bundled, personal):
    personal.mkdir(parents=True, exist_ok=True)
    example = child(personal, "prompts.example.json")
    if not example.exists():
        data = (bundled / "prompts.json").read_bytes()
        try:
            with example.open("xb") as stream:
                stream.write(data)
        except FileExistsError:
            pass
    return personal
