from __future__ import annotations

import base64
import asyncio
import colorsys
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import time
from typing import Any

import numpy as np
import cv2
import torch
from aiohttp import web
from PIL import Image, ImageChops, ImageCms, ImageFilter, ImageOps

import folder_paths
from server import PromptServer

from . import user_assets


_SUBFOLDER = "multinode_compositor"
_OUTPUT_ROOT = "Multinode"
_NODE_DIR = os.path.dirname(os.path.abspath(__file__))
_BGMODEL_NAME = "birefnet-general.onnx"
_BGMODEL_ROOT = os.path.join(folder_paths.models_dir, "background_removal", "BiRefNet")
_MODEL_PATH = os.path.join(_BGMODEL_ROOT, _BGMODEL_NAME)
_RMBG2_NAME = "RMBG-2.0"
_RMBG2_ROOT = os.path.join(folder_paths.models_dir, "RMBG", _RMBG2_NAME)
_RMBG2_WEIGHTS = os.path.join(_RMBG2_ROOT, "model.safetensors")
_FONT_DIR = os.path.join(_NODE_DIR, "assets", "fonts")
_FONT_MIME_TYPES = {
    ".otf": "font/otf",
    ".ttf": "font/ttf",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
}
_CROP_OUTPUT_SIZE_OPTIONS = {512, 768, 1024, 1536}
_SESSION_CACHE: dict[str, Any] = {}
_SESSION_LOCK = threading.Lock()
_SEGMENT_MODEL_CACHE: dict[str, Any] = {}
_SEGMENT_MODEL_LOCK = threading.Lock()
_COMPOSITOR_RENDER_CACHE: dict[str, Any] = {"key": None, "value": None}
_COMPOSITOR_RENDER_LOCK = threading.Lock()
_COMPOSITOR_RENDER_CACHE_MAX_PIXELS = 4_194_304


def _registered_model_roots(category: str, fallback: str) -> list[str]:
    """Return every active ComfyUI model root, including extra_model_paths.yaml."""
    roots: list[str] = []
    try:
        roots.extend(folder_paths.get_folder_paths(category) or [])
    except Exception:
        pass
    roots.append(fallback)
    unique: list[str] = []
    seen: set[str] = set()
    for raw in roots:
        root = os.path.realpath(os.path.expanduser(str(raw)))
        key = os.path.normcase(root)
        if key not in seen:
            seen.add(key)
            unique.append(root)
    return unique


def _safe_name(raw: Any, default: str = "layer") -> str:
    text = str(raw or default)
    safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in text)
    return (safe.strip("_") or default)[:64]


def _input_subdir() -> str:
    path = os.path.join(folder_paths.get_input_directory(), _SUBFOLDER)
    os.makedirs(path, exist_ok=True)
    return path


def _file_in_input(filename: str) -> str:
    root = os.path.realpath(_input_subdir())
    name = os.path.basename(str(filename or ""))
    full = os.path.realpath(os.path.join(root, name))
    if os.path.commonpath([os.path.normcase(root), os.path.normcase(full)]) != os.path.normcase(root):
        raise ValueError("invalid path")
    return full


def _reveal_in_file_manager(path: str, select: str = "") -> str:
    """Open ``path`` in the desktop file manager, selecting ``select`` if given.

    ``os.startfile`` exists only on Windows, so calling it unconditionally made
    both folder buttons raise on macOS and Linux. Mirrors the platform dispatch
    already used by the main Multinode gallery routes.
    """
    reveal = select if select and os.path.isfile(select) else ""
    if sys.platform == "win32":
        if reveal:
            # Quote only the path: quoting /select together with it opens Explorer's default folder.
            subprocess.Popen(["explorer", "/select,", reveal])
            return reveal
        os.startfile(path)  # type: ignore[attr-defined]
        return path
    if sys.platform == "darwin":
        # -R reveals the file in Finder; plain open would launch it instead.
        subprocess.Popen(["open", "-R", reveal] if reveal else ["open", path])
        return reveal or path
    # No portable "select this file" across Linux desktops — open the folder.
    subprocess.Popen(["xdg-open", path])
    return path


def _output_subfolder(mode: str = "compose", image_format: str = "PNG") -> str:
    mode = str(mode or "compose").strip().lower()
    if not re.fullmatch(r"[a-z0-9_-]+", mode):
        raise ValueError("invalid output mode")
    fmt = str(image_format or "PNG").upper()
    if fmt not in {"PNG", "JPG", "JPEG"}:
        raise ValueError("invalid output format")
    # Compose exports can be saved independently of a generation (including alpha).
    return f"{_OUTPUT_ROOT}/{mode}" + ("/Saved images" if mode == "compose" else "")


def _output_subdir(mode: str = "compose", image_format: str = "PNG") -> str:
    path = os.path.join(folder_paths.get_output_directory(), _output_subfolder(mode, image_format))
    os.makedirs(path, exist_ok=True)
    return path


def _file_in_output(filename: str, mode: str = "compose", image_format: str = "PNG") -> str:
    root = os.path.realpath(_output_subdir(mode, image_format))
    name = os.path.basename(str(filename or ""))
    full = os.path.realpath(os.path.join(root, name))
    if os.path.commonpath([os.path.normcase(root), os.path.normcase(full)]) != os.path.normcase(root):
        raise ValueError("invalid path")
    return full


def image_to_srgb(image: Image.Image, mode: str = "RGB") -> Image.Image:
    """Decode image colours before their ICC profile is lost in a Comfy IMAGE tensor."""
    icc_profile = image.info.get("icc_profile")
    if not icc_profile:
        return image.convert(mode)
    try:
        source = ImageCms.ImageCmsProfile(io.BytesIO(icc_profile))
        pixels = image
        if image.mode not in ("RGB", "L", "LAB", "CMYK"):
            pixels = image.convert("L" if image.mode in ("LA", "La") else "RGB")
        out = ImageCms.profileToProfile(pixels, source, ImageCms.createProfile("sRGB"), outputMode="RGB")
        if mode == "RGBA":
            if pixels is image and "transparency" not in image.info:
                out.putalpha(255)
            else:
                out.putalpha(image.convert("RGBA").getchannel("A"))
    except (ImageCms.PyCMSError, OSError, TypeError, ValueError) as exc:
        print(f"[Multinode] Cannot apply embedded colour profile: {exc}")
        out = image.convert(mode)
    out.info.pop("icc_profile", None)
    return out


def _decode_data_url(data_url: str) -> Image.Image:
    if not isinstance(data_url, str) or "," not in data_url:
        raise ValueError("expected data URL")
    _, b64 = data_url.split(",", 1)
    return image_to_srgb(Image.open(io.BytesIO(base64.b64decode(b64))), "RGBA")


def _image_to_data_url(image: Image.Image) -> str:
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _save_uploaded_image(image: Image.Image, layer_id: Any = None) -> str:
    stamp = str(time.time_ns())
    digest_src = f"{layer_id}_{stamp}".encode("utf-8", "ignore")
    digest = hashlib.sha1(digest_src).hexdigest()[:12]
    name = f"rmsc_{_safe_name(layer_id)}_{digest}.png"
    image_to_srgb(image, "RGBA").save(_file_in_input(name), "PNG")
    return name


