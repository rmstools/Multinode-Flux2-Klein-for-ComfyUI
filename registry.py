"""Workflow registry for RMS Multinode.

Scans ``RMS_Multinode/workflows/<mode>/manifest.json`` and exposes the available
modes plus their API-format workflow templates. The registry is read fresh on
demand so the frontend "Reload Workflows" button picks up edits without
restarting ComfyUI.
"""
from __future__ import annotations

import copy
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

_REVISION = re.compile(r"[a-f0-9]{64}")
_ONE_NODE_DIR = Path(os.path.dirname(os.path.abspath(__file__)))
WORKFLOW_DIR = _ONE_NODE_DIR / "workflows"

# RMSBridgeInput now exposes a single ``params_json`` widget. Collapsing the old
# ~50 positional widgets into one JSON payload removed the class of bug this
# machinery used to defend against: ComfyUI's converted-widget serializer could
# omit one hidden value and shift every later API input. With one widget there
# is nothing to shift. ``_BRIDGE_INPUT_FIELDS`` is therefore the *widget* schema
# (kept in exact sync with INPUT_TYPES for the drift check), while
# ``_BRIDGE_PARAMS_FIELDS`` is the order-independent JSON key vocabulary that the
# manifest binds to — new keys may be added freely and never shift anything.
_BRIDGE_INPUT_FIELDS = ("params_json",)
_BRIDGE_INPUT_DEFAULTS = ("{}",)

# JSON payload vocabulary (params_json keys) with defaults. Manifest fields are
# validated against this set. Mirror of RMSBridgeInput.PARAMS in bridge_nodes.py;
# duplicated as a literal so the AST-only contract tests need no ComfyUI import.
_BRIDGE_PARAMS_FIELDS = (
    '_bridge_version',
    'mode',
    'text',
    'steps',
    'seed',
    'save_metadata',
    'mask_blend',
    'context_area',
    'image_file',
    'mask_file',
    'reference_file',
    'compositor_json',
    'scene_json',
    'diffusion_model',
    'clip',
    'vae',
    'lora_1',
    'lora_1_strength',
    'lora_2',
    'lora_2_strength',
    'lora_3',
    'lora_3_strength',
    'control_pose_json',
    'control_layers_json',
    'control_depth_cache',
    'control_skeleton_only',
    'resize_to',
    'width',
    'height',
    'final_resolution',
)
_LEGACY_BRIDGE_OUTPUTS = ('diffusion_model', 'clip', 'vae', 'external_model_1', 'external_model_2', 'external_model_3', 'external_model_4', 'external_model_5', 'external_model_6', 'lora_1', 'lora_1_strength', 'lora_2', 'lora_2_strength', 'lora_3', 'lora_3_strength', 'original_image', 'mask', 'has_image', 'manual_mask', 'reference_image', 'source_mask', 'text', 'seed', 'steps', 'megapixels', 'save_metadata', 'mask_invert', 'mask_expand', 'mask_blend', 'context_area', 'has_reference', 'control_image', 'kontex', 'crop_processing_resolution', 'total_pixels', 'detector_expand', 'detector_blur', 'negative', 'width', 'height', 'batch_size', 'sampler_name', 'scheduler', 'shift', 'downscale', 'final_res', 'compositor_has_brush', 'compositor_original_image', 'compositor_has_multiple_objects', 'control_depth_mode')
_BRIDGE_V2_OUTPUT_NAMES = ('diffusion_model', 'clip', 'vae', 'face_detector', 'face_detail_detector', 'lora_1', 'lora_1_strength', 'lora_2', 'lora_2_strength', 'lora_3', 'lora_3_strength', 'original_image', 'mask', 'has_manual_mask', 'reference_image', 'text', 'seed', 'steps', 'save_metadata', 'mask_blend', 'context_area', 'has_reference', 'control_image', 'resize_to', 'width', 'height', 'input_downscale', 'final_resolution', 'compositor_has_brush', 'use_depth_control')
_BRIDGE_V3_OUTPUT_NAMES = ('diffusion_model', 'clip', 'vae', 'lora_1', 'lora_1_strength', 'lora_2', 'lora_2_strength', 'lora_3', 'lora_3_strength', 'face_detector', 'face_detail_detector', 'original_image', 'mask', 'has_manual_mask', 'reference_image', 'text', 'seed', 'steps', 'save_metadata', 'mask_blend', 'context_area', 'has_reference', 'control_image', 'resize_to', 'width', 'height', 'input_downscale', 'final_resolution', 'compositor_has_brush', 'use_depth_control')
_BRIDGE_V4_OUTPUT_NAMES = ('diffusion_model', 'clip', 'vae', 'lora_1', 'lora_1_strength', 'lora_2', 'lora_2_strength', 'lora_3', 'lora_3_strength', 'face_detector', 'face_detail_detector', 'image', 'mask', 'has_manual_mask', 'reference_image', 'text', 'seed', 'steps', 'save_metadata', 'mask_blend', 'context_area', 'has_reference', 'resize_to', 'width', 'height', 'input_downscale', 'final_resolution', 'compositor_has_brush', 'use_depth_control')
_BRIDGE_V5_OUTPUT_NAMES = ('diffusion_model', 'clip', 'vae', 'lora_1', 'lora_1_strength', 'lora_2', 'lora_2_strength', 'lora_3', 'lora_3_strength', 'face_detector', 'face_detail_detector', 'image', 'mask', 'has_manual_mask', 'reference_image', 'text', 'seed', 'steps', 'save_metadata', 'mask_blend', 'context_area', 'has_reference', 'resize_to', 'width', 'height', 'final_resolution', 'compositor_has_brush', 'use_depth_control')
_BRIDGE_V6_OUTPUT_NAMES = ('diffusion_model', 'clip', 'vae', 'lora_1', 'lora_1_strength', 'lora_2', 'lora_2_strength', 'lora_3', 'lora_3_strength', 'face_detector', 'face_detail_detector', 'image', 'mask', 'has_manual_mask', 'reference_image', 'has_reference', 'text', 'seed', 'steps', 'save_metadata', 'mask_blend', 'context_area', 'resize_to', 'final_resolution', 'compositor_has_brush', 'use_depth_control')
_BRIDGE_V7_OUTPUT_NAMES = ('diffusion_model', 'clip', 'vae', 'lora_1', 'lora_1_strength', 'lora_2', 'lora_2_strength', 'lora_3', 'lora_3_strength', 'image', 'mask', 'has_manual_mask', 'reference_image', 'has_reference', 'text', 'seed', 'steps', 'save_metadata', 'mask_blend', 'context_area', 'resize_to', 'final_resolution', 'compositor_has_brush', 'use_depth_control')
_BRIDGE_V8_OUTPUT_NAMES = ('diffusion_model', 'clip', 'vae', 'lora_1', 'lora_1_strength', 'lora_2', 'lora_2_strength', 'lora_3', 'lora_3_strength', 'image', 'mask', 'mask_blend', 'reference_image', 'has_reference', 'text', 'seed', 'steps', 'save_metadata', 'context_area', 'resize_to', 'final_resolution', 'compositor_has_brush', 'use_depth_control')
_BRIDGE_OUTPUT_NAMES = ('diffusion_model', 'clip', 'vae', 'lora_1', 'lora_1_strength', 'lora_2', 'lora_2_strength', 'lora_3', 'lora_3_strength', 'image', 'mask', 'mask_blend', 'reference_image', 'has_reference', 'compositor_has_brush', 'use_depth_control', 'text', 'seed', 'steps', 'save_metadata', 'context_area', 'resize_to', 'final_resolution')
_BRIDGE_RENAMES = {'external_model_1': 'face_detector', 'external_model_2': 'face_detail_detector', 'crop_processing_resolution': 'resize_to', 'kontex': 'context_area', 'detector_blur': 'mask_blend', 'downscale': 'resize_to', 'input_downscale': 'resize_to', 'final_res': 'final_resolution', 'manual_mask': 'has_manual_mask', 'control_depth_mode': 'use_depth_control', 'compositor_original_image': 'image', 'original_image': 'image', 'control_image': 'image', 'source_mask': 'mask'}

