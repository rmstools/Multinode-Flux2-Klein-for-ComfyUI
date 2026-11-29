from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps
from PIL.PngImagePlugin import PngInfo

import comfy.utils
import folder_paths
from comfy.cli_args import args
from nodes import LoraLoaderModelOnly

from .internal_nodes.compositor import image_to_srgb, render_processed_compositor
from .internal_nodes.controlnet_editor import control_depth_mode, render_control_image
from .internal_nodes._scene import resolve_input_asset as _resolve_input_asset
from .internal_nodes._scene import scene_meta as _scene_meta


DEFAULT_CONTROL_POSE_JSON = json.dumps({"canvas_width": 512, "canvas_height": 512, "people": []})
DEFAULT_CONTROL_LAYERS_JSON = json.dumps({
    "image": {"v": False, "a": 0.30},
    "skeleton": {"v": True, "a": 1.0},
    "depth": {"v": False, "a": 1.0, "blur": 0},
})


def _stable_digest(value) -> str:
    """Process-independent digest for IS_CHANGED payloads.

    ComfyUI compares the IS_CHANGED result across runs *and across restarts*,
    so every value folded into it must depend only on the content.
    """
    return hashlib.sha1(str(value).encode("utf-8", "ignore")).hexdigest()


def _safe_input_path(filename):
    if not isinstance(filename, str) or not filename:
        return None
    try:
        name, directory = folder_paths.annotated_filepath(filename)
        root = Path(directory or folder_paths.get_input_directory()).resolve()
        path = (root / name).resolve()
        return str(path) if path.is_relative_to(root) and path.is_file() else None
    except (OSError, RuntimeError, ValueError):
        return None


def _load_bridge_image(filename):
    path = _safe_input_path(filename)
    if not path:
        return None
    try:
        with Image.open(path) as opened:
            image = image_to_srgb(ImageOps.exif_transpose(opened))
            arr = np.asarray(image, dtype=np.float32) / 255.0
        return torch.from_numpy(arr)[None,]
    except Exception as exc:
        print(f"[RMS Bridge Input] image load failed ({filename}): {exc}")
        return None


def _load_bridge_mask(filename):
    path = _safe_input_path(filename)
    if not path:
        return None
    try:
        image = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
        arr = np.asarray(image, dtype=np.float32) / 255.0
        return torch.from_numpy(arr[..., 0])[None,]
    except Exception as exc:
        print(f"[RMS Bridge Input] mask load failed ({filename}): {exc}")
        return None


def _compositor_outputs(project_json):
    if not project_json or project_json == "{}":
        return None
    try:
        return render_processed_compositor(project_json)
    except (FileNotFoundError, ValueError):
        # Missing files or invalid project data need an actionable ComfyUI error.
        # Falling back to an empty image makes a failed restore look successful.
        raise
    except Exception as exc:
        print(f"[RMS Bridge Input] compositor render failed: {exc}")
        return None


def _asset_stamp(filename):
    path = _safe_input_path(filename)
    if not path:
        return None
    try:
        stat = os.stat(path)
        return (stat.st_mtime_ns, stat.st_size)
    except OSError:
        return None


def _resize_image_to_long_edge(image: Image.Image, target_long_edge: int) -> Image.Image:
    target = max(0, int(target_long_edge or 0))
    width, height = image.size
    longest = max(width, height)
    if not target or longest == target:
        return image
    scale = target / max(1, longest)
    output_size = (
        max(1, int(round(width * scale))),
        max(1, int(round(height * scale))),
    )
    return image.resize(output_size, Image.Resampling.LANCZOS)


def _resize_tensor_to_long_edge(image: torch.Tensor, target_long_edge: int) -> torch.Tensor:
    """Resize a Comfy IMAGE tensor with the same Lanczos rule as the RMS preset node."""
    target = max(0, int(target_long_edge or 0))
    if image.ndim != 4:
        return image
    height, width = (int(value) for value in image.shape[1:3])
    longest = max(width, height)
    if not target or longest == target or longest < 1:
        return image
    if height >= width:
        target_height = target
        target_width = max(1, round(width * target / height))
    else:
        target_width = target
        target_height = max(1, round(height * target / width))
    samples = image.movedim(-1, 1)
    resized = comfy.utils.common_upscale(samples, target_width, target_height, "lanczos", "disabled")
    return resized.movedim(1, -1)