def _save_output_image(image: Image.Image, label: Any = None, image_format: str = "PNG", mode: str = "compose") -> str:
    stamp = time.strftime("%Y%m%d_%H%M%S")
    suffix = hashlib.sha1(str(time.time_ns()).encode("utf-8")).hexdigest()[:8]
    fmt = str(image_format or "PNG").upper()
    if fmt in {"JPG", "JPEG"}:
        name = f"rms_compositor_{stamp}_{_safe_name(label, 'image')}_{suffix}.jpg"
        if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
            background = Image.new("RGBA", image.size, (255, 255, 255, 255))
            background.alpha_composite(image.convert("RGBA"))
            image = background.convert("RGB")
        else:
            image = image.convert("RGB")
        image.save(_file_in_output(name, mode, fmt), "JPEG", quality=92, optimize=True)
        return name
    name = f"rms_compositor_{stamp}_{_safe_name(label, 'image')}_{suffix}.png"
    image.save(_file_in_output(name, mode, fmt), "PNG")
    return name


def _load_layer_image(filename: str) -> Image.Image:
    full = _file_in_input(filename)
    if not os.path.exists(full):
        raise FileNotFoundError(filename)
    return image_to_srgb(Image.open(full), "RGBA")


def _background_models() -> list[dict[str, str]]:
    models = []
    bg_fallback = os.path.join(folder_paths.models_dir, "background_removal")
    for root in _registered_model_roots("background_removal", bg_fallback):
        if not os.path.isdir(root):
            continue
        for current_root, _, files in os.walk(root):
            for filename in files:
                if not filename.lower().endswith(".onnx"):
                    continue
                full = os.path.realpath(os.path.join(current_root, filename))
                rel = os.path.relpath(full, root).replace("\\", "/")
                models.append(
                    {
                        "name": rel,
                        "label": os.path.splitext(os.path.basename(filename))[0],
                        "path": full,
                        "kind": "onnx",
                    }
                )

    rmbg_fallback = os.path.join(folder_paths.models_dir, "RMBG")
    for root in _registered_model_roots("RMBG", rmbg_fallback):
        candidates = [root, os.path.join(root, _RMBG2_NAME)]
        for model_root in candidates:
            weights = os.path.join(model_root, "model.safetensors")
            if os.path.isfile(weights):
                models.append(
                    {
                        "name": _RMBG2_NAME,
                        "label": _RMBG2_NAME,
                        "path": os.path.realpath(model_root),
                        "kind": "comfy",
                    }
                )
                break
    unique: dict[tuple[str, str], dict[str, str]] = {}
    for model in models:
        # Registered extra_model_paths roots are visited first, so an external
        # shared model wins over a duplicate in the local fallback directory.
        unique.setdefault((model["name"].lower(), model["kind"]), model)
    return sorted(unique.values(), key=lambda model: model["label"].lower())


def _select_background_model(model_name: Any = None) -> dict[str, str]:
    models = _background_models()
    by_name = {model["name"]: model for model in models}
    requested = str(model_name or "").replace("\\", "/")
    if requested in by_name:
        return by_name[requested]
    for model in models:
        if os.path.basename(model["path"]).lower() == _BGMODEL_NAME.lower():
            return model
    if models:
        return models[0]
    return {
        "name": _BGMODEL_NAME,
        "label": os.path.splitext(_BGMODEL_NAME)[0],
        "path": _MODEL_PATH,
    }


def _public_background_models() -> list[dict[str, str]]:
    return [
        {"name": model["name"], "label": model["label"]}
        for model in _background_models()
    ]


def _get_ort_session(model_name: Any = None):
    selected = _select_background_model(model_name)
    model_path = selected["path"]
    with _SESSION_LOCK:
        cached = _SESSION_CACHE.get(model_path)
        if cached is not None:
            return cached
        if not os.path.exists(model_path):
            raise FileNotFoundError(
                f"{selected['name']} not found. Expected: {model_path}"
            )
        import onnxruntime as ort

        available = set(ort.get_available_providers())
        providers = []
        for provider in ("CUDAExecutionProvider", "TensorrtExecutionProvider", "CPUExecutionProvider"):
            if provider in available:
                providers.append(provider)
        if not providers:
            providers = ["CPUExecutionProvider"]
        session = ort.InferenceSession(model_path, providers=providers)
        _SESSION_CACHE[model_path] = session
        print(f"[Image Compositor] BiRefNet loaded: {selected['name']} with providers: {providers}")
        return session


def _get_background_model(selected: dict[str, str]):
    model_path = selected["path"]
    cache_key = f"comfy:{model_path}"
    with _SESSION_LOCK:
        cached = _SESSION_CACHE.get(cache_key)
        if cached is not None:
            return cached
        if not os.path.isfile(os.path.join(model_path, "model.safetensors")):
            raise FileNotFoundError(f"RMBG-2.0 weights not found: {model_path}")
        try:
            import comfy.bg_removal_model
        except ImportError as exc:
            raise RuntimeError("Update ComfyUI to use its built-in background removal support.") from exc
        weights_path = os.path.join(model_path, "model.safetensors")
        model = comfy.bg_removal_model.load(weights_path)
        if model is None:
            raise RuntimeError(f"ComfyUI does not support these background removal weights: {weights_path}")
        # RMBG checkpoints expect ImageNet normalization, unlike the core default.
        model.image_mean = [0.485, 0.456, 0.406]
        model.image_std = [0.229, 0.224, 0.225]
        _SESSION_CACHE[cache_key] = model
        return model


def _run_birefnet(image: Image.Image, model_name: Any = None) -> tuple[Image.Image, str]:
    selected = _select_background_model(model_name)
    if selected.get("kind") == "comfy":
        model = _get_background_model(selected)
        rgb = ImageOps.exif_transpose(image.convert("RGB"))
        original_size = rgb.size
        resized = rgb.resize((1024, 1024), Image.Resampling.BILINEAR)
        arr = np.asarray(resized, dtype=np.float32) / 255.0
        tensor = torch.from_numpy(arr)[None, ...]
        with torch.inference_mode():
            output = model.encode_image(tensor)
        mask = output.float().cpu().squeeze().numpy()
        mask = np.clip(mask, 0.0, 1.0)
        mask_img = Image.fromarray((mask * 255.0).astype(np.uint8), "L")
        mask_img = mask_img.resize(original_size, Image.Resampling.BILINEAR)
        mask_img = mask_img.filter(ImageFilter.GaussianBlur(radius=0.35))
        return mask_img, selected["name"]

    session = _get_ort_session(selected["name"])
    rgb = ImageOps.exif_transpose(image.convert("RGB"))
    original_size = rgb.size
    model_img = rgb.resize((1024, 1024), Image.Resampling.BILINEAR)
    arr = np.asarray(model_img, dtype=np.float32) / 255.0
    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    arr = (arr - mean) / std
    arr = np.transpose(arr, (2, 0, 1))[None, ...].astype(np.float32)
    input_name = session.get_inputs()[0].name
    output = session.run(None, {input_name: arr})[0]
    mask = np.asarray(output)[0, 0].astype(np.float32)
    if mask.min() < 0.0 or mask.max() > 1.0:
        mask = 1.0 / (1.0 + np.exp(-mask))
    mask = np.clip(mask, 0.0, 1.0)
    mask_img = Image.fromarray((mask * 255.0).astype(np.uint8), "L")
    mask_img = mask_img.resize(original_size, Image.Resampling.BILINEAR)
    mask_img = mask_img.filter(ImageFilter.GaussianBlur(radius=0.35))
    return mask_img, selected["name"]


_NATIVE_SAM = "sam3.1_multiplex_fp16.safetensors"


def _segmentation_models() -> list[dict[str, str]]:
    models = [
        {"name": name, "type": "sam3", "label": os.path.basename(name)}
        for name in folder_paths.get_filename_list("checkpoints")
        if "sam3" in name.lower() and name.lower().endswith((".safetensors", ".pt", ".pth"))
    ]
    return sorted(models, key=lambda model: (model["name"] != _NATIVE_SAM, model["label"].lower()))