_BRIDGE_PARAMS_DEFAULTS = (
    9,
    '',
    '',
    4,
    0,
    True,
    64,
    1.5,
    '',
    '',
    '',
    '{}',
    '{}',
    '',
    '',
    '',
    '',
    1.0,
    '',
    1.0,
    '',
    1.0,
    '{"canvas_width": 512, "canvas_height": 512, "people": []}',
    '{"image": {"v": false, "a": 0.25}, "skeleton": {"v": false, "a": 1.0}, "depth": {"v": true, "a": 1.0}}',
    '',
    False,
    1024,
    1024,
    1024,
    4096,
)
# Widget schema per bridge class (positional widgets_values ↔ INPUT_TYPES).
_BRIDGE_SCHEMAS = {
    "RMSBridgeInput": (_BRIDGE_INPUT_FIELDS, _BRIDGE_INPUT_DEFAULTS),
}
# Named field vocabulary a manifest may bind per bridge class.
_BRIDGE_PARAMS_BY_CLASS = {
    "RMSBridgeInput": frozenset(_BRIDGE_PARAMS_FIELDS),
}
_INPUT_BRIDGE_TYPES = frozenset(_BRIDGE_SCHEMAS)
_OUTPUT_BRIDGE_TYPES = frozenset({"RMSBridgeOutput"})
_BRIDGE_MANIFEST_BINDING_KEYS = (
    "prompt", "seed", "image", "mask", "reference", "compositor",
    "scene", "room_planner",
)


