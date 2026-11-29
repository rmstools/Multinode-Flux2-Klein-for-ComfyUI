"""Multinode-internal Python nodes.

These are forks of the standalone RMS Compositor and Room Planner 3D Python
classes, owned by Multinode. Bridge Input invokes the internal compositor
directly from serialized project JSON; Room 3D keeps its private renderer.
Edits to the standalone RMSImageCompositor / RMSRoomPlanner3D classes therefore
do not affect Multinode generations and vice versa. Lightweight reusable
workflow nodes and face detection are bundled here so RMS is optional.

HTTP routes and storage subfolders are also renamed (`/multinode_compositor/*`,
`/multinode_room/*`, `multinode_compositor/` folder) to avoid collisions with
the standalone versions when both are loaded into the same ComfyUI process.
"""

from __future__ import annotations

from .compositor import (
    NODE_CLASS_MAPPINGS as _COMPOSITOR_MAPPINGS,
    NODE_DISPLAY_NAME_MAPPINGS as _COMPOSITOR_NAMES,
)
from .room_planner_3d import (
    NODE_CLASS_MAPPINGS as _ROOM_MAPPINGS,
    NODE_DISPLAY_NAME_MAPPINGS as _ROOM_NAMES,
)
from .inpaint_crop_stitch import NODE_CLASS_MAPPINGS as _INPAINT_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS as _INPAINT_NAMES
from .inpaint_crop_compose import NODE_CLASS_MAPPINGS as _COMPOSE_CROP_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS as _COMPOSE_CROP_NAMES
from .gguf_loaders import NODE_CLASS_MAPPINGS as _GGUF_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS as _GGUF_NAMES

# Route registration is a side effect and remains private to Multinode.
from . import controlnet_editor_routes as _controlnet_editor_routes  # noqa: F401

NODE_CLASS_MAPPINGS: dict = {}
NODE_CLASS_MAPPINGS.update(_COMPOSITOR_MAPPINGS)
NODE_CLASS_MAPPINGS.update(_ROOM_MAPPINGS)
NODE_CLASS_MAPPINGS.update(_INPAINT_MAPPINGS)
NODE_CLASS_MAPPINGS.update(_COMPOSE_CROP_MAPPINGS)
NODE_CLASS_MAPPINGS.update(_GGUF_MAPPINGS)

NODE_DISPLAY_NAME_MAPPINGS: dict = {}
NODE_DISPLAY_NAME_MAPPINGS.update(_COMPOSITOR_NAMES)
NODE_DISPLAY_NAME_MAPPINGS.update(_ROOM_NAMES)
NODE_DISPLAY_NAME_MAPPINGS.update(_INPAINT_NAMES)
NODE_DISPLAY_NAME_MAPPINGS.update(_COMPOSE_CROP_NAMES)
NODE_DISPLAY_NAME_MAPPINGS.update(_GGUF_NAMES)

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