def _native_sam_selection(model_name: str) -> str:
    # Older projects store SAM1/2 names; retain their masks and migrate the engine.
    name = str(model_name or "")
    lower = name.replace("\\", "/").lower()
    if not name or lower.startswith(("sam2/", "sams/")) or ("sam" in lower and "sam3" not in lower):
        models = _segmentation_models()
        if not models:
            raise ValueError(f"Install {_NATIVE_SAM} in ComfyUI/models/checkpoints")
        return models[0]["name"]
    return name


def _segmentation_model_names() -> list[str]:
    return [model["name"] for model in _segmentation_models()]


def _segmentation_model_info(model_name: str, expected_type: str | None = None) -> dict[str, str]:
    model = next((item for item in _segmentation_models() if item["name"] == model_name), None)
    if model is None or (expected_type is not None and model["type"] != expected_type):
        location = expected_type.upper() if expected_type else "supported"
        raise ValueError(f"{location} model is not available")
    return model


def _load_sam3_model(model_name: str):
    _segmentation_model_info(model_name, "sam3")
    model_path = folder_paths.get_full_path_or_raise("checkpoints", model_name)
    cached = _SEGMENT_MODEL_CACHE.get(model_path)
    if cached is not None:
        return cached

    import comfy.sd

    model, _, _, _ = comfy.sd.load_checkpoint_guess_config(
        model_path,
        output_vae=False,
        output_clip=False,
        output_clipvision=False,
        embedding_directory=folder_paths.get_folder_paths("embeddings"),
    )
    if model is None or not hasattr(model.model.diffusion_model, "forward_segment"):
        raise ValueError("Selected checkpoint does not support interactive SAM segmentation")
    _SEGMENT_MODEL_CACHE.clear()
    _SEGMENT_MODEL_CACHE[model_path] = model
    return model


def _run_sam3_segment(
    image: Image.Image,
    model_name: str,
    positive_points: list[dict[str, Any]],
    negative_points: list[dict[str, Any]],
    refine_iterations: int = 2,
) -> tuple[Image.Image, Image.Image]:
    import comfy.model_management
    import comfy.utils
    import torch.nn.functional as F

    with _SEGMENT_MODEL_LOCK:
        model = _load_sam3_model(model_name)
        comfy.model_management.load_model_gpu(model)
        device = comfy.model_management.get_torch_device()
        dtype = model.model.get_dtype()
        sam3_model = model.model.diffusion_model

        rgb = ImageOps.exif_transpose(image.convert("RGB"))
        width, height = rgb.size
        arr = np.asarray(rgb, dtype=np.float32) / 255.0
        image_tensor = torch.from_numpy(arr)[None, ...]
        image_in = comfy.utils.common_upscale(
            image_tensor.movedim(-1, 1),
            1008,
            1008,
            "bilinear",
            crop="disabled",
        )

        coords: list[list[float]] = []
        labels: list[int] = []
        for point, label in [
            *((point, 1) for point in positive_points),
            *((point, 0) for point in negative_points),
        ]:
            x = max(0.0, min(float(width - 1), float(point.get("x", 0.0))))
            y = max(0.0, min(float(height - 1), float(point.get("y", 0.0))))
            coords.append([x / width * 1008.0, y / height * 1008.0])
            labels.append(label)
        if not any(label == 1 for label in labels):
            raise ValueError("At least one positive point is required")

        point_inputs = {
            "point_coords": torch.tensor([coords], dtype=dtype, device=device),
            "point_labels": torch.tensor([labels], dtype=torch.int32, device=device),
        }
        frame = image_in.to(device=device, dtype=dtype)
        iterations = max(1, min(5, int(refine_iterations or 2)))
        with torch.inference_mode():
            mask_logit = sam3_model.forward_segment(frame, point_inputs=point_inputs)
            for _ in range(iterations - 1):
                mask_logit = sam3_model.forward_segment(frame, mask_inputs=mask_logit)
            mask_logit = F.interpolate(mask_logit, size=(height, width), mode="bilinear", align_corners=False)
            combined = mask_logit[0].amax(dim=0)
            mask_arr = (combined > 0).to(torch.uint8).mul(255).cpu().numpy()

        mask = Image.fromarray(mask_arr, "L")
        foreground = image.convert("RGBA")
        foreground.putalpha(mask)
        return foreground, mask


def _run_segmentation(
    image: Image.Image,
    model_name: str,
    positive_points: list[dict[str, Any]],
    negative_points: list[dict[str, Any]],
    refine_iterations: int = 2,
) -> tuple[Image.Image, Image.Image]:
    return _run_sam3_segment(image, _native_sam_selection(model_name), positive_points,
                             negative_points, refine_iterations)


def _hex_to_rgb(value: str, fallback=(0, 0, 0)) -> tuple[int, int, int]:
    text = str(value or "").strip().lstrip("#")
    if len(text) == 3:
        text = "".join(ch * 2 for ch in text)
    if len(text) != 6:
        return fallback
    try:
        return tuple(int(text[i : i + 2], 16) for i in (0, 2, 4))
    except Exception:
        return fallback


def _blend_rgb(base: np.ndarray, layer: np.ndarray, mode: str) -> np.ndarray:
    mode = str(mode or "normal").lower()
    if mode == "multiply":
        return base * layer
    if mode == "screen":
        return 1.0 - (1.0 - base) * (1.0 - layer)
    if mode == "overlay":
        return np.where(base <= 0.5, 2.0 * base * layer, 1.0 - 2.0 * (1.0 - base) * (1.0 - layer))
    if mode == "darken":
        return np.minimum(base, layer)
    if mode == "lighten":
        return np.maximum(base, layer)
    if mode == "color dodge":
        return np.where(layer >= 1.0, 1.0, np.minimum(1.0, base / np.maximum(1.0 - layer, 1e-6)))
    if mode == "color burn":
        return np.where(layer <= 0.0, 0.0, 1.0 - np.minimum(1.0, (1.0 - base) / np.maximum(layer, 1e-6)))
    if mode == "hard light":
        return np.where(layer <= 0.5, 2.0 * base * layer, 1.0 - 2.0 * (1.0 - base) * (1.0 - layer))
    if mode == "soft light":
        return np.clip((1.0 - 2.0 * layer) * base * base + 2.0 * layer * base, 0.0, 1.0)
    if mode == "difference":
        return np.abs(base - layer)
    if mode == "exclusion":
        return base + layer - 2.0 * base * layer
    if mode in ("hue", "saturation", "color", "luminosity"):
        return _blend_hls(base, layer, mode)
    return layer


def _blend_hls(base: np.ndarray, layer: np.ndarray, mode: str) -> np.ndarray:
    flat_base = base.reshape(-1, 3)
    flat_layer = layer.reshape(-1, 3)
    out = np.empty_like(flat_base)
    for i, (b, l) in enumerate(zip(flat_base, flat_layer)):
        bh, bl, bs = colorsys.rgb_to_hls(float(b[0]), float(b[1]), float(b[2]))
        lh, ll, ls = colorsys.rgb_to_hls(float(l[0]), float(l[1]), float(l[2]))
        if mode == "hue":
            rgb = colorsys.hls_to_rgb(lh, bl, bs)
        elif mode == "saturation":
            rgb = colorsys.hls_to_rgb(bh, bl, ls)
        elif mode == "color":
            rgb = colorsys.hls_to_rgb(lh, bl, ls)
        else:
            rgb = colorsys.hls_to_rgb(bh, ll, bs)
        out[i] = rgb
    return np.clip(out.reshape(base.shape), 0.0, 1.0)