def _flatten_widget_fields(input_types: dict) -> list[str]:
    """Field names ComfyUI serializes as a positional ``widgets_values`` array.

    Required inputs come first, then optional, matching the widget creation
    order. Socket-only inputs (IMAGE/MASK/…) carry no widget value and are
    skipped; a custom widget such as ``RP3D_SCENE`` is kept because it declares
    a default value.
    """
    names: list[str] = []
    for section in ("required", "optional"):
        for name, spec in (input_types.get(section) or {}).items():
            if not isinstance(spec, (list, tuple)) or not spec:
                continue
            is_combo = isinstance(spec[0], (list, tuple))
            opts = spec[1] if len(spec) > 1 and isinstance(spec[1], dict) else {}
            if is_combo or "default" in opts:
                names.append(name)
    return names


_schema_checked = False


def _validate_bridge_schemas() -> None:
    """Warn loudly if a Bridge schema drifts from the node's INPUT_TYPES order.

    ComfyUI stores Bridge widgets as a *positional* array, so the field lists
    above must stay in exact sync with each node's INPUT_TYPES — append-only. A
    silent reorder or mid-list insertion would shift every previously saved
    workflow. This read-only check turns that latent hazard into a visible
    startup warning instead of corrupted files. It never raises: a warning is
    enough to catch the mistake during development.
    """
    global _schema_checked
    if _schema_checked:
        return
    _schema_checked = True
    try:
        from .bridge_nodes import RMSBridgeInput
    except Exception:
        # Standalone/registry-only context (no torch) — nothing to validate.
        return
    expected = {
        "RMSBridgeInput": (RMSBridgeInput, _BRIDGE_INPUT_FIELDS),
    }
    for label, (node_cls, fields) in expected.items():
        schema_fields, schema_defaults = _BRIDGE_SCHEMAS[label]
        if len(schema_fields) != len(schema_defaults):
            print(f"[RMS Multinode] SCHEMA ERROR: {label} has {len(schema_fields)} fields "
                  f"but {len(schema_defaults)} defaults — fix the lists in registry.py")
        try:
            live = _flatten_widget_fields(node_cls.INPUT_TYPES())
        except Exception as exc:  # noqa: BLE001
            print(f"[RMS Multinode] SCHEMA WARNING: cannot introspect {label}: {exc}")
            continue
        if live != list(fields):
            print(
                f"[RMS Multinode] SCHEMA DRIFT for {label}: Bridge widget order no longer "
                f"matches the registry schema.\n    node  : {live}\n    schema: {list(fields)}\n"
                "    Saved workflows will read shifted values. Keep the registry field "
                "list append-only and in the exact INPUT_TYPES order."
            )


def _read_json(path: Path) -> dict[str, Any] | None:
    try:
        # utf-8-sig accepts normal UTF-8 and also tolerates a BOM added by
        # Windows editors/PowerShell, so one edited manifest cannot disappear
        # from the mode registry.
        with open(path, "r", encoding="utf-8-sig") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else None
    except Exception as exc:  # noqa: BLE001 - registry must never crash the server
        print(f"[RMS Multinode] failed to read {path}: {exc}")
        return None


def _safe_workflow_path(mode_dir: Path, workflow_name: str) -> Path | None:
    """Resolve the workflow file inside its mode folder, blocking path escapes."""
    base = mode_dir.resolve()
    target = (base / (workflow_name or "workflow.json")).resolve()
    try:
        target.relative_to(base)
    except ValueError:
        return None
    return target


def _ui_path_for(api_path: Path) -> Path:
    """Sibling file holding the full LiteGraph/UI workflow next to the API one.

    ``foo_bridge_workflow.json`` → ``foo_bridge_workflow.ui.json``.

    The UI file is only used by the bundled-workflow editor: it preserves node
    positions, colors, groups, collapsed flags, and other LiteGraph metadata
    that the API prompt format drops. Generation always reads the API file.
    """
    return api_path.with_suffix(".ui.json")


def _hydrate_manifest_bindings(manifest: dict[str, Any], workflow: Any) -> dict[str, Any]:
    """Resolve manifest bridge IDs from the workflow instead of trusting stale IDs.

    A mode has one input bridge and one output bridge. Their LiteGraph/API IDs
    are implementation details that often change when a workflow is rebuilt or
    imported, while the field names are the actual public Multinode contract.
    Resolve those IDs on read so a workflow update does not require manually
    rewriting every ``node`` entry in its manifest. Ambiguous workflows remain
    untouched: explicit manifest values are safer than guessing.
    """
    hydrated = copy.deepcopy(manifest)
    if not isinstance(workflow, dict):
        return hydrated

    input_ids = [
        str(node_id)
        for node_id, node in workflow.items()
        if isinstance(node, dict) and node.get("class_type") in _INPUT_BRIDGE_TYPES
    ]
    output_ids = [
        str(node_id)
        for node_id, node in workflow.items()
        if isinstance(node, dict) and node.get("class_type") in _OUTPUT_BRIDGE_TYPES
    ]

    if len(input_ids) == 1:
        input_id = input_ids[0]

        def bind_input(binding: Any) -> None:
            if isinstance(binding, dict) and binding.get("field"):
                binding["node"] = input_id

        for key in _BRIDGE_MANIFEST_BINDING_KEYS:
            bind_input(hydrated.get(key))
        for binding in (hydrated.get("inputs") or {}).values():
            bind_input(binding)

    if len(output_ids) == 1:
        output = hydrated.get("output")
        if isinstance(output, dict):
            output["node"] = output_ids[0]

    return hydrated


