from __future__ import annotations

import asyncio
import base64
import gc
import hashlib
import json
import os
import threading
import time
import uuid
from io import BytesIO
from typing import Any, Optional

import numpy as np
import torch
from aiohttp import web
from PIL import Image, ImageOps

import folder_paths
from server import PromptServer

from .controlnet_editor import _input_subdir, _SUBFOLDER


# Lazy-loaded detector instances (one per cfg key)
_LOCK = threading.Lock()
_DW_DETECTOR = None
_DW_DETECTOR_KEY: Optional[str] = None
_DEPTH_DETECTOR = None
_DEPTH_DETECTOR_KEY: Optional[str] = None

# In-memory result caches keyed by sha1(image_bytes) + cfg
_POSE_CACHE: dict[str, dict] = {}
_DEPTH_CACHE: dict[str, str] = {}  # value = base64 PNG string
_RMBG_CACHE: dict[str, tuple[str, str]] = {}  # image/model/resolution -> raw foreground/mask
_RMBG_BLEND_CACHE: dict[str, tuple[str, str]] = {}  # raw key/opacity -> blended foreground/mask

# These caches are process-global and never expire on their own. The depth
# cache in particular holds base64 PNG strings in RAM, so an unbounded dict
# would leak steadily across a long session. Cap each with simple FIFO
# eviction — the detectors re-run cheaply on a cache miss.
_CACHE_LIMIT = 64
_DEPTH_CACHE_LIMIT = 32


def _cache_put(cache: dict, key: str, value: Any, limit: int = _CACHE_LIMIT) -> None:
    """Insert into an in-memory cache, evicting oldest entries past ``limit``."""
    cache[key] = value  # refreshes value; dict keeps original insertion order
    while len(cache) > limit:
        cache.pop(next(iter(cache)), None)


def _sha1_bytes(buf: bytes) -> str:
    return hashlib.sha1(buf).hexdigest()


def _save_upload(buf: bytes, ext: str) -> str:
    """Persist uploaded image into input/rms_pose_editor/<sha1>.<ext>. Returns just the filename."""
    digest = _sha1_bytes(buf)
    name = f"{digest}{ext}"
    path = os.path.join(_input_subdir(), name)
    if not os.path.isfile(path):
        with open(path, "wb") as fh:
            fh.write(buf)
    return name


def _load_pil_from_upload(buf: bytes) -> Image.Image:
    img = Image.open(BytesIO(buf))
    return ImageOps.exif_transpose(img).convert("RGB")


def _pil_to_tensor(pil: Image.Image) -> torch.Tensor:
    arr = np.array(pil).astype(np.float32) / 255.0
    return torch.from_numpy(arr).unsqueeze(0)


def _get_dwpose_detector(bbox_detector: str, pose_estimator: str):
    global _DW_DETECTOR, _DW_DETECTOR_KEY
    key = f"{bbox_detector}|{pose_estimator}"
    with _LOCK:
        if _DW_DETECTOR is not None and _DW_DETECTOR_KEY == key:
            return _DW_DETECTOR
        import comfy.model_management as mm
        from ..dependencies import _default_category_root
        from .pose_inference import PoseDetector, model_file
        old_detector = _DW_DETECTOR
        _DW_DETECTOR = None
        _DW_DETECTOR_KEY = None
        if old_detector is not None:
            del old_detector
            gc.collect()
            mm.soft_empty_cache()
        root = _default_category_root("pose")
        bbox_path = None if bbox_detector == "None" else model_file(root, bbox_detector, "bbox")
        pose_path = model_file(root, pose_estimator, "pose")
        _DW_DETECTOR = PoseDetector(bbox_path, pose_path, mm.get_torch_device())
        _DW_DETECTOR_KEY = key
    return _DW_DETECTOR


def _run_dwpose(pil: Image.Image, detect_body: bool, detect_hand: bool, detect_face: bool,
                resolution: int, bbox_detector: str, pose_estimator: str) -> dict:
    detector = _get_dwpose_detector(bbox_detector, pose_estimator)
    from .pose_inference import pose_input_image
    padded = pose_input_image(np.array(pil.convert("RGB")), resolution)
    return detector.estimate(padded, pil.size, detect_body, detect_hand, detect_face)