def _load_scene_image(scene_widget, target_long_edge=0):
    empty = torch.zeros((1, 512, 512, 3), dtype=torch.float32)
    meta = _scene_meta(scene_widget)
    # Confines the stored path to ComfyUI/input and also resolves renders
    # written before Room 3D moved into its own subdirectory.
    full = _resolve_input_asset(folder_paths.get_input_directory(), meta.get("render_path", ""))
    if not full:
        return empty

    try:
        image = ImageOps.exif_transpose(Image.open(full)).convert("RGB")
        image = _resize_image_to_long_edge(image, target_long_edge)
        arr = np.array(image, dtype=np.float32) / 255.0
        return torch.from_numpy(arr)[None,]
    except Exception as exc:
        print(f"[Room3D Bridge Input] image load failed: {exc}")
        return empty


def _save_bridge_images(compress_level, images, save_metadata, filename_prefix, extra_pnginfo, upscale_options=None):
    """Shared save routine for the Room 3D and universal Bridge Output nodes.

    Images are always persistent outputs — a Multinode run is never a throwaway
    temp file, and pruning the misses is the user's job after the session.

    ``save_metadata`` only controls whether the frontend-provided Multinode
    snapshot is embedded, and that snapshot is deliberately the only thing that
    goes in: it records what the user chose (prompt, seed, mode settings), not
    the executable subgraph. ComfyUI's own ``PROMPT`` is therefore not written,
    so a Multinode PNG cannot be dragged back in as a runnable graph.
    """
    output_dir = folder_paths.get_output_directory()

    full_output_folder, filename, counter, subfolder, _ = folder_paths.get_save_image_path(
        filename_prefix,
        output_dir,
        images[0].shape[1],
        images[0].shape[0],
    )
    results = []
    for batch_number, image in enumerate(images):
        pixels = 255.0 * image.cpu().numpy()
        img = Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8))
        metadata = None
        if save_metadata and not args.disable_metadata:
            metadata = PngInfo()
            if extra_pnginfo is not None:
                for key in extra_pnginfo:
                    metadata.add_text(key, json.dumps(extra_pnginfo[key]))

        filename_with_batch_num = filename.replace("%batch_num%", str(batch_number))
        file = f"{filename_with_batch_num}_{counter:05}_.png"
        if upscale_options:
            from .internal_nodes.upscale_output import save_unique_image, copy_to_source
            stem = upscale_options.get("name") or os.path.splitext(file)[0]
            # Revalidate even internal metadata: names must never become paths.
            if os.path.basename(stem) != stem or "/" in stem or "\\" in stem:
                raise ValueError("Invalid upscale filename")
            saved = save_unique_image(img, full_output_folder, stem, pnginfo=metadata, compress_level=compress_level)
            file = saved.name
            copy_to_source(saved, upscale_options)
        else:
            img.save(os.path.join(full_output_folder, file), pnginfo=metadata, compress_level=compress_level)
        results.append({"filename": file, "subfolder": subfolder, "type": "output"})
        counter += 1
    return {"ui": {"images": results}}