def _user_workflow_path(user_root: Path, mode: str) -> Path:
    root = user_root.resolve()
    path = root / "RMS_Multinode" / "workflows" / (mode + ".json")
    if path.resolve() != path:
        raise ValueError("The user workflow path must not contain links")
    return path


def list_modes(user_root: Path | None = None) -> list[dict[str, Any]]:
    """List bundled modes, including those whose saved copy needs recovery."""
    _validate_bridge_schemas()
    modes = []
    if not WORKFLOW_DIR.is_dir():
        return modes
    for entry in WORKFLOW_DIR.iterdir():
        if not entry.is_dir():
            continue
        data = get_mode(entry.name, user_root)
        if data:
            modes.append({**data["manifest"], "_ready": data["workflow"] is not None, "_dir": entry.name})
    modes.sort(key=lambda m: (m.get("order", 999), str(m.get("label", m.get("mode", "")))))
    return modes


def get_mode(mode: str, user_root: Path | None = None) -> dict[str, Any] | None:
    """Read the bundled graphs and choose the active profile's copy when usable."""
    if not isinstance(mode, str) or not mode or mode.startswith(".") or os.path.basename(mode) != mode:
        return None
    mode_dir = WORKFLOW_DIR / mode
    manifest_path = mode_dir / "manifest.json"
    if not manifest_path.is_file():
        return None
    manifest = _read_json(manifest_path)
    if not manifest:
        return None
    path = _safe_workflow_path(mode_dir, manifest.get("workflow", "workflow.json"))
    workflow = _read_json(path) if path and path.is_file() else None
    ui_path = _ui_path_for(path) if path else None
    layout = _read_json(ui_path) if ui_path and ui_path.is_file() else None
    # Both the executable graph and its editor layout belong to a bundled revision.
    bundled = json.dumps([workflow, layout], sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    base_hash = hashlib.sha256(bundled.encode("utf-8")).hexdigest()
    status = "original"
    if user_root is not None:
        try:
            custom = _user_workflow_path(user_root, mode)
            if custom.is_file():
                saved = _read_json(custom)
                if saved is None:
                    raise ValueError("Unreadable workflow")
                graph, ui = saved.get("workflow"), saved.get("ui_workflow")
                _validate_api_workflow(graph)
                _migrate_legacy_bridge_api(graph, mode)
                _validate_bridge_contract(manifest, graph)
                if ui is not None:
                    _validate_ui_workflow(ui)
                    try:
                        _validate_bridge_contract(manifest, graph, ui)
                    except ValueError:
                        # API-only saves can retain a layout with the previous bridge IDs.
                        ui = None
                stored_hash = saved.get("base_sha256")
                if not isinstance(stored_hash, str) or not _REVISION.fullmatch(stored_hash):
                    stored_hash = None
                    status = "unknown_base"
                elif stored_hash != base_hash:
                    status = "outdated"
                else:
                    status = "custom"
                base_hash = stored_hash
                workflow, layout = graph, ui
        except (OSError, ValueError, TypeError, KeyError, IndexError):
            status = "unreadable"
    if status in {"original", "unreadable"}:
        _migrate_legacy_bridge_api(workflow, mode)
    manifest = _hydrate_manifest_bindings(manifest, workflow)
    manifest.setdefault("mode", mode)
    return {"manifest": manifest, "workflow": workflow, "ui_workflow": layout,
            "customized": status not in {"original", "unreadable"},
            "workflow_status": status, "base_sha256": base_hash}


def _mode_workflow_path(mode: str) -> tuple[dict[str, Any], Path] | None:
    """Resolve the manifest-owned workflow path for a mode.

    The caller never supplies a filesystem path. This is deliberately stricter
    than a generic file-save endpoint: only an existing workflow named by a
    bundled mode manifest can be returned or overwritten.
    """
    if not isinstance(mode, str) or not mode or mode.startswith(".") or os.path.basename(mode) != mode:
        return None
    mode_dir = WORKFLOW_DIR / mode
    try:
        mode_dir.resolve().relative_to(WORKFLOW_DIR.resolve())
    except ValueError:
        return None
    manifest = _read_json(mode_dir / "manifest.json")
    if not manifest:
        return None
    workflow_name = manifest.get("workflow", "workflow.json")
    if not isinstance(workflow_name, str):
        return None
    workflow_path = _safe_workflow_path(mode_dir, workflow_name)
    if not workflow_path or not workflow_path.is_file():
        return None
    return manifest, workflow_path


def _validate_api_workflow(workflow: Any) -> None:
    if not isinstance(workflow, dict) or not workflow:
        raise ValueError("workflow must be a non-empty API-format object")
    for node_id, node in workflow.items():
        if not isinstance(node_id, str) or not isinstance(node, dict):
            raise ValueError("workflow contains an invalid node entry")
        if not isinstance(node.get("class_type"), str) or not isinstance(node.get("inputs"), dict):
            raise ValueError(f"node {node_id!r} is not API format")


def _migrate_bridge_dimensions_api(workflow: dict, bridge_id: str, payload: dict, outputs: tuple) -> None:
    dimensions = [(node, value, outputs[value[1]]) for node in workflow.values()
                  for value in node.get("inputs", {}).values()
                  if isinstance(value, list) and len(value) == 2 and value[0] == bridge_id
                  and outputs[value[1]] in {"width", "height"}]
    if not dimensions:
        return
    size_id = f"{bridge_id}:image_size"
    while size_id in workflow:
        size_id += "_"
    image_slot = outputs.index("image" if "image" in outputs else "original_image")
    workflow[size_id] = {"class_type": "GetImageSize", "inputs": {"image": [bridge_id, image_slot]},
                         "_meta": {"title": "Get Image Size"}}
    for node, value, dimension in dimensions:
        value[:] = [size_id, 0 if dimension == "width" else 1]
        if node.get("class_type") == "EmptyFlux2LatentImage":
            payload["mode"] = "t2i"


def _migrate_bridge_mask_check_api(workflow, bridge_id, previous):
    consumers = [value for node in workflow.values() for value in node.get("inputs", {}).values()
                 if isinstance(value, list) and len(value) == 2 and value[0] == bridge_id
                 and previous[value[1]] in ("has_manual_mask", "manual_mask")]
    if not consumers:
        return
    node_id = f"{bridge_id}:mask_check"
    while node_id in workflow:
        node_id += "_"
    workflow[node_id] = {"class_type": "RMSMaskHasContent",
                         "inputs": {"mask": [bridge_id, previous.index("mask")]},
                         "_meta": {"title": "Mask Has Content"}}
    for value in consumers:
        value[:] = [node_id, 0]


def _remove_retired_clean_vram(workflow: dict) -> None:
    retired = {key: node for key, node in workflow.items()
               if node.get("class_type") == "RMSMultinodeCleanVRAM"}
    if not retired:
        return
    for key, node in workflow.items():
        if key in retired:
            continue
        for field, value in list(node.get("inputs", {}).items()):
            seen = set()
            while isinstance(value, list) and len(value) == 2 and value[0] in retired:
                source, slot = value
                if slot != 0 or source in seen:
                    raise ValueError("Invalid retired Clean VRAM connection")
                seen.add(source)
                value = retired[source]["inputs"]["anything"]
            node["inputs"][field] = value
    for key in retired:
        del workflow[key]


def _migrate_legacy_bridge_api(workflow: Any, mode: str = "") -> None:
    """Remap pre-cleanup numeric sockets before an older API graph is queued."""
    if not isinstance(workflow, dict):
        return
    _remove_retired_clean_vram(workflow)
    internal_types = {
        "RMSInpaintCrop": "RMSMultinodeInpaintCrop",
        "RMSInpaintCropV2": "RMSMultinodeComposeCrop",
        "RMSInpaintStitch": "RMSMultinodeInpaintStitch",
    }
    for node in workflow.values():
        if isinstance(node, dict) and node.get("class_type") in internal_types:
            node["class_type"] = internal_types[node["class_type"]]
    for bridge_id, bridge in list(workflow.items()):
        if not isinstance(bridge, dict) or bridge.get("class_type") != "RMSBridgeInput":
            continue
        payload = json.loads(bridge.get("inputs", {}).get("params_json", "{}"))
        if not isinstance(payload, dict):
            raise ValueError("Bridge Input params_json must contain an object")
        if mode and payload.get("mode") != mode:
            payload["mode"] = mode
            bridge.setdefault("inputs", {})["params_json"] = json.dumps(payload, ensure_ascii=False)
        if payload.get("_bridge_version") in (2, 3, 4, 5, 6, 7, 8) or ("face_detector" in payload and not payload.get("_bridge_version")):
            previous = {3: _BRIDGE_V3_OUTPUT_NAMES, 4: _BRIDGE_V4_OUTPUT_NAMES, 5: _BRIDGE_V5_OUTPUT_NAMES, 6: _BRIDGE_V6_OUTPUT_NAMES, 7: _BRIDGE_V7_OUTPUT_NAMES, 8: _BRIDGE_V8_OUTPUT_NAMES}.get(payload.get("_bridge_version"), _BRIDGE_V2_OUTPUT_NAMES)
            _migrate_bridge_dimensions_api(workflow, bridge_id, payload, previous)
            _migrate_bridge_mask_check_api(workflow, bridge_id, previous)
            control_image_used = False
            downscale_used = False
            for node in workflow.values():
                for field, value in list(node.get("inputs", {}).items()):
                    if isinstance(value, list) and len(value) == 2 and value[0] == bridge_id:
                        name = previous[value[1]]
                        if name in ("face_detector", "face_detail_detector"):
                            node["inputs"][field] = payload.get(name, "")
                            continue
                        control_image_used |= name == "control_image"
                        downscale_used |= name == "input_downscale"
                        value[1] = _BRIDGE_OUTPUT_NAMES.index(_BRIDGE_RENAMES.get(name, name))
            payload["_bridge_version"] = 9
            payload.pop("face_detector", None)
            payload.pop("face_detail_detector", None)
            payload["mode"] = mode or payload.get("mode") or ("controlnet" if control_image_used else "upscale" if downscale_used else "")
            downscale = payload.pop("input_downscale", "512")
            if "input_downscale" in previous and (payload["mode"] == "upscale" or downscale_used):
                payload["resize_to"] = int(downscale)
            bridge["inputs"]["params_json"] = json.dumps(payload, ensure_ascii=False)
            continue
        if "external_model_1" not in payload:
            continue
        _migrate_bridge_dimensions_api(workflow, bridge_id, payload, _LEGACY_BRIDGE_OUTPUTS)
        _migrate_bridge_mask_check_api(workflow, bridge_id, _LEGACY_BRIDGE_OUTPUTS)
        links = [(node, field, value) for node in workflow.values()
                 for field, value in node.get("inputs", {}).items()
                 if isinstance(value, list) and len(value) == 2 and value[0] == bridge_id]
        control = any(_LEGACY_BRIDGE_OUTPUTS[v[1]] in {"external_model_5", "external_model_6"}
                      for _, _, v in links)
        control_image_used = any(_LEGACY_BRIDGE_OUTPUTS[v[1]] == "control_image" for _, _, v in links)
        downscale_used = any(_LEGACY_BRIDGE_OUTPUTS[v[1]] == "downscale" for _, _, v in links)
        face = any(n.get("class_type") == "RMSHumanPartsClear" for n in workflow.values())
        constants = {"mask_invert": False, "mask_expand": payload.get("mask_expand", 0),
                     "detector_expand": payload.get("detector_expand", 0),
                     "batch_size": 1, "shift": payload.get("shift", 3),
                     "external_model_1": payload.get("external_model_1", ""),
                     "external_model_2": payload.get("external_model_2", "")}
        for node, field, link in links:
            old = _LEGACY_BRIDGE_OUTPUTS[link[1]]
            if old in constants:
                if field == "mask_expand_pixels" and node["class_type"] in {"RMSMultinodeInpaintCrop", "RMSMultinodeComposeCrop"}:
                    node["inputs"].pop(field)
                    node["inputs"]["mask_expand"] = constants[old]
                else:
                    node["inputs"][field] = constants[old]
            elif control and old.startswith("lora_"):
                node["inputs"][field] = payload.get(old, 1 if old.endswith("_strength") else "")
                if field == "lora_name" and node["class_type"] == "RMSOptionalLoraLoaderModelOnly":
                    node["class_type"] = "LoraLoaderModelOnly"
            else:
                name = {"external_model_5": "lora_1", "external_model_6": "lora_2"}.get(old) if control else None
                name = name or _BRIDGE_RENAMES.get(old, old)
                if name not in _BRIDGE_OUTPUT_NAMES:
                    raise ValueError(f"Cannot migrate connected Bridge output {old!r}")
                node["inputs"][field] = [bridge_id, _BRIDGE_OUTPUT_NAMES.index(name)]
        migrated = dict(zip(_BRIDGE_PARAMS_FIELDS, _BRIDGE_PARAMS_DEFAULTS))
        for key, value in payload.items():
            if key in {"downscale", "input_downscale"}:
                continue
            if key in {"kontex", "detector_blur"} and not face:
                continue
            name = _BRIDGE_RENAMES.get(key, key)
            if name in migrated:
                migrated[name] = value
        if control:
            migrated.update(lora_1=payload.get("external_model_5", ""),
                            lora_2=payload.get("external_model_6", ""), lora_3="",
                            lora_1_strength=1, lora_2_strength=1)
        migrated["_bridge_version"] = 9
        migrated["mode"] = mode or payload.get("mode") or ("controlnet" if control or control_image_used else "upscale" if downscale_used else "")
        if migrated["mode"] == "upscale" or downscale_used:
            migrated["resize_to"] = int(payload.get("downscale", "512"))
        bridge["inputs"] = {"params_json": json.dumps(migrated, ensure_ascii=False)}
        if control:
            for node_id, node in list(workflow.items()):
                if node.get("class_type") != "LoraLoaderModelOnly" or node["inputs"].get("lora_name") != "":
                    continue
                source = node["inputs"]["model"]
                for consumer in workflow.values():
                    for field, value in consumer["inputs"].items():
                        if value == [node_id, 0]:
                            consumer["inputs"][field] = source
                del workflow[node_id]


def _validate_ui_workflow(ui_workflow: Any) -> None:
    if not isinstance(ui_workflow, dict) or not ui_workflow:
        raise ValueError("ui_workflow must be a non-empty LiteGraph object")
    nodes = ui_workflow.get("nodes")
    if not isinstance(nodes, list) or not nodes:
        raise ValueError("ui_workflow.nodes must be a non-empty list")


def _manifest_bridge_fields(manifest: dict[str, Any]) -> list[tuple[str, str]]:
    """Return the public Bridge Input fields declared by a mode manifest.

    Manifest entries are intentionally semantic: their optional ``node`` value
    is a runtime cache filled by :func:`_hydrate_manifest_bindings`, whereas
    ``field`` is the stable public contract.  The save validator therefore
    checks fields only and never binds internal workflow node IDs to a mode.
    """
    bindings: list[tuple[str, str]] = []
    for key in _BRIDGE_MANIFEST_BINDING_KEYS:
        binding = manifest.get(key)
        field = binding.get("field") if isinstance(binding, dict) else None
        if isinstance(field, str) and field:
            bindings.append((key, field))
    for key, binding in (manifest.get("inputs") or {}).items():
        field = binding.get("field") if isinstance(binding, dict) else None
        if isinstance(key, str) and isinstance(field, str) and field:
            bindings.append((f"inputs.{key}", field))
    return bindings


def _validate_bridge_contract(
    manifest: dict[str, Any],
    workflow: dict[str, Any],
    ui_workflow: Any = None,
) -> dict[str, str]:
    """Validate the only workflow structure owned by Multinode.

    Everything between a single Bridge Input and Bridge Output is deliberately
    user-owned: node titles, IDs, placement, and topology may change freely.
    A save is rejected only when the public boundary disappears, is ambiguous,
    or no longer exposes the fields named by the mode manifest.
    """
    input_bridges = [
        (str(node_id), node)
        for node_id, node in workflow.items()
        if node.get("class_type") in _INPUT_BRIDGE_TYPES
    ]
    output_bridges = [
        (str(node_id), node)
        for node_id, node in workflow.items()
        if node.get("class_type") in _OUTPUT_BRIDGE_TYPES
    ]
    if len(input_bridges) != 1:
        raise ValueError("workflow must contain exactly one Bridge Input")
    if len(output_bridges) != 1:
        raise ValueError("workflow must contain exactly one Bridge Output")

    input_id, input_bridge = input_bridges[0]
    output_id, output_bridge = output_bridges[0]
    supported_fields = _BRIDGE_PARAMS_BY_CLASS[input_bridge["class_type"]]
    missing = [
        f"{binding} ({field})"
        for binding, field in _manifest_bridge_fields(manifest)
        if field not in supported_fields
    ]
    if missing:
        raise ValueError(
            "Bridge Input does not expose manifest field(s): " + ", ".join(missing)
        )

    images = output_bridge.get("inputs", {}).get("images")
    if not (
        isinstance(images, list)
        and len(images) >= 2
        and str(images[0]) in workflow
    ):
        raise ValueError("Bridge Output.images must link to an API workflow node")

    if isinstance(ui_workflow, dict):
        ui_bridges = {
            str(node.get("id")): node
            for node in ui_workflow.get("nodes", [])
            if isinstance(node, dict) and node.get("type") in _INPUT_BRIDGE_TYPES | _OUTPUT_BRIDGE_TYPES
        }
        for node_id, api_node in ((input_id, input_bridge), (output_id, output_bridge)):
            ui_node = ui_bridges.get(node_id)
            if not ui_node or ui_node.get("type") != api_node["class_type"]:
                raise ValueError(
                    f"ui_workflow must contain matching {api_node['class_type']} node {node_id!r}"
                )

    return {"input": input_id, "output": output_id}


def _normalize_bridge_payload(
    workflow: Any,
    ui_workflow: Any,
    previous_workflow: Any = None,
) -> None:
    """Keep hidden Bridge transport values stable while saving graph edits.

    Bridge widgets are intentionally not editable in the bundled workflow
    editor. ComfyUI may omit converted widgets while serializing, which makes a
    positional repair inherently ambiguous (Room 3D exposed a three-slot shift
    that still looked type-valid). Preserve the previous API values by *field
    name* and rebuild both API/UI payloads from the declared schema. Only nodes,
    links and other genuinely editable workflow data come from the new save.
    """
    if not isinstance(workflow, dict) or not isinstance(ui_workflow, dict):
        return
    ui_nodes = ui_workflow.get("nodes")
    if not isinstance(ui_nodes, list):
        return
    ui_by_id = {
        str(node.get("id")): node
        for node in ui_nodes
        if isinstance(node, dict) and node.get("type") in _BRIDGE_SCHEMAS
    }
    previous_nodes = previous_workflow if isinstance(previous_workflow, dict) else {}
    for node_id, api_node in workflow.items():
        if not isinstance(api_node, dict):
            continue
        class_type = api_node.get("class_type")
        schema = _BRIDGE_SCHEMAS.get(class_type)
        if schema is None:
            continue
        fields, defaults = schema
        ui_node = ui_by_id.get(str(node_id))
        inputs = api_node.get("inputs")
        if not isinstance(inputs, dict):
            raise ValueError(f"Bridge Input {node_id!r} has no API inputs")
        previous_node = previous_nodes.get(str(node_id))
        previous_inputs = previous_node.get("inputs") if isinstance(previous_node, dict) else None
        previous_inputs = previous_inputs if isinstance(previous_inputs, dict) else {}
        canonical = {
            field: previous_inputs[field]
            if field in previous_inputs
            else inputs.get(field, fallback)
            for field, fallback in zip(fields, defaults)
        }
        inputs.update(canonical)
        if isinstance(ui_node, dict):
            ui_node["widgets_values"] = [canonical[field] for field in fields]


def _stage_atomic(path: Path, payload: Any) -> str:
    """Write payload as a temp file in the destination folder; return temp path.

    The caller is responsible for the final ``os.replace`` and for cleaning up
    the temp file if it decides to abort the transaction.
    """
    with tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", dir=path.parent,
        prefix=f".{path.name}.", suffix=".tmp", delete=False,
    ) as handle:
        try:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        except BaseException:
            handle.close()
            Path(handle.name).unlink(missing_ok=True)
            raise
        return handle.name