_NATIVE_DEPTH = "depth_anything_3"
_NATIVE_DEPTH_CKPT = "depth_anything_3_mono_large.safetensors"
_LEGACY_DEPTH = {"depth_anything_v1", "depth_anything_v2", "midas", "zoe", "leres"}
_DEPTH_RUN_LOCK = threading.Lock()


def _native_depth_selection(model_name: str, ckpt_name: str) -> tuple[str, str]:
    if not model_name or model_name in _LEGACY_DEPTH:
        return _NATIVE_DEPTH, _NATIVE_DEPTH_CKPT
    if model_name != _NATIVE_DEPTH:
        raise ValueError(f"Unsupported depth engine: {model_name}")
    return model_name, ckpt_name or _NATIVE_DEPTH_CKPT


def _get_depth_detector(model_name: str, ckpt_name: str):
    global _DEPTH_DETECTOR, _DEPTH_DETECTOR_KEY
    model_name, ckpt_name = _native_depth_selection(model_name, ckpt_name)
    key = f"{model_name}|{ckpt_name}"
    with _LOCK:
        if _DEPTH_DETECTOR is not None and _DEPTH_DETECTOR_KEY == key:
            return _DEPTH_DETECTOR
        try:
            from comfy_extras.nodes_depth_anything_3 import LoadDA3Model
        except ImportError as exc:
            raise RuntimeError("Update ComfyUI: built-in Depth Anything 3 is required") from exc
        if not folder_paths.get_full_path("geometry_estimation", ckpt_name):
            raise RuntimeError(f"Depth model missing: place {ckpt_name} in ComfyUI/models/geometry_estimation")
        _DEPTH_DETECTOR = None
        _DEPTH_DETECTOR_KEY = None
        _DEPTH_DETECTOR = LoadDA3Model.execute(ckpt_name, "default").result[0]
        _DEPTH_DETECTOR_KEY = key
        return _DEPTH_DETECTOR


def _run_depth(pil: Image.Image, model_name: str, ckpt_name: str, resolution: int) -> Image.Image:
    # Reuse ComfyUI's model manager, preprocessing and near-white depth rendering.
    # Model choice migration does not discard previously saved depth maps.
    with _DEPTH_RUN_LOCK:
        detector = _get_depth_detector(model_name, ckpt_name)
        from comfy_extras.nodes_depth_anything_3 import DA3Inference, DA3Render
        image = _pil_to_tensor(pil.convert("RGB"))
        process_res = max(14, min(2044, round(int(resolution or 512) / 14) * 14))
        geometry = DA3Inference.execute(detector, image, process_res, "upper_bound_resize", {"mode": "mono"}).result[0]
        rendered = DA3Render.execute(geometry, {
            "output": "depth", "normalization": "v2_style", "apply_sky_clip": False,
        }).result[0]
        if not torch.isfinite(rendered).all():
            raise RuntimeError("Depth Anything 3 returned non-finite values")
        depth = (rendered[0].float().cpu().numpy() * 255).clip(0, 255).astype(np.uint8)
        result = Image.fromarray(depth).convert("RGB")
        if result.size != pil.size:
            result = result.resize(pil.size, Image.Resampling.BILINEAR)
        return result