def _paste_blended(base: Image.Image, layer: Image.Image, mode: str) -> Image.Image:
    if str(mode or "Normal").lower() in ("normal", "source-over"):
        return Image.alpha_composite(base, layer)

    b = np.asarray(base).astype(np.float32) / 255.0
    l = np.asarray(layer).astype(np.float32) / 255.0
    la = l[..., 3:4]
    ba = b[..., 3:4]
    blend = _blend_rgb(b[..., :3], l[..., :3], mode)
    out_a = la + ba * (1.0 - la)
    out_rgb = (blend * la + b[..., :3] * ba * (1.0 - la)) / np.maximum(out_a, 1e-6)
    out = np.concatenate([out_rgb, out_a], axis=-1)
    return Image.fromarray((np.clip(out, 0.0, 1.0) * 255.0).astype(np.uint8), "RGBA")


def _perspective_points(layer: dict[str, Any]) -> list[tuple[float, float]] | None:
    perspective = layer.get("perspective")
    if not isinstance(perspective, dict):
        return None
    raw_points = perspective.get("points")
    if not isinstance(raw_points, list) or len(raw_points) != 4:
        return None

    points: list[tuple[float, float]] = []
    for point in raw_points:
        if not isinstance(point, dict):
            return None
        x = float(point.get("x", 0.0))
        y = float(point.get("y", 0.0))
        if not math.isfinite(x) or not math.isfinite(y):
            return None
        points.append((x, y))

    area = 0.0
    for index, (x1, y1) in enumerate(points):
        x2, y2 = points[(index + 1) % len(points)]
        area += x1 * y2 - x2 * y1
    if abs(area) < 1.0:
        return None
    if not _quad_is_convex(points):
        return None
    return points


def _perspective_source_bounds(layer: dict[str, Any], width: int, height: int) -> tuple[int, int, int, int]:
    """Return the pixel rectangle that the deform quad represents.

    Text, shape and brush layers use a document-sized transparent source. The
    editor therefore stores the visible-content rectangle beside the quad; the
    backend must crop to that same rectangle before mapping it to the unit
    square or the saved render would squeeze all of the transparent canvas into
    the handles. Legacy projects omit it and retain the former full-source
    behaviour.
    """
    full = (0, 0, max(1, int(width)), max(1, int(height)))
    perspective = layer.get("perspective")
    raw = perspective.get("sourceBounds") if isinstance(perspective, dict) else None
    if not isinstance(raw, dict):
        return full
    try:
        x = float(raw.get("x", 0.0))
        y = float(raw.get("y", 0.0))
        bounds_width = float(raw.get("width", 0.0))
        bounds_height = float(raw.get("height", 0.0))
    except (TypeError, ValueError):
        return full
    if not all(math.isfinite(value) for value in (x, y, bounds_width, bounds_height)):
        return full
    left = max(0, math.floor(x))
    top = max(0, math.floor(y))
    right = min(full[2], math.ceil(x + bounds_width))
    bottom = min(full[3], math.ceil(y + bounds_height))
    return (left, top, right, bottom) if right > left and bottom > top else full


def _quad_is_convex(points: list[tuple[float, float]]) -> bool:
    """Whether the four corners still describe a renderable perspective.

    Mirrors ``web/multinode/rms_perspective.js``: the homography from the unit
    square is a bijection only while the quad is convex, and PIL's PERSPECTIVE
    transform inverse-maps the *whole* document rather than the quad — so a
    folded quad does not merely look wrong, it paints a large mirrored ghost
    across the canvas. Refusing it here drops back to the plain transform, the
    same answer the editor gives, which keeps preview and render agreeing.

    Winding is not fixed: mirroring a layer reverses it, so the four turns only
    have to share a sign. Strict, because a zero turn means three collinear
    corners and a singular matrix.
    """
    sign = 0
    for index in range(4):
        (ax, ay), (bx, by), (cx, cy) = (points[(index + step) % 4] for step in range(3))
        turn = (bx - ax) * (cy - by) - (by - ay) * (cx - bx)
        if turn == 0.0:
            return False
        current = 1 if turn > 0.0 else -1
        if sign == 0:
            sign = current
        elif sign != current:
            return False
    return True


def _perspective_coefficients(
    output_points: list[tuple[float, float]],
    input_points: list[tuple[float, float]],
) -> tuple[float, ...] | None:
    matrix = []
    vector = []
    for (x, y), (u, v) in zip(output_points, input_points):
        matrix.append([x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y])
        matrix.append([0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y])
        vector.extend([u, v])
    try:
        coeffs = np.linalg.solve(np.asarray(matrix, dtype=np.float64), np.asarray(vector, dtype=np.float64))
    except np.linalg.LinAlgError:
        return None
    return tuple(float(value) for value in coeffs)


def _apply_layer_mask(src: Image.Image, layer: dict[str, Any]) -> Image.Image:
    out = src.copy()
    mask_src = layer.get("layerMaskSrc")
    if not mask_src:
        return out
    try:
        layer_mask = _load_layer_image(str(mask_src)).convert("L")
        if layer_mask.size != out.size:
            layer_mask = layer_mask.resize(out.size, Image.Resampling.BILINEAR)
        alpha = ImageChops.multiply(out.getchannel("A"), layer_mask)
        out.putalpha(alpha)
    except Exception as exc:
        print(f"[Image Compositor] missing layer mask {mask_src}: {exc}")
    return out


def _apply_layer_effects(src: Image.Image, layer: dict[str, Any]) -> Image.Image:
    src = _apply_layer_mask(src, layer)
    brush_blur = float(layer.get("brushBlur", 0.0) or 0.0) if layer.get("emptyPaintLayer") else 0.0
    blur = float(layer.get("blur", 0.0) or 0.0) + max(0.0, brush_blur)
    if blur > 0:
        src = src.filter(ImageFilter.GaussianBlur(radius=max(0.0, blur)))

    brush_opacity = float(layer.get("brushOpacity", 1.0) or 0.0) if layer.get("emptyPaintLayer") else 1.0
    opacity = max(0.0, min(1.0, float(layer.get("opacity", 1.0)))) * max(0.0, min(1.0, brush_opacity))
    if opacity < 1.0:
        alpha = src.getchannel("A").point(lambda p: int(p * opacity))
        src.putalpha(alpha)
    return src


def _render_perspective_layer_to_doc(
    layer: dict[str, Any],
    image: Image.Image,
    doc_w: int,
    doc_h: int,
) -> tuple[Image.Image, Image.Image] | None:
    points = _perspective_points(layer)
    if not points:
        return None

    src = _apply_layer_effects(image, layer)
    source_bounds = _perspective_source_bounds(layer, src.width, src.height)
    if source_bounds != (0, 0, src.width, src.height):
        src = src.crop(source_bounds)
    source_points = [
        (0.0, 0.0),
        (float(src.width), 0.0),
        (float(src.width), float(src.height)),
        (0.0, float(src.height)),
    ]
    coeffs = _perspective_coefficients(points, source_points)
    if coeffs is None:
        return None

    try:
        layer_canvas = src.transform(
            (doc_w, doc_h),
            Image.Transform.PERSPECTIVE,
            coeffs,
            Image.Resampling.BICUBIC,
            fillcolor=(0, 0, 0, 0),
        )
    except TypeError:
        layer_canvas = src.transform((doc_w, doc_h), Image.Transform.PERSPECTIVE, coeffs, Image.Resampling.BICUBIC)
    return layer_canvas, layer_canvas.getchannel("A")