_CURRENT_BASE = object()


def save_mode_workflow(mode: str, workflow: Any, ui_workflow: Any = None, *, user_root: Path,
                       base_sha256=_CURRENT_BASE) -> dict[str, Any]:
    """Store both graphs together in the active ComfyUI profile."""
    resolved = _mode_workflow_path(mode)
    if resolved is None:
        raise FileNotFoundError(f"unknown or unready mode: {mode}")
    manifest, workflow_path = resolved

    _validate_api_workflow(workflow)
    _migrate_legacy_bridge_api(workflow, mode)
    save_ui = ui_workflow is not None
    if save_ui:
        _validate_ui_workflow(ui_workflow)
    bridge_contract = _validate_bridge_contract(manifest, workflow, ui_workflow)

    path = _user_workflow_path(user_root, mode)
    previous = get_mode(mode, user_root)
    if previous["workflow_status"] == "unreadable":
        raise ValueError("Restore the original workflow before saving over an unreadable copy.")
    if base_sha256 is _CURRENT_BASE:
        base_sha256 = previous["base_sha256"]
    if base_sha256 is not None and (not isinstance(base_sha256, str) or not _REVISION.fullmatch(base_sha256)):
        raise ValueError("Invalid bundled workflow revision")
    _normalize_bridge_payload(workflow, ui_workflow, previous["workflow"])
    ui_path = _ui_path_for(workflow_path)
    payload = {"workflow": workflow, "ui_workflow": ui_workflow if save_ui else previous["ui_workflow"],
               "base_sha256": base_sha256}
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = _stage_atomic(path, payload)
    try:
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)

    return {
        "mode": mode,
        "label": manifest.get("label", mode),
        "workflow": workflow_path.name,
        "ui_workflow": ui_path.name if save_ui else None,
        "bridge_contract": bridge_contract,
    }