def _run_rmbg(pil: Image.Image, model_name: str, resolution: int = 1024) -> tuple[Image.Image, Image.Image]:
    """Use Multinode's private background remover, never an external node."""
    global _DEPTH_DETECTOR, _DEPTH_DETECTOR_KEY

    # An already cached depth network may still occupy VRAM from the previous
    # image. Release it before loading RMBG; depth is loaded again afterwards.
    if _DEPTH_DETECTOR is not None:
        old_depth = _DEPTH_DETECTOR
        _DEPTH_DETECTOR = None
        _DEPTH_DETECTOR_KEY = None
        del old_depth
        gc.collect()
        try:
            import comfy.model_management as mm
            mm.soft_empty_cache()
        except Exception:
            if torch.cuda.is_available():
                torch.cuda.empty_cache()

    from .compositor import _run_birefnet
    mask, _selected_name = _run_birefnet(pil, model_name)
    mask = mask.convert("L").resize(pil.size, Image.Resampling.LANCZOS)
    mask_arr = np.asarray(mask, dtype=np.float32) / 255.0
    original_arr = np.asarray(pil.convert("RGB"), dtype=np.float32)
    foreground_arr = (original_arr * mask_arr[:, :, None]).clip(0, 255).astype(np.uint8)
    return Image.fromarray(foreground_arr, mode="RGB"), mask


def _blend_rmbg_background(pil: Image.Image, mask: Image.Image,
                           background_opacity: float) -> tuple[Image.Image, Image.Image]:
    """Cheaply blend cached RMBG mask with the original; no model inference."""
    opacity = max(0.0, min(1.0, float(background_opacity)))
    mask_arr = np.array(mask.convert("L").resize(pil.size, Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
    effective_mask = mask_arr + (1.0 - mask_arr) * opacity
    original_arr = np.array(pil.convert("RGB"), dtype=np.float32)
    foreground_arr = (original_arr * effective_mask[:, :, None]).clip(0, 255).astype(np.uint8)
    mask_u8 = (effective_mask * 255.0).round().clip(0, 255).astype(np.uint8)
    return Image.fromarray(foreground_arr, mode="RGB"), Image.fromarray(mask_u8, mode="L")


# ---------- HTTP routes ----------

async def _route_upload(request: web.Request) -> web.Response:
    reader = await request.multipart()
    field = await reader.next()
    if field is None or field.name != "image":
        return web.json_response({"error": "missing 'image' field"}, status=400)
    buf = await field.read(decode=False)
    if not buf:
        return web.json_response({"error": "empty upload"}, status=400)
    ext = ".png"
    name_hint = (field.filename or "").lower()
    for cand in (".png", ".jpg", ".jpeg", ".webp", ".bmp"):
        if name_hint.endswith(cand):
            ext = cand if cand != ".jpeg" else ".jpg"
            break
    def store() -> tuple[str, int, int]:
        # Decoding the upload just to read its size is the expensive half here.
        pil = _load_pil_from_upload(buf)
        return _save_upload(buf, ext), pil.width, pil.height

    try:
        filename, width, height = await asyncio.to_thread(store)
    except Exception as exc:  # noqa: BLE001
        return web.json_response({"error": str(exc)}, status=400)
    return web.json_response({
        "filename": filename,
        "subfolder": _SUBFOLDER,
        "width": width,
        "height": height,
        "sha1": _sha1_bytes(buf),
    })


async def _route_estimate(request: web.Request) -> web.Response:
    data = await request.json()
    filename = data.get("filename") or ""
    detect_body = bool(data.get("detect_body", True))
    detect_hand = bool(data.get("detect_hand", True))
    detect_face = bool(data.get("detect_face", True))
    resolution = int(data.get("resolution", 1024))
    bbox_detector = str(data.get("bbox_detector", "yolo_nas_m_fp16.onnx"))
    pose_estimator = str(data.get("pose_estimator", "dw-ll_ucoco_384_bs5.torchscript.pt"))
    max_persons = max(0, int(data.get("max_persons", 1)))

    path = os.path.join(_input_subdir(), os.path.basename(filename))
    if not os.path.isfile(path):
        return web.json_response({"error": f"file not found: {filename}"}, status=404)

    with open(path, "rb") as fh:
        raw = fh.read()
    sha = _sha1_bytes(raw)
    cache_key = f"{sha}|{int(detect_body)}{int(detect_hand)}{int(detect_face)}|{resolution}|{bbox_detector}|{pose_estimator}"
    was_cached = cache_key in _POSE_CACHE
    if was_cached:
        pose = _POSE_CACHE[cache_key]
    else:
        def run() -> dict:
            # Two networks (bbox detector + pose estimator). Running them on the
            # event loop froze every other ComfyUI request, including the
            # sampler's WebSocket, for the whole inference. _LOCK already guards
            # the shared detector instances against concurrent loads.
            return _run_dwpose(
                _load_pil_from_upload(raw),
                detect_body, detect_hand, detect_face, resolution, bbox_detector, pose_estimator,
            )

        try:
            pose = await asyncio.to_thread(run)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"error": str(exc)}, status=500)
        _cache_put(_POSE_CACHE, cache_key, pose)

    # Some controlnet_aux versions still include previously produced keypoint
    # arrays in image_and_json mode even when an include_* flag is false.
    # Enforce the requested payload shape before returning cached or fresh data.
    if isinstance(pose, dict):
        for person in pose.get("people", []) or []:
            if not isinstance(person, dict):
                continue
            if not detect_body:
                person["pose_keypoints_2d"] = []
            if not detect_hand:
                person["hand_left_keypoints_2d"] = []
                person["hand_right_keypoints_2d"] = []
            if not detect_face:
                person["face_keypoints_2d"] = []

    if max_persons > 0 and isinstance(pose, dict):
        people = pose.get("people") or []
        if len(people) > max_persons:
            pose = {**pose, "people": people[:max_persons]}
    return web.json_response({"pose": pose, "cached": was_cached})