def _render_layer_to_doc(layer: dict[str, Any], image: Image.Image, doc_w: int, doc_h: int) -> tuple[Image.Image, Image.Image]:
    perspective = _render_perspective_layer_to_doc(layer, image, doc_w, doc_h)
    if perspective is not None:
        return perspective

    brush_opacity = float(layer.get("brushOpacity", 1.0) or 0.0) if layer.get("emptyPaintLayer") else 1.0
    opacity = max(0.0, min(1.0, float(layer.get("opacity", 1.0)))) * max(0.0, min(1.0, brush_opacity))
    scale_x = float(layer.get("scaleX", 1.0) or 1.0)
    scale_y = float(layer.get("scaleY", 1.0) or 1.0)
    if layer.get("flippedX"):
        scale_x *= -1.0
    if layer.get("flippedY"):
        scale_y *= -1.0

    src = _apply_layer_mask(image, layer)
    if scale_x < 0:
        src = ImageOps.mirror(src)
    if scale_y < 0:
        src = ImageOps.flip(src)

    new_w = max(1, int(round(src.width * abs(scale_x))))
    new_h = max(1, int(round(src.height * abs(scale_y))))
    src = src.resize((new_w, new_h), Image.Resampling.LANCZOS)

    brush_blur = float(layer.get("brushBlur", 0.0) or 0.0) if layer.get("emptyPaintLayer") else 0.0
    blur = float(layer.get("blur", 0.0) or 0.0) + max(0.0, brush_blur)
    if blur > 0:
        src = src.filter(ImageFilter.GaussianBlur(radius=max(0.0, blur)))

    if opacity < 1.0:
        alpha = src.getchannel("A").point(lambda p: int(p * opacity))
        src.putalpha(alpha)

    rotation = float(layer.get("rotation", 0.0) or 0.0)
    if abs(rotation) > 0.001:
        src = src.rotate(-rotation, resample=Image.Resampling.BICUBIC, expand=True)

    cx = float(layer.get("cx", doc_w / 2.0))
    cy = float(layer.get("cy", doc_h / 2.0))
    x = int(round(cx - src.width / 2.0))
    y = int(round(cy - src.height / 2.0))

    layer_canvas = Image.new("RGBA", (doc_w, doc_h), (0, 0, 0, 0))
    layer_canvas.alpha_composite(src, (x, y))
    mask = layer_canvas.getchannel("A")
    return layer_canvas, mask


def _render_project(meta: dict[str, Any]) -> tuple[Image.Image, torch.Tensor, Image.Image, Image.Image]:
    doc_w = int(meta.get("doc_w") or meta.get("width") or 1024)
    doc_h = int(meta.get("doc_h") or meta.get("height") or 1024)
    doc_w = max(16, min(8192, doc_w))
    doc_h = max(16, min(8192, doc_h))
    bg_rgb = _hex_to_rgb(meta.get("background", "#000000"), (0, 0, 0))
    bg_alpha = 255 if meta.get("backgroundEnabled", True) else 0
    base = Image.new("RGBA", (doc_w, doc_h), (*bg_rgb, bg_alpha))
    object_canvas = Image.new("RGBA", (doc_w, doc_h), (0, 0, 0, 0))
    has_object = False
    combined_mask = Image.new("L", (doc_w, doc_h), 0)
    layers = [layer for layer in meta.get("layers", []) if isinstance(layer, dict)]
    # Mask generation is strictly a view-state operation: a hidden layer must
    # never revive an old brush/shape asset through the legacy fallback.
    # Geometry is rendered into the document-sized canvas below, so anything
    # beyond the document bounds is clipped before it reaches output.
    rendered_layer_masks: list[Image.Image | None] = [None] * len(layers)
    # Explicit brush and shape edits must take precedence over the legacy
    # object's-alpha fallback.  Otherwise an old, unrelated image layer can
    # unexpectedly become part of an inpaint mask after the project is edited.
    authored_masks: list[Image.Image] = []
    mask_layer_indices: list[int] = []
    save_only_mask = bool(meta.get("saveOnlyMask", False))
    save_visible_mask = bool(meta.get("saveVisibleMask", True))

    for index, layer in enumerate(layers):
        if layer.get("visible") is False:
            continue
        filename = layer.get("src")
        if not filename:
            continue
        try:
            image = _load_layer_image(filename)
        except Exception as exc:
            print(f"[Image Compositor] missing layer {filename}: {exc}")
            continue

        layer_canvas, mask = _render_layer_to_doc(layer, image, doc_w, doc_h)
        if mask.getbbox() is None:
            continue
        rendered_layer_masks[index] = mask

        # Legacy projects omitted isBackground, so their first layer remains a
        # backing plate. New projects may explicitly turn that layer into an
        # object (for example after background removal).
        is_background = bool(layer.get("isBackground", index == 0))
        is_object_layer = not is_background
        include_in_mask = is_object_layer
        if layer.get("includeInMask") is False:
            include_in_mask = False
        if not (save_only_mask and is_object_layer):
            base = _paste_blended(base, layer_canvas, layer.get("blendMode", "Normal"))
        if is_object_layer:
            if has_object:
                object_canvas = _paste_blended(object_canvas, layer_canvas, layer.get("blendMode", "Normal"))
            else:
                object_canvas = Image.alpha_composite(object_canvas, layer_canvas)
                has_object = True
        if include_in_mask:
            mask_layer_indices.append(index)
        shape_mask_src = layer.get("shapeMaskSrc") if include_in_mask else None
        if shape_mask_src:
            # Contour-mode shapes keep the reference pixels visible inside
            # their border. Their saved companion PNG is the filled region
            # that must be sent as the actual inpaint mask.
            try:
                shape_mask_image = _load_layer_image(shape_mask_src)
                _, shape_mask = _render_layer_to_doc(layer, shape_mask_image, doc_w, doc_h)
                if shape_mask.getbbox() is not None:
                    authored_masks.append(shape_mask)
            except Exception as exc:
                print(f"[Multinode Compositor] missing shape mask {shape_mask_src}: {exc}")
        elif include_in_mask and isinstance(layer.get("shapeLayer"), dict):
            # Backward compatibility for saved solid-fill shapes created
            # before separate shape masks were introduced.
            authored_masks.append(mask)

        # A brush mask is part of its visible object layer.  Never revive a
        # stale saved asset after that layer has been removed from the mask.
        brush_mask_src = layer.get("brushMaskSrc") if include_in_mask else None
        if brush_mask_src:
            try:
                brush_mask_image = _load_layer_image(brush_mask_src)
                _, brush_mask = _render_layer_to_doc(layer, brush_mask_image, doc_w, doc_h)
                if brush_mask.getbbox() is not None:
                    authored_masks.append(brush_mask)
            except Exception as exc:
                print(f"[Image Compositor] missing brush mask {brush_mask_src}: {exc}")

    if authored_masks:
        for authored_mask in authored_masks:
            if authored_mask.getbbox() is not None:
                combined_mask = ImageChops.lighter(combined_mask, authored_mask)
    else:
        # The automatic A mode follows the visible composition: every
        # participating object contributes only its uncovered pixels.
        for layer_index in mask_layer_indices:
            layer_mask = rendered_layer_masks[layer_index]
            if layer_mask is None:
                continue
            occluder_mask = Image.new("L", (doc_w, doc_h), 0)
            for upper_mask in rendered_layer_masks[layer_index + 1:]:
                if upper_mask is not None:
                    occluder_mask = ImageChops.lighter(occluder_mask, upper_mask)
            combined_mask = ImageChops.lighter(combined_mask, ImageChops.subtract(layer_mask, occluder_mask))

    manual_mask_src = str(meta.get("manualMaskSrc") or "").strip()
    if manual_mask_src and meta.get("manualMaskMode") == "additive":
        try:
            manual_mask_image = _load_layer_image(manual_mask_src).convert("RGBA")
            manual_mask = ImageChops.multiply(manual_mask_image.convert("L"), manual_mask_image.getchannel("A"))
            if manual_mask.size != (doc_w, doc_h):
                manual_mask = manual_mask.resize((doc_w, doc_h), Image.Resampling.LANCZOS)
            combined_mask = ImageChops.lighter(combined_mask, manual_mask)
        except Exception as exc:
            print(f"[Image Compositor] missing manual mask {manual_mask_src}: {exc}")

    reference_base = base.copy()
    if save_visible_mask and combined_mask.getbbox() is not None:
        visible_mask = Image.new("RGBA", (doc_w, doc_h), (255, 255, 255, 255))
        base = Image.composite(visible_mask, base, combined_mask)

    mask_arr = np.asarray(combined_mask, dtype=np.float32) / 255.0
    mask_tensor = torch.from_numpy(mask_arr[None, ...].astype(np.float32)).contiguous().cpu()
    return base, mask_tensor, object_canvas, reference_base


