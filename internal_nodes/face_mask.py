"""FaceSwap preparation. Detection runs before queuing the generation graph."""
from __future__ import annotations

import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import tempfile
import threading

import numpy as np
from PIL import Image, ImageOps
import torch

from ._scene import resolve_input_asset

_LOCK = threading.Lock()
DEFAULT_DETECTOR = "YOLOv8-M Face — Balanced"
DEFAULT_PARSER = "SegFace Swin-B LaPa 512 — Face Detail"


def prepare_face_mask(image_file, detector=DEFAULT_DETECTOR, parser=DEFAULT_PARSER, blur=10):
    import folder_paths
    from .face_parsing import detect_head_mask, validate_models

    root = folder_paths.get_input_directory()
    path = resolve_input_asset(root, image_file)
    if path is None:
        raise ValueError("FaceSwap: source image is missing; upload it again")
    validate_models(detector, parser)
    blur = max(0, min(64, int(blur)))
    raw = Path(path).read_bytes()
    signature = hashlib.sha256(raw + json.dumps(["head-center-v1", detector, parser, blur]).encode()).hexdigest()
    relative = f"RMS/multinode/faceswap/mask_{signature}.png"
    target = Path(root) / relative
    # Serialize inference and atomic cache publication; simultaneous requests for
    # the same image must never observe a partially written PNG.
    with _LOCK:
        if target.is_file():
            with Image.open(target) as cached:
                return {"mask_file": relative, "signature": signature,
                        "has_mask": bool(np.any(np.asarray(cached.getchannel("A")) > 16))}
        with Image.open(BytesIO(raw)) as source:
            pil = ImageOps.exif_transpose(source).convert("RGB")
        image = torch.from_numpy(np.array(pil, dtype=np.float32) / 255).unsqueeze(0)
        with torch.inference_mode():
            masks = detect_head_mask(
                image, detector, parser, blur,
                device="cuda" if torch.cuda.is_available() else "cpu",
            )
        mask = masks[0].detach().cpu().float().clamp(0, 1).numpy()
        if mask.shape != (pil.height, pil.width) or not np.isfinite(mask).all():
            raise ValueError("FaceSwap: detector returned an invalid mask")
        rgba = np.empty((*mask.shape, 4), dtype=np.uint8)
        rgba[..., :3] = (127, 201, 138)
        rgba[..., 3] = np.rint(mask * 255).astype(np.uint8)
        target.parent.mkdir(parents=True, exist_ok=True)
        fd, temporary = tempfile.mkstemp(suffix=".png", dir=target.parent)
        try:
            with os.fdopen(fd, "wb") as stream:
                Image.fromarray(rgba).save(stream, format="PNG")
            os.replace(temporary, target)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
        return {"mask_file": relative, "signature": signature, "has_mask": bool(np.any(rgba[..., 3] > 16))}