async def _route_depth(request: web.Request) -> web.Response:
    data = await request.json()
    filename = data.get("filename") or ""
    model_name = str(data.get("model", _NATIVE_DEPTH))
    ckpt = str(data.get("ckpt", _NATIVE_DEPTH_CKPT))
    resolution = int(data.get("resolution", 512))
    mask_filename = data.get("mask_filename") or ""

    path = os.path.join(_input_subdir(), os.path.basename(filename))
    if not os.path.isfile(path):
        return web.json_response({"error": f"file not found: {filename}"}, status=404)

    with open(path, "rb") as fh:
        raw = fh.read()
    sha = _sha1_bytes(raw)
    mask_raw = b""
    mask_path = ""
    if mask_filename:
        mask_path = os.path.join(_input_subdir(), os.path.basename(mask_filename))
        if not os.path.isfile(mask_path):
            return web.json_response({"error": f"mask file not found: {mask_filename}"}, status=404)
        with open(mask_path, "rb") as fh:
            mask_raw = fh.read()
    mask_sha = _sha1_bytes(mask_raw) if mask_raw else "no-mask"
    cache_key = f"{sha}|{mask_sha}|{model_name}|{ckpt}|{resolution}"
    if cache_key in _DEPTH_CACHE:
        return web.json_response({"depth_b64": _DEPTH_CACHE[cache_key], "cached": True})

    def run() -> str:
        # Depth inference plus a full-size PNG encode; neither belongs on the loop.
        depth_pil = _run_depth(_load_pil_from_upload(raw), model_name, ckpt, resolution)
        if mask_path:
            mask_pil = Image.open(mask_path).convert("L").resize(depth_pil.size, Image.Resampling.LANCZOS)
            depth_arr = np.array(depth_pil).astype(np.float32)
            mask_arr = np.array(mask_pil).astype(np.float32) / 255.0
            if depth_arr.ndim == 3:
                mask_arr = mask_arr[:, :, None]
            depth_pil = Image.fromarray((depth_arr * mask_arr).clip(0, 255).astype(np.uint8))
        buf = BytesIO()
        depth_pil.save(buf, format="PNG", optimize=False)
        return base64.b64encode(buf.getvalue()).decode("ascii")

    try:
        b64 = await asyncio.to_thread(run)
    except Exception as exc:  # noqa: BLE001
        return web.json_response({"error": str(exc)}, status=500)

    _cache_put(_DEPTH_CACHE, cache_key, b64, _DEPTH_CACHE_LIMIT)
    return web.json_response({"depth_b64": b64, "cached": False})