def process_compositor_mask(mask: torch.Tensor, expand: int = 0, blur: int = 0, invert: bool = False) -> torch.Tensor:
    if mask is None:
        return mask
    arr = mask.detach().cpu().float()
    if arr.ndim == 3:
        arr2 = arr[0].numpy()
    elif arr.ndim == 2:
        arr2 = arr.numpy()
    else:
        return mask
    img = Image.fromarray((np.clip(arr2, 0.0, 1.0) * 255.0).astype(np.uint8), "L")
    if invert:
        img = ImageOps.invert(img)
    expand_px = max(0, int(expand or 0))
    if expand_px > 0:
        # OpenCV performs the same rectangular max operation as MaxFilter, but
        # remains responsive for Compose's large default expansion values.
        kernel_size = expand_px * 2 + 1
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (kernel_size, kernel_size))
        img = Image.fromarray(cv2.dilate(np.asarray(img), kernel), "L")
    blur_px = max(0, int(blur or 0))
    if blur_px > 0:
        img = img.filter(ImageFilter.GaussianBlur(radius=blur_px))
    out = np.asarray(img, dtype=np.float32) / 255.0
    return torch.from_numpy(out[None, ...].astype(np.float32)).contiguous().cpu()


def _mask_tensor_to_image(mask: torch.Tensor) -> Image.Image:
    arr = mask.detach().cpu().float()
    if arr.ndim == 3:
        arr = arr[0]
    return Image.fromarray((np.clip(arr.numpy(), 0.0, 1.0) * 255.0).astype(np.uint8), "L")


def _image_tensor_to_image(image: torch.Tensor) -> Image.Image:
    arr = image.detach().cpu().float()
    if arr.ndim == 4:
        arr = arr[0]
    return Image.fromarray((np.clip(arr.numpy(), 0.0, 1.0) * 255.0).astype(np.uint8), "RGB")


def _crop_output_size(meta: dict[str, Any]) -> int | None:
    value = str(meta.get("cropOutputSize") or "original").strip().lower()
    if value == "original":
        return None
    try:
        size = int(value)
    except (TypeError, ValueError):
        return None
    return size if size in _CROP_OUTPUT_SIZE_OPTIONS else None


def _output_dimensions(width: int, height: int, output_size: int | None) -> tuple[int, int]:
    if output_size is None or max(width, height) == output_size:
        return width, height
    if width >= height:
        return output_size, max(1, int(round(height * output_size / width)))
    return max(1, int(round(width * output_size / height))), output_size


def _resize_compositor_outputs(
    image: Image.Image,
    reference: Image.Image,
    masks: torch.Tensor,
    output_size: int | None,
) -> tuple[Image.Image, Image.Image, torch.Tensor]:
    output_dimensions = _output_dimensions(*image.size, output_size)
    if output_dimensions == image.size:
        return image, reference, masks

    image = image.resize(output_dimensions, Image.Resampling.LANCZOS)
    reference = reference.resize(output_dimensions, Image.Resampling.LANCZOS)
    mask_array = masks[0].detach().to(dtype=torch.float32, device="cpu").numpy()
    mask = Image.fromarray((np.clip(mask_array, 0.0, 1.0) * 255.0).astype(np.uint8), "L")
    mask = mask.resize(output_dimensions, Image.Resampling.BILINEAR)
    resized_masks = torch.from_numpy(np.asarray(mask, dtype=np.float32)[None, ...] / 255.0).contiguous()
    return image, reference, resized_masks


def _has_brush_stroke(meta: dict[str, Any]) -> bool:
    """Whether Compos has a user-authored paint or shape edit.

    The public socket is intentionally kept as the existing ``has`` / bridge
    ``compositor_has_brush`` output for workflow compatibility.  Filled
    rectangle and line layers are equivalent user edits for this flag.

    A manual mask edit deliberately does not count.  It stays additive for
    the exported mask, but it retouches the object selection instead of
    asking for a mode switch: while it flipped this flag, one old stroke on
    the mask kept Compose on the paint branch forever, cropping to the mask
    context and squeezing the result into the square crop resolution rather
    than generating the whole frame.
    """
    layers = meta.get("layers") if isinstance(meta, dict) else None
    if not isinstance(layers, list):
        return False
    for index, layer in enumerate(layers):
        if not isinstance(layer, dict) or layer.get("visible") is False:
            continue
        shape = layer.get("shapeLayer")
        shape_items = shape.get("items") if isinstance(shape, dict) and isinstance(shape.get("items"), list) else [shape]
        if layer.get("includeInMask") is not False:
            for shape_item in shape_items:
                if (
                    isinstance(shape_item, dict)
                    and str(shape_item.get("type") or "").strip().lower() in {"rectangle", "line"}
                    and isinstance(shape_item.get("points"), list)
                    and len(shape_item["points"]) >= 2
                ):
                    return True
        is_object_layer = not bool(layer.get("isBackground", index == 0))
        if not is_object_layer or layer.get("includeInMask") is False:
            continue
        filename = str(layer.get("brushMaskSrc") or "").strip()
        if not filename:
            continue
        try:
            if _load_layer_image(filename).getchannel("A").getbbox() is not None:
                return True
        except Exception as exc:
            print(f"[Image Compositor] missing brush mask {filename}: {exc}")
    return False


async def _api_font(request: web.Request) -> web.Response:
    filename = request.match_info.get("filename", "")
    extension = os.path.splitext(filename)[1].lower()
    if extension not in _FONT_MIME_TYPES:
        return web.Response(status=404)
    try:
        personal = user_assets.library(folder_paths.get_user_directory(), "fonts")
        for directory in (personal, Path(_FONT_DIR)):
            path = user_assets.child(directory, filename)
            if path.is_file():
                return web.FileResponse(path, headers={"Content-Type": _FONT_MIME_TYPES[extension], "Cache-Control": "no-cache"})
    except (ValueError, OSError):
        pass
    return web.Response(status=404)


async def _api_fonts(_: web.Request) -> web.Response:
    personal = user_assets.library(folder_paths.get_user_directory(), "fonts")
    files = {p.name for directory in (Path(_FONT_DIR), personal) if directory.is_dir()
             for p in directory.iterdir() if p.suffix.lower() in _FONT_MIME_TYPES and p.is_file() and p.resolve() == p}
    return web.json_response({"status": "ok", "fonts": sorted(files, key=str.casefold)})


