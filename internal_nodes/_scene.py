"""Shared scene-widget parsing for Multinode Room 3D bridges.

Both ``bridge_nodes.RMSBridgeInput`` and ``room_planner_3d.MultinodeRoom3DNode``
need to read the Room 3D scene widget, which may arrive as a raw JSON string or
as a ``{"scene_json": ...}`` wrapper. Keeping one implementation here avoids the
two copies drifting apart.
"""
from __future__ import annotations

import json
import os
from typing import Any

# Room 3D keeps its scenes, plans and renders here instead of directly in
# ComfyUI/input. The core LoadImage node lists the input directory with a
# non-recursive ``os.listdir``, so anything at the top level shows up in the
# image dropdown of every workflow; a subdirectory keeps these private files
# out of it.
STORAGE_SUBDIR = "RMS/multinode/room_3d"


def scene_meta(scene_widget: Any) -> dict:
    """Parse a scene widget into its metadata dict; return ``{}`` when empty/invalid."""
    if not scene_widget:
        return {}
    try:
        if isinstance(scene_widget, str):
            return json.loads(scene_widget or "{}")
        if isinstance(scene_widget, dict):
            raw = scene_widget.get("scene_json", "{}")
            if isinstance(raw, dict):
                return raw
            return json.loads(raw or "{}")
    except Exception:
        return {}
    return {}


def resolve_input_asset(input_dir: str, relative: str) -> str | None:
    """Resolve a scene-referenced asset inside ``input_dir``, or return None.

    Two locations are tried, in order:

    1. the path exactly as stored — current scenes store
       ``RMS/multinode/room_3d/<file>``;
    2. the same basename inside the storage subdirectory — scenes saved before
       the files moved out of the input root still name them at top level, and
       must keep resolving after the one-time migration.

    Both candidates are confined to ``input_dir``: a stored path is untrusted
    input that reaches here from a saved workflow.
    """
    name = str(relative or "").strip()
    if not name:
        return None
    root = os.path.realpath(input_dir)
    normalized_root = os.path.normcase(root)
    for candidate in (name, os.path.join(*STORAGE_SUBDIR.split("/"), os.path.basename(name))):
        try:
            full = os.path.realpath(os.path.join(root, candidate))
        except (OSError, ValueError):
            continue
        try:
            if os.path.commonpath([normalized_root, os.path.normcase(full)]) != normalized_root:
                continue
        except ValueError:
            continue
        if os.path.isfile(full):
            return full
    return None