async def _route_rmbg(request: web.Request) -> web.Response:
    data = await request.json()
    filename = data.get("filename") or ""
    model_name = str(data.get("model", "RMBG-2.0"))
    resolution = int(data.get("resolution", 1024))
    background_opacity = max(0.0, min(1.0, float(data.get("background_opacity", 0.0))))

    path = os.path.join(_input_subdir(), os.path.basename(filename))
    if not os.path.isfile(path):
        return web.json_response({"error": f"file not found: {filename}"}, status=404)

    with open(path, "rb") as fh:
        raw = fh.read()
    raw_cache_key = f"{_sha1_bytes(raw)}|{model_name}|{resolution}"
    raw_files = _RMBG_CACHE.get(raw_cache_key)
    raw_cached = bool(raw_files and all(
        os.path.isfile(os.path.join(_input_subdir(), name)) for name in raw_files
    ))
    if not raw_cached:
        def run() -> tuple[str, str]:
            # Background removal is the same _run_birefnet the compositor
            # already offloads; do the encodes and writes here too.
            raw_foreground, raw_mask = _run_rmbg(_load_pil_from_upload(raw), model_name, resolution)
            foreground_buf = BytesIO()
            raw_foreground.save(foreground_buf, format="PNG", optimize=False)
            mask_buf = BytesIO()
            raw_mask.save(mask_buf, format="PNG", optimize=False)
            return (
                _save_upload(foreground_buf.getvalue(), ".png"),
                _save_upload(mask_buf.getvalue(), ".png"),
            )

        try:
            raw_files = await asyncio.to_thread(run)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"error": str(exc)}, status=500)
        _cache_put(_RMBG_CACHE, raw_cache_key, raw_files)

    raw_foreground_name, raw_mask_name = raw_files
    if background_opacity <= 0.0:
        return web.json_response({
            "filename": raw_foreground_name,
            "mask_filename": raw_mask_name,
            "cached": raw_cached,
        })

    blend_key = f"{raw_cache_key}|bg={background_opacity:.4f}"
    blended_files = _RMBG_BLEND_CACHE.get(blend_key)
    if blended_files and all(os.path.isfile(os.path.join(_input_subdir(), name)) for name in blended_files):
        return web.json_response({
            "filename": blended_files[0],
            "mask_filename": blended_files[1],
            "cached": True,
        })

    def blend() -> tuple[str, str]:
        raw_mask = Image.open(os.path.join(_input_subdir(), raw_mask_name)).convert("L")
        foreground, mask = _blend_rmbg_background(_load_pil_from_upload(raw), raw_mask, background_opacity)
        foreground_buf = BytesIO()
        foreground.save(foreground_buf, format="PNG", optimize=False)
        mask_buf = BytesIO()
        mask.save(mask_buf, format="PNG", optimize=False)
        return (
            _save_upload(foreground_buf.getvalue(), ".png"),
            _save_upload(mask_buf.getvalue(), ".png"),
        )

    try:
        output_name, mask_name = await asyncio.to_thread(blend)
    except Exception as exc:  # noqa: BLE001
        return web.json_response({"error": str(exc)}, status=500)
    _cache_put(_RMBG_BLEND_CACHE, blend_key, (output_name, mask_name))
    return web.json_response({"filename": output_name, "mask_filename": mask_name, "cached": raw_cached})


async def _route_version(_: web.Request) -> web.Response:
    return web.json_response({"version": 2})


# Register once. Guarded so a package re-import (some "reload custom nodes"
# tools re-exec module bodies) never double-registers these aiohttp routes,
# which would raise. Mirrors the guard used for the main Multinode routes.
if not getattr(PromptServer.instance, "_rms_multinode_control_routes", False):
    PromptServer.instance._rms_multinode_control_routes = True
    _routes = PromptServer.instance.routes
    _routes.post("/multinode_control_editor/upload")(_route_upload)
    _routes.post("/multinode_control_editor/estimate")(_route_estimate)
    _routes.post("/multinode_control_editor/depth")(_route_depth)
    _routes.post("/multinode_control_editor/rmbg")(_route_rmbg)
    _routes.get("/multinode_control_editor/version")(_route_version)