async def _api_open_fonts_folder(_: web.Request) -> web.Response:
    try:
        directory = user_assets.library(folder_paths.get_user_directory(), "fonts")
        directory.mkdir(parents=True, exist_ok=True)
        await asyncio.to_thread(_reveal_in_file_manager, str(directory))
        return web.json_response({"status": "ok", "path": str(directory)})
    except Exception as exc:  # noqa: BLE001
        return web.json_response({"status": "error", "message": str(exc)}, status=400)


async def _api_info(_: web.Request) -> web.Response:
    # Walks every registered model root; never inline on the loop.
    selected = await asyncio.to_thread(_select_background_model)
    return web.json_response(
        {
            "status": "ok",
            "model": selected["name"],
            "modelExists": os.path.exists(selected["path"]),
            "models": await asyncio.to_thread(_public_background_models),
            "subfolder": _SUBFOLDER,
        }
    )


async def _api_bg_models(_: web.Request) -> web.Response:
    # Walks every registered model root; never inline on the loop.
    selected = await asyncio.to_thread(_select_background_model)
    models = await asyncio.to_thread(_public_background_models)
    if not any(model.get("name") == selected["name"] for model in models):
        models.insert(0, {
            "name": selected["name"],
            "label": selected["label"],
            "exists": os.path.exists(selected["path"]),
        })
    return web.json_response(
        {
            "status": "ok",
            "models": models,
            "default": selected["name"],
        }
    )


async def _api_segment_models(_: web.Request) -> web.Response:
    models = await asyncio.to_thread(_segmentation_models)
    return web.json_response(
        {
            "status": "ok",
            "models": models,
        }
    )


async def _api_upload_layer(request: web.Request) -> web.Response:
    try:
        if request.content_type.startswith("multipart/"):
            reader = await request.multipart()
            layer_id = "layer"
            image_bytes = None
            async for part in reader:
                if part.name == "layer_id":
                    layer_id = (await part.text()) or "layer"
                elif part.name == "image":
                    image_bytes = await part.read(decode=False)
            if not image_bytes:
                raise ValueError("missing image")
            # Decoding and re-encoding a full-size layer PNG is slow enough to
            # stall the loop that also serves the sampler socket, and Compose
            # uploads on every committed edit.
            filename = await asyncio.to_thread(
                lambda: _save_uploaded_image(Image.open(io.BytesIO(image_bytes)), layer_id)
            )
        else:
            data = await request.json()
            raw = data.get("image", "")
            layer_id = data.get("layer_id") or "layer"
            filename = await asyncio.to_thread(
                lambda: _save_uploaded_image(_decode_data_url(raw), layer_id)
            )
        return web.json_response({"status": "ok", "filename": filename, "subfolder": _SUBFOLDER})
    except Exception as exc:
        return web.json_response({"status": "error", "message": str(exc)}, status=400)


async def _api_segment(request: web.Request) -> web.Response:
    try:
        data = await request.json()
        raw = data.get("image", "")
        model_name = str(data.get("model") or "")
        positive = data.get("positive") or []
        negative = data.get("negative") or []
        if not isinstance(positive, list) or not isinstance(negative, list):
            raise ValueError("invalid point list")
        refine = int(data.get("refine_iterations") or 2)

        def run() -> tuple[str, str, str]:
            # Base64 decode and PNG encode of a full-size image belong in the
            # worker too, not only the model call between them.
            image = _decode_data_url(raw)
            selected = _native_sam_selection(model_name)
            foreground, mask = _run_segmentation(image, selected, positive, negative, refine)
            return _image_to_data_url(foreground), _image_to_data_url(mask), selected

        foreground_url, mask_url, selected = await asyncio.to_thread(run)
        return web.json_response(
            {
                "status": "ok",
                "model": selected,
                "image": foreground_url,
                "mask": mask_url,
            }
        )
    except Exception as exc:
        print(f"[Image Compositor] SAM segmentation error: {exc}")
        return web.json_response({"status": "error", "message": str(exc)}, status=500)


async def _api_remove_bg(request: web.Request) -> web.Response:
    try:
        data = await request.json()
        raw = data.get("image", "")
        requested_model = data.get("model")

        def run() -> tuple[str, str, str]:
            image = _decode_data_url(raw)
            mask, model_name = _run_birefnet(image, requested_model)
            foreground = image.convert("RGBA")
            foreground.putalpha(mask)
            return model_name, _image_to_data_url(foreground), _image_to_data_url(mask)

        model_name, foreground_url, mask_url = await asyncio.to_thread(run)
        return web.json_response(
            {
                "status": "ok",
                "model": model_name,
                "image": foreground_url,
                "mask": mask_url,
            }
        )
    except Exception as exc:
        print(f"[Image Compositor] remove_bg error: {exc}")
        return web.json_response({"status": "error", "message": str(exc)}, status=500)


async def _api_mask_preview(request: web.Request) -> web.Response:
    try:
        data = await request.json()
        project_json = data.get("project_json", "{}")
        expand = int(data.get("expand") or 0)
        blur = int(data.get("blur") or 0)
        invert = bool(data.get("invert"))
        include_source = bool(data.get("include_source", True))

        def run() -> dict[str, str]:
            _image, processed, reference, _has_brush = render_processed_compositor(
                project_json, expand, blur, invert
            )
            rendered = _image_tensor_to_image(reference)
            mask_img = _mask_tensor_to_image(processed)
            overlay = Image.new("RGBA", rendered.size, (127, 201, 138, 0))
            overlay.putalpha(mask_img.point(lambda p: int(p * 0.5)))
            preview = Image.alpha_composite(rendered.convert("RGBA"), overlay)
            result = {"status": "ok", "image": _image_to_data_url(preview)}
            if include_source:
                result["source"] = _image_to_data_url(rendered)
            return result

        return web.json_response(await asyncio.to_thread(run))
    except Exception as exc:
        print(f"[Image Compositor] mask preview error: {exc}")
        return web.json_response({"status": "error", "message": str(exc)}, status=500)


async def _api_save_to_disk(request: web.Request) -> web.Response:
    try:
        data = await request.json()
        raw = data.get("image", "")
        image_format = data.get("format") or data.get("image_format") or "PNG"
        label = data.get("name") or data.get("layer_id") or "image"
        mode = data.get("mode") or "compose"
        subfolder = _output_subfolder(mode, image_format)
        filename = await asyncio.to_thread(
            lambda: _save_output_image(_decode_data_url(raw), label, image_format, mode)
        )
        try:
            from app.assets.scanner import seed_assets

            seed_assets(("output",))
        except Exception as seed_exc:
            print(f"[Image Compositor] asset seed after disk save failed: {seed_exc}")
        return web.json_response(
            {
                "status": "ok",
                "filename": filename,
                "subfolder": subfolder,
                "type": "output",
            }
        )
    except Exception as exc:
        return web.json_response({"status": "error", "message": str(exc)}, status=400)


async def _api_open_output_folder(request: web.Request) -> web.Response:
    try:
        data = await request.json()
        # Save and Open folder must resolve the same installation-relative path.
        target_dir = os.path.realpath(_output_subdir(data.get("mode") or "compose", data.get("format") or "PNG"))

        filename = os.path.basename(str(data.get("filename") or ""))
        target_file = os.path.realpath(os.path.join(target_dir, filename)) if filename else ""
        opened = await asyncio.to_thread(_reveal_in_file_manager, target_dir, target_file)
        return web.json_response({"status": "ok", "path": opened})
    except Exception as exc:
        return web.json_response({"status": "error", "message": str(exc)}, status=400)