class RMSBridgeInput:
    """Universal source/input boundary for every standard Multinode workflow.

    It has no connectable input sockets. The frontend patches a single JSON
    payload widget (``params_json``) before queueing: final prompt text,
    generation settings, uploaded asset filenames, or a serialized compositor
    project. The bridge resolves those values into tensors and exposes the
    complete stack through outputs only.

    Design note: every parameter lives inside one ``params_json`` string rather
    than as ~50 individual widgets. ComfyUI serializes widgets as a *positional*
    ``widgets_values`` array, so a wide widget list is fragile — a single dropped
    hidden value shifts every later field. Collapsing to one JSON widget turns
    that positional contract into an order-independent *named* one: unknown keys
    default via ``PARAMS.get(name, default)`` and new keys never shift anything.
    Saved UI workflows are migrated by output name when the boundary changes.
    """

    # Canonical params vocabulary: name -> default. Single source of truth for
    # execute()/IS_CHANGED defaults. The registry keeps a parallel literal list
    # (``_BRIDGE_PARAMS_FIELDS``) for AST-only contract tests; keep them in sync.
    PARAMS: dict = {
        "_bridge_version": 9,
        "mode": "",
        "text": "",
        "steps": 3,
        "seed": 0,
        "save_metadata": True,
        "mask_blend": 64,
        "context_area": 1.5,
        "image_file": "",
        "mask_file": "",
        "reference_file": "",
        "compositor_json": "{}",
        "scene_json": "{}",
        "diffusion_model": "",
        "clip": "",
        "vae": "",
        "lora_1": "",
        "lora_1_strength": 1.0,
        "lora_2": "",
        "lora_2_strength": 1.0,
        "lora_3": "",
        "lora_3_strength": 1.0,
        "control_pose_json": DEFAULT_CONTROL_POSE_JSON,
        "control_layers_json": DEFAULT_CONTROL_LAYERS_JSON,
        "control_depth_cache": "",
        "control_skeleton_only": False,
        "resize_to": 1024,
        "width": 1024,
        "height": 1024,
        "final_resolution": 4096,
        "op_snap": 0,
    }

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "params_json": ("STRING", {"default": "{}", "multiline": True}),
            },
        }

    @staticmethod
    def _parse_params(params_json) -> dict:
        """Parse the JSON payload into a dict, tolerating any malformed input."""
        if isinstance(params_json, dict):
            return params_json
        try:
            if isinstance(params_json, str) and params_json.strip():
                parsed = json.loads(params_json)
                if isinstance(parsed, dict):
                    return parsed
        except Exception:
            pass
        return {}

    RETURN_TYPES = (
        '*',
        '*',
        '*',
        '*',
        'FLOAT',
        '*',
        'FLOAT',
        '*',
        'FLOAT',
        'IMAGE',
        'MASK',
        'INT',
        'IMAGE',
        'BOOLEAN',
        'BOOLEAN',
        'BOOLEAN',
        'STRING',
        'INT',
        'INT',
        'BOOLEAN',
        'FLOAT',
        'INT',
        'INT',
    )
    RETURN_NAMES = (
        'diffusion_model',
        'clip',
        'vae',
        'lora_1',
        'lora_1_strength',
        'lora_2',
        'lora_2_strength',
        'lora_3',
        'lora_3_strength',
        'image',
        'mask',
        'mask_blend',
        'reference_image',
        'has_reference',
        'compositor_has_brush',
        'use_depth_control',
        'text',
        'seed',
        'steps',
        'save_metadata',
        'context_area',
        'resize_to',
        'final_resolution',
    )
    FUNCTION = "execute"
    CATEGORY = "RMS/Multinode/Bridge"
    DESCRIPTION = "Universal bridge input port for Multinode workflows."

    @classmethod
    def IS_CHANGED(cls, params_json="{}", **kwargs):
        p = cls._parse_params(params_json)
        get = lambda name: p.get(name, cls.PARAMS[name])
        return json.dumps({
            "mode": get("mode"),
            "canvas_size": [int(get("width")), int(get("height"))] if get("mode") == "t2i" else None,
            "image": _asset_stamp(get("image_file")),
            "mask": _asset_stamp(get("mask_file")),
            "reference": _asset_stamp(get("reference_file")),
            "compositor": get("compositor_json") or "{}",
            "scene": get("scene_json") or "{}",
            "resize_to": int(get("resize_to")),
            "op_snap": int(get("op_snap")),
            "control_pose": get("control_pose_json") or DEFAULT_CONTROL_POSE_JSON,
            "control_layers": get("control_layers_json") or DEFAULT_CONTROL_LAYERS_JSON,
            # Not ``hash()``: Python randomises string hashing per process, so
            # the same depth cache produced a different value after every
            # ComfyUI restart and invalidated the node for no reason. The cache
            # is a large encoded payload, so it is digested rather than inlined.
            "control_depth": _stable_digest(get("control_depth_cache") or ""),
            "control_skeleton_only": bool(get("control_skeleton_only")),
        }, sort_keys=True)

    def execute(self, params_json="{}", **kwargs):
        # Every parameter is delivered through one JSON payload. Reading by name
        # with a per-field default makes the contract order-independent and
        # forward/backward compatible: a workflow saved before a field existed
        # simply omits its key and falls back to PARAMS.
        p = self._parse_params(params_json)
        defaults = self.PARAMS
        get = lambda name: p.get(name, defaults[name])

        text = get("text")
        steps = get("steps")
        seed = get("seed")
        save_metadata = get("save_metadata")
        mask_blend = get("mask_blend")
        context_area = get("context_area")
        image_file = get("image_file")
        mask_file = get("mask_file")
        reference_file = get("reference_file")
        compositor_json = get("compositor_json")
        scene_json = get("scene_json")
        diffusion_model = get("diffusion_model")
        clip = get("clip")
        vae = get("vae")
        lora_1 = get("lora_1")
        lora_1_strength = get("lora_1_strength")
        lora_2 = get("lora_2")
        lora_2_strength = get("lora_2_strength")
        lora_3 = get("lora_3")
        lora_3_strength = get("lora_3_strength")
        control_pose_json = get("control_pose_json")
        control_layers_json = get("control_layers_json")
        control_depth_cache = get("control_depth_cache")
        control_skeleton_only = get("control_skeleton_only")
        resize_to = get("resize_to")
        width = get("width")
        height = get("height")
        final_resolution = get("final_resolution")

        source_image = None
        compositor_has_brush = False
        compositor = None if get("mode") == "t2i" else _compositor_outputs(compositor_json)
        if get("mode") == "t2i":
            width, height = int(width), int(height)
            if width < 16 or height < 16:
                raise ValueError("T2I width and height must be at least 16 pixels")
            # GetImageSize only needs shape; expand a black pixel without allocating a full canvas.
            image = torch.zeros((1, 1, 1, 3), dtype=torch.float32).expand(1, height, width, 3)
            mask = None
        elif compositor is not None:
            image, mask, source_image, compositor_has_brush = compositor
        elif scene_json and scene_json != "{}" and _scene_meta(scene_json).get("render_path"):
            image = _load_scene_image(scene_json, resize_to)
            mask = None
        else:
            image = _load_bridge_image(image_file)
            mask = _load_bridge_mask(mask_file)
            source_image = _load_bridge_image(reference_file)

        if image is None:
            image = torch.zeros((1, 512, 512, 3), dtype=torch.float32)

        has_reference = source_image is not None
        if source_image is None:
            source_image = image
        if get("mode") == "controlnet":
            image = render_control_image(
                image,
                control_pose_json,
                control_layers_json,
                control_depth_cache,
                control_skeleton_only,
            )
            image = _resize_tensor_to_long_edge(image, resize_to)
        snap = max(0, int(get("op_snap") or 0))
        if snap > 1:
            height, width = image.shape[1:3]
            target_h = min(height, max(snap, height // snap * snap))
            target_w = min(width, max(snap, width // snap * snap))
            if (target_h, target_w) != (height, width):
                top, left = (height - target_h) // 2, (width - target_w) // 2
                image = image[:, top:top + target_h, left:left + target_w, :].clone()
                if mask is not None:
                    mask = mask[:, top:top + target_h, left:left + target_w].clone()
        mask_out = mask if mask is not None else (
            image[..., 0] if get("mode") == "t2i"
            else torch.zeros((image.shape[0], image.shape[1], image.shape[2]), dtype=torch.float32)
        )
        if not has_reference and get("mode") != "controlnet":
            source_image = image
        is_control_depth = control_depth_mode(control_layers_json)

        return (
            str(diffusion_model or ""),
            str(clip or ""),
            str(vae or ""),
            str(lora_1 or ""),
            float(lora_1_strength),
            str(lora_2 or ""),
            float(lora_2_strength),
            str(lora_3 or ""),
            float(lora_3_strength),
            image,
            mask_out,
            max(0, min(64, int(mask_blend))),
            source_image,
            bool(has_reference),
            bool(compositor_has_brush),
            bool(is_control_depth),
            str(text or ""),
            int(seed),
            max(1, min(8, int(steps))),
            bool(save_metadata),
            float(context_area),
            int(resize_to),
            int(final_resolution),
        )


class RMSMaskHasContent:
    """Keep retired Bridge mask checks working in saved custom workflows."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"mask": ("MASK",)}}

    RETURN_TYPES = ("BOOLEAN",)
    RETURN_NAMES = ("has_content",)
    FUNCTION = "execute"
    CATEGORY = "RMS/Multinode/Utilities"

    def execute(self, mask):
        return (bool(torch.any(mask > 0).item()),)


class RMSMultinodeResizeImage:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "image": ("IMAGE",),
            "resize_to": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1}),
        }}

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    FUNCTION = "execute"
    CATEGORY = "RMS/Multinode/Utilities"
    DESCRIPTION = "Resize by the longer edge, preserving aspect ratio. 0 keeps the original size."

    def execute(self, image, resize_to=0):
        return (_resize_tensor_to_long_edge(image, resize_to),)


class RMSOptionalLoraLoaderModelOnly:
    """Editable workflow-side LoRA stage that bypasses empty bridge slots."""

    def __init__(self):
        self.loader = LoraLoaderModelOnly()

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL",),
                "lora_name": ("*", {"forceInput": True}),
                "strength_model": ("FLOAT", {"default": 1.0, "min": -100.0, "max": 100.0, "step": 0.01}),
            },
        }

    RETURN_TYPES = ("MODEL",)
    FUNCTION = "apply"
    CATEGORY = "RMS/Multinode/Bridge"
    DESCRIPTION = "Optional model-only LoRA stage controlled by Multinode Bridge Input."

    def apply(self, model, lora_name="", strength_model=1.0):
        name = str(lora_name or "").strip()
        strength = float(strength_model)
        if not name or strength == 0.0:
            return (model,)
        return self.loader.load_lora_model_only(model, name, strength)


class RMSBridgeOutput:
    """Universal Bridge Output. Always saves images and optionally embeds Multinode state."""

    def __init__(self):
        self.compress_level = 4

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE", {}),
                "filename_prefix": ("STRING", {"default": "Multinode/result/result"}),
            },
            "optional": {
                "save_metadata": ("BOOLEAN", {"forceInput": True}),
                "save_options": ("STRING", {"default": ""}),
            },
            # No "prompt": "PROMPT". The saved PNG carries the Multinode
            # snapshot only, never the executable subgraph.
            "hidden": {
                "extra_pnginfo": "EXTRA_PNGINFO",
            },
        }

    RETURN_TYPES = ()
    FUNCTION = "save_images"
    OUTPUT_NODE = True
    CATEGORY = "RMS/Multinode/Bridge"
    DESCRIPTION = "Universal bridge output port for Multinode workflows."

    def save_images(self, images, save_metadata=True, filename_prefix="Multinode/result/result", extra_pnginfo=None, save_options=""):
        options = json.loads(save_options) if save_options else None
        if options is not None and not isinstance(options, dict):
            raise ValueError("Invalid upscale save options")
        return _save_bridge_images(self.compress_level, images, save_metadata, filename_prefix, extra_pnginfo, options)


NODE_CLASS_MAPPINGS = {
    "RMSMaskHasContent": RMSMaskHasContent,
    "RMSMultinodeResizeImage": RMSMultinodeResizeImage,
    "RMSBridgeInput": RMSBridgeInput,
    "RMSBridgeOutput": RMSBridgeOutput,
    "RMSOptionalLoraLoaderModelOnly": RMSOptionalLoraLoaderModelOnly,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "RMSMaskHasContent": "Mask Has Content",
    "RMSMultinodeResizeImage": "Resize Image by Longer (Multinode)",
    "RMSBridgeInput": "RMS Bridge Input",
    "RMSBridgeOutput": "RMS Bridge Output",
    "RMSOptionalLoraLoaderModelOnly": "Optional LoRA (Multinode)",
}