def reset_mode_workflow(mode: str, *, user_root: Path) -> None:
    if _mode_workflow_path(mode) is None:
        raise FileNotFoundError(f"unknown or unready mode: {mode}")
    _user_workflow_path(user_root, mode).unlink(missing_ok=True)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Import an edited mode from a backed-up Multinode installation.")
    parser.add_argument("--import-legacy-mode", required=True, dest="mode")
    parser.add_argument("--from-node", required=True, type=Path)
    parser.add_argument("--profile", required=True, type=Path, help="Target ComfyUI user profile, e.g. ComfyUI/user/default")
    args = parser.parse_args()
    if _mode_workflow_path(args.mode) is None:
        parser.error("Unknown mode")
    if _user_workflow_path(args.profile, args.mode).exists():
        parser.error("This profile already has a saved workflow for that mode. Back it up before importing.")
    old_folder = args.from_node / "workflows" / args.mode
    old_manifest = _read_json(old_folder / "manifest.json") or {}
    old_api = _safe_workflow_path(old_folder, old_manifest.get("workflow", "workflow.json"))
    if not old_api or not old_api.is_file():
        parser.error("Could not find this mode's workflow in the backup")
    old_ui = _ui_path_for(old_api)
    layout = _read_json(old_ui) if old_ui.is_file() else None
    if old_ui.is_file() and layout is None:
        parser.error("Could not read the editor layout from the backup")
    save_mode_workflow(args.mode, _read_json(old_api), layout, user_root=args.profile, base_sha256=None)
    print("Imported:", _user_workflow_path(args.profile, args.mode))