# Register once. Guarded so a package re-import never double-registers these
# aiohttp routes (which would raise). Mirrors the Room 3D and main Multinode
# route guards.
if not getattr(PromptServer.instance, "_rms_multinode_compositor_routes", False):
    PromptServer.instance._rms_multinode_compositor_routes = True
    _routes = PromptServer.instance.routes
    _routes.get("/multinode_compositor/assets/fonts/{filename}")(_api_font)
    _routes.get("/multinode_compositor/fonts")(_api_fonts)
    _routes.post("/multinode_compositor/open_fonts_folder")(_api_open_fonts_folder)
    _routes.get("/multinode_compositor/info")(_api_info)
    _routes.get("/multinode_compositor/bg_models")(_api_bg_models)
    _routes.get("/multinode_compositor/segment_models")(_api_segment_models)
    _routes.post("/multinode_compositor/upload_layer")(_api_upload_layer)
    _routes.post("/multinode_compositor/segment")(_api_segment)
    _routes.post("/multinode_compositor/remove_bg")(_api_remove_bg)
    _routes.post("/multinode_compositor/mask_preview")(_api_mask_preview)
    _routes.post("/multinode_compositor/save_to_disk")(_api_save_to_disk)
    _routes.post("/multinode_compositor/open_output_folder")(_api_open_output_folder)

_OWNING_PACKAGE = "custom_nodes.RMS_Multinode"


class _RMSNodeMeta(type):
    def __setattr__(cls, name, value):
        if name == "RELATIVE_PYTHON_MODULE":
            value = _OWNING_PACKAGE
        super().__setattr__(name, value)


class MultinodeCompositorNode(metaclass=_RMSNodeMeta):
    RELATIVE_PYTHON_MODULE = _OWNING_PACKAGE
    AUTHOR = "RMS"
    CATEGORY = "RMS/Image"
    RETURN_TYPES = ("IMAGE", "MASK", "IMAGE", "BOOLEAN")
    RETURN_NAMES = ("image", "masks", "reference", "has")
    FUNCTION = "execute"
    DESCRIPTION = "Layer-based RMS image compositor with BiRefNet background removal"

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "project_json": ("STRING", {"default": "{}", "multiline": True}),
            },
        }

    @classmethod
    def IS_CHANGED(cls, project_json="{}", **kwargs):
        try:
            if isinstance(project_json, dict):
                project_json = project_json.get("project_json", "{}")
            return hashlib.sha1(str(project_json or "{}").encode("utf-8", "ignore")).hexdigest()
        except Exception:
            return str(time.time())

    def execute(self, project_json="{}", **kwargs):
        try:
            if isinstance(project_json, dict):
                project_json = project_json.get("project_json", "{}")
            meta = json.loads(project_json) if project_json else {}
        except Exception as exc:
            print(f"[Image Compositor] bad project json: {exc}")
            meta = {}

        if not meta or not meta.get("layers"):
            image = torch.zeros((1, 512, 512, 3), dtype=torch.float32)
            masks = torch.zeros((1, 512, 512), dtype=torch.float32)
            reference = torch.zeros((1, 512, 512, 3), dtype=torch.float32)
            return image, masks, reference, False
        try:
            rendered, masks, _rendered_object, reference_rendered = _render_project(meta)
            bg = Image.new("RGBA", rendered.size, (*_hex_to_rgb(meta.get("background", "#000000")), 255))
            rgb = Image.alpha_composite(bg, rendered).convert("RGB")
            reference_rgb = Image.alpha_composite(bg, reference_rendered).convert("RGB")
            rgb, reference_rgb, masks = _resize_compositor_outputs(
                rgb,
                reference_rgb,
                masks,
                _crop_output_size(meta),
            )
            arr = np.asarray(rgb, dtype=np.float32) / 255.0
            image = torch.from_numpy(arr)[None,]
            reference = torch.from_numpy(np.asarray(reference_rgb, dtype=np.float32) / 255.0)[None,]
            has_brush_stroke = _has_brush_stroke(meta)
            return image, masks, reference, has_brush_stroke
        except Exception as exc:
            print(f"[Image Compositor] execute error: {exc}")
            doc_w = int(meta.get("doc_w") or 512)
            doc_h = int(meta.get("doc_h") or 512)
            image = torch.zeros((1, doc_h, doc_w, 3), dtype=torch.float32)
            masks = torch.zeros((1, doc_h, doc_w), dtype=torch.float32)
            reference = torch.zeros((1, doc_h, doc_w, 3), dtype=torch.float32)
            return image, masks, reference, False


def render_processed_compositor(
    project_json: Any = "{}",
    mask_expand: int = 0,
    mask_blend: int = 0,
    mask_invert: bool = False,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, bool]:
    """Render the exact image and processed mask consumed by Compose."""
    raw_project = project_json.get("project_json", "{}") if isinstance(project_json, dict) else project_json
    # Validate before the render cache: a deleted asset must not be hidden by a
    # previous cached render, and a partial project must not silently become black.
    meta = json.loads(raw_project or "{}")
    if not isinstance(meta, dict):
        raise ValueError("Compositor project must be a JSON object")
    _validate_project_assets(meta)
    cache_key = hashlib.sha1(str(raw_project or "{}").encode("utf-8", "ignore")).hexdigest()
    with _COMPOSITOR_RENDER_LOCK:
        cached = _COMPOSITOR_RENDER_CACHE.get("value") if _COMPOSITOR_RENDER_CACHE.get("key") == cache_key else None
        if cached is None:
            cached = MultinodeCompositorNode().execute(project_json=project_json)
            image_pixels = int(cached[0].shape[1]) * int(cached[0].shape[2])
            if image_pixels <= _COMPOSITOR_RENDER_CACHE_MAX_PIXELS:
                _COMPOSITOR_RENDER_CACHE["key"] = cache_key
                _COMPOSITOR_RENDER_CACHE["value"] = cached
        image, mask, reference, has_brush_stroke = cached
    return (
        image,
        process_compositor_mask(mask, mask_expand, mask_blend, mask_invert),
        reference,
        bool(has_brush_stroke),
    )


def _validate_project_assets(meta: dict[str, Any]) -> None:
    """Require only assets consumed by visible layers and their active masks."""
    filenames = set()
    for index, layer in enumerate(meta.get("layers", [])):
        if not isinstance(layer, dict) or layer.get("visible") is False or not layer.get("src"):
            continue
        filenames.add(str(layer["src"]))
        if layer.get("layerMaskSrc"):
            filenames.add(str(layer["layerMaskSrc"]))
        participates = not bool(layer.get("isBackground", index == 0)) and layer.get("includeInMask") is not False
        if participates:
            for key in ("shapeMaskSrc", "brushMaskSrc"):
                if layer.get(key):
                    filenames.add(str(layer[key]))
    if meta.get("manualMaskMode") == "additive" and meta.get("manualMaskSrc"):
        filenames.add(str(meta["manualMaskSrc"]))
    missing = sorted(name for name in filenames if not os.path.isfile(_file_in_input(name)))
    if missing:
        raise FileNotFoundError(
            "Compositor assets are missing from input/multinode_compositor: "
            + ", ".join(missing)
            + ". Restore the files or remove the affected layers before generating."
        )


NODE_CLASS_MAPPINGS = {
    "MultinodeCompositor": MultinodeCompositorNode,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "MultinodeCompositor": "Multinode Compositor (internal)",
}
