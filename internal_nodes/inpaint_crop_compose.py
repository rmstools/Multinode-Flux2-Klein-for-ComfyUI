"""RMS crop V2 with edge-aware context and the original STITCHER contract."""
from __future__ import annotations

import math
from typing import Any

import cv2
import numpy as np
import torch
import torch.nn.functional as F

from .inpaint_crop_stitch import _gaussian_blur, _expand_mask, _close_open_contours


_RESAMPLE_MODES = ("nearest", "bilinear", "bicubic")
_PADDING_OPTIONS = ("0", "8", "16", "32", "64", "128", "256", "512")


def _mode_value(use_paint_settings: bool, external_value: Any, paint_value: Any) -> Any:
    if use_paint_settings or external_value is None:
        return paint_value
    return external_value


def _interpolation_mode(value: str) -> str:
    return str(value or "bilinear").lower() if str(value or "").lower() in _RESAMPLE_MODES else "bilinear"


def _resize_image(image: torch.Tensor, width: int, height: int, algorithm: str) -> torch.Tensor:
    if image.shape[1:3] == (height, width):
        return image
    mode = _interpolation_mode(algorithm)
    kwargs = {"size": (height, width), "mode": mode}
    if mode != "nearest":
        kwargs["align_corners"] = False
    return F.interpolate(image.movedim(-1, 1), **kwargs).movedim(1, -1)


def _resize_mask(mask: torch.Tensor, width: int, height: int, algorithm: str) -> torch.Tensor:
    if mask.shape[-2:] == (height, width):
        return mask
    mode = _interpolation_mode(algorithm)
    kwargs = {"size": (height, width), "mode": mode}
    if mode != "nearest":
        kwargs["align_corners"] = False
    return F.interpolate(mask.unsqueeze(1), **kwargs).squeeze(1)


def _fill_holes(mask: torch.Tensor) -> torch.Tensor:
    """Fill enclosed holes without quantising an existing soft mask edge."""
    values: list[torch.Tensor] = []
    for sample in mask.detach().to("cpu"):
        original = sample.numpy()
        binary = (original > 0.5).astype(np.uint8)
        padded = np.zeros((binary.shape[0] + 2, binary.shape[1] + 2), dtype=np.uint8)
        padded[1:-1, 1:-1] = binary
        cv2.floodFill(padded, None, (0, 0), 1)
        exterior = padded[1:-1, 1:-1].astype(bool)
        # ``binary`` is only a topology aid for finding enclosed holes.  Using
        # it as the return value turns every existing alpha value above 0.5 into
        # 1.0, which makes a soft edge visibly hard.  Write solid white only to
        # newly discovered holes and keep every original mask value untouched.
        holes = np.logical_and(~exterior, ~binary.astype(bool))
        filled = np.where(holes, 1.0, original).astype(np.float32, copy=False)
        values.append(torch.from_numpy(filled))
    filled_tensor = torch.stack(values, dim=0).to(device=mask.device, dtype=mask.dtype)
    return torch.maximum(mask, filled_tensor)


def _target_device(image: torch.Tensor, device_mode: str) -> torch.device:
    if str(device_mode).lower().startswith("gpu") and torch.cuda.is_available():
        return torch.device("cuda")
    return image.device


def _normalise_mask(image: torch.Tensor, mask: torch.Tensor | None, device: torch.device) -> torch.Tensor:
    if mask is None:
        return torch.zeros((image.shape[0], image.shape[1], image.shape[2]), dtype=image.dtype, device=device)
    value = mask.detach().to(device=device, dtype=image.dtype)
    if value.ndim == 2:
        value = value.unsqueeze(0)
    if value.ndim != 3:
        raise ValueError(f"RMS Crop expects MASK [B,H,W], got {tuple(value.shape)}")
    if value.shape[0] == 1 and image.shape[0] > 1:
        value = value.expand(image.shape[0], -1, -1)
    if value.shape[0] != image.shape[0]:
        raise ValueError("RMS Crop image and mask batch sizes differ")
    if value.shape[-2:] != image.shape[1:3]:
        if torch.count_nonzero(value) == 0:
            return torch.zeros((image.shape[0], image.shape[1], image.shape[2]), dtype=image.dtype, device=device)
        raise ValueError("RMS Crop image and mask dimensions differ")
    return value.clamp(0.0, 1.0)


def _context_region(mask: torch.Tensor, target_w: int, target_h: int, context_factor: float,
                    edge_mask: torch.Tensor | None = None) -> tuple[int, int, int, int]:
    height, width = mask.shape[-2:]
    ys, xs = torch.where(mask > 0)
    if not len(xs):
        return 0, 0, width, height
    left, right = int(xs.min()), int(xs.max()) + 1
    top, bottom = int(ys.min()), int(ys.max()) + 1
    raw_w, raw_h = right - left, bottom - top
    factor = max(1.0, float(context_factor or 1.0))
    grow_x = int(round(raw_w * (factor - 1.0) / 2.0))
    grow_y = int(round(raw_h * (factor - 1.0) / 2.0))
    context_left = max(0, left - grow_x)
    context_top = max(0, top - grow_y)
    context_right = min(width, right + grow_x)
    context_bottom = min(height, bottom + grow_y)
    region_w = context_right - context_left
    region_h = context_bottom - context_top
    aspect = max(1, target_w) / max(1, target_h)
    if region_w / region_h < aspect:
        region_w = region_h * aspect
    else:
        region_h = region_w / aspect
    center_x = (context_left + context_right) / 2.0
    center_y = (context_top + context_bottom) / 2.0
    region_w = max(1, int(round(region_w)))
    region_h = max(1, int(round(region_h)))
    if region_w <= width:
        x = min(max(0, int(math.floor(center_x - region_w / 2.0))), width - region_w)
    else:
        x = -((region_w - width) // 2)
    if region_h <= height:
        y = min(max(0, int(math.floor(center_y - region_h / 2.0))), height - region_h)
    else:
        y = -((region_h - height) // 2)

    # Keep the existing context, then reserve space past actual mask contacts.
    # Overscan and blur must not turn a near-edge mask into an edge contact.
    contacts = mask if edge_mask is None else edge_mask
    margin = int(round(max(width, height) * 0.125 * min(1.0, (factor - 1.0) / 9.0)))
    if margin:
        touches_left = bool(torch.any(contacts[:, 0] > 0))
        touches_right = bool(torch.any(contacts[:, -1] > 0))
        touches_top = bool(torch.any(contacts[0, :] > 0))
        touches_bottom = bool(torch.any(contacts[-1, :] > 0))
        if touches_left or touches_right or touches_top or touches_bottom:
            x1, y1 = x + region_w, y + region_h
            x = min(x, -margin) if touches_left else x
            y = min(y, -margin) if touches_top else y
            x1 = max(x1, width + margin) if touches_right else x1
            y1 = max(y1, height + margin) if touches_bottom else y1
            needed_w, needed_h = x1 - x, y1 - y
            # Fit around the union, without shifting any requested border back
            # inside the image. Square targets therefore remain square.
            region_w, region_h = needed_w, needed_h
            if needed_w / needed_h < aspect:
                region_w = int(math.ceil(needed_h * aspect))
            else:
                region_h = int(math.ceil(needed_w / aspect))
            x -= (region_w - needed_w) // 2
            y -= (region_h - needed_h) // 2
    return (
        x,
        y,
        region_w,
        region_h,
    )


def _crop_with_edge_padding(
    image: torch.Tensor,
    mask: torch.Tensor,
    x: int,
    y: int,
    width: int,
    height: int,
) -> tuple[torch.Tensor, torch.Tensor, dict[str, int]]:
    """Extract a context crop, extending it with replicated edge pixels.

    The model receives white mask bands in those synthetic edge areas, exactly
    like the reference CropAndStitch node.  Stitching later uses only the
    source intersection recorded in ``bounds``.
    """
    source_h, source_w = image.shape[1:3]
    x0, y0 = max(0, x), max(0, y)
    x1, y1 = min(source_w, x + width), min(source_h, y + height)
    if x0 >= x1 or y0 >= y1:
        raise ValueError("RMS Crop context does not intersect the source image")

    left, top = x0 - x, y0 - y
    right, bottom = (x + width) - x1, (y + height) - y1
    padding = (left, right, top, bottom)
    image_part = image[:, y0:y1, x0:x1, :]
    crop = F.pad(image_part.movedim(-1, 1), padding, mode="replicate").movedim(1, -1)
    mask_part = mask[:, y0:y1, x0:x1]
    crop_mask = F.pad(mask_part.unsqueeze(1), padding, mode="constant", value=1.0).squeeze(1)
    return crop, crop_mask, {
        "source_x": x0,
        "source_y": y0,
        "source_width": x1 - x0,
        "source_height": y1 - y0,
        "crop_x": left,
        "crop_y": top,
    }


class RMSMultinodeComposeCrop:
    """Crop the masked context and emit an RMS stitch plan for a later decode."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "downscale_algorithm": (_RESAMPLE_MODES, {"default": "bilinear"}),
                "upscale_algorithm": (_RESAMPLE_MODES, {"default": "bicubic"}),
                "mask_fill_holes": ("BOOLEAN", {"default": True}),
                "mask_invert": ("BOOLEAN", {"default": False}),
                "mask_hipass_filter": ("FLOAT", {"default": 0.1, "min": 0.0, "max": 1.0, "step": 0.01}),
                "output_resize_to_target_size": ("BOOLEAN", {"default": True}),
                "output_target_width": ("INT", {"default": 1024, "min": 64, "max": 16384, "step": 1}),
                "output_target_height": ("INT", {"default": 1024, "min": 64, "max": 16384, "step": 1}),
                "output_padding": (_PADDING_OPTIONS, {"default": "0"}),
                "device_mode": (["cpu (compatible)", "gpu (much faster)"], {"default": "gpu (much faster)"}),
                "mask_close_open_contours": ("BOOLEAN", {"default": False}),
                # Extra model-only work area.  The original processed mask is
                # retained in the stitch plan, so this never expands the
                # visible final edit region.
            },
            "optional": {
                "mask": ("MASK",),
                "reference": ("IMAGE",),
                # Object-mode values stay as ordinary input sockets.  Their
                # existing field names preserve saved workflow links.
                "mask_expand_pixels": ("INT", {"forceInput": True}),
                "mask_blend_pixels": ("INT", {"forceInput": True}),
                "context_from_mask_extend_factor": ("FLOAT", {"forceInput": True}),
                "generation_overscan_pixels": ("INT", {"forceInput": True}),
                "use_paint_settings": ("BOOLEAN", {"forceInput": True}),
                # Paint values remain editable even while object inputs are
                # connected.  socketless keeps these as local controls only.
                "mask_expand": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1, "socketless": True}),
                "mask_blend": ("INT", {"default": 0, "min": 0, "max": 512, "step": 1, "socketless": True}),
                "context_area": ("FLOAT", {"default": 1.5, "min": 1.0, "max": 10.0, "step": 0.01, "socketless": True}),
                "generation_overscan": ("INT", {"default": 32, "min": 0, "max": 8192, "step": 1, "socketless": True}),
            },
        }

    RETURN_TYPES = ("STITCHER", "IMAGE", "MASK", "IMAGE")
    RETURN_NAMES = ("stitcher", "cropped_image", "cropped_mask", "cropped_reference")
    FUNCTION = "crop"
    CATEGORY = "RMS/Multinode/Internal"
    DESCRIPTION = "Edge-aware crop. Context 1–10 adds up to 12.5% of the source long edge beyond mask-touched borders. Pair with RMS Inpaint Stitch."

    def crop(self, image, downscale_algorithm="bilinear", upscale_algorithm="bicubic", mask_fill_holes=True,
             mask_expand_pixels=None, mask_invert=False, mask_blend_pixels=None, mask_hipass_filter=0.1,
             context_from_mask_extend_factor=None, output_resize_to_target_size=True,
             output_target_width=1024, output_target_height=1024, output_padding="0",
             device_mode="gpu (much faster)", mask_close_open_contours=False,
             generation_overscan_pixels=None, mask=None, reference=None, use_paint_settings=False,
             mask_expand=0, mask_blend=0, context_area=1.5, generation_overscan=0):
        if image.ndim != 4:
            raise ValueError(f"RMS Crop expects IMAGE [B,H,W,C], got {tuple(image.shape)}")
        mask_expand_pixels = _mode_value(use_paint_settings, mask_expand_pixels, mask_expand)
        mask_blend_pixels = _mode_value(use_paint_settings, mask_blend_pixels, mask_blend)
        context_from_mask_extend_factor = _mode_value(
            use_paint_settings,
            context_from_mask_extend_factor,
            context_area,
        )
        generation_overscan_pixels = _mode_value(
            use_paint_settings,
            generation_overscan_pixels,
            generation_overscan,
        )
        device = _target_device(image, device_mode)
        source = image.detach().to(device=device, dtype=torch.float32)
        if reference is None:
            reference_source = source
        else:
            reference_source = reference.detach().to(device=device, dtype=torch.float32)
            if reference_source.ndim != 4 or reference_source.shape != source.shape:
                raise ValueError("RMS Crop reference must match image batch size and dimensions")
        work_mask = _normalise_mask(source, mask, device)
        if mask_close_open_contours:
            work_mask = _close_open_contours(work_mask)
        if mask_fill_holes:
            work_mask = _fill_holes(work_mask)
        if mask_expand_pixels:
            work_mask = _expand_mask(work_mask, int(mask_expand_pixels))
        if mask_invert:
            work_mask = 1.0 - work_mask
        threshold = max(0.0, min(1.0, float(mask_hipass_filter or 0.0)))
        if threshold > 0.0:
            work_mask = torch.where(work_mask >= threshold, work_mask, torch.zeros_like(work_mask))
        edge_mask = work_mask
        if mask_blend_pixels:
            work_mask = _gaussian_blur(work_mask, int(mask_blend_pixels))

        # Keep two deliberately separate mattes.  ``work_mask`` defines the
        # final composite and must remain untouched; only the sampler receives
        # the dilated version, giving it a generated safety margin around the
        # later blend edge.  Default 0 preserves the established behaviour.
        stitch_mask_source = work_mask
        overscan = max(0, int(generation_overscan_pixels or 0))
        generation_mask = _expand_mask(work_mask, overscan) if overscan else work_mask

        target_w, target_h = max(1, int(output_target_width)), max(1, int(output_target_height))
        padding = max(0, int(output_padding))
        if padding:
            target_w = int(math.ceil(target_w / padding) * padding)
            target_h = int(math.ceil(target_h / padding) * padding)

        crops: list[torch.Tensor] = []
        crop_masks: list[torch.Tensor] = []
        reference_crops: list[torch.Tensor] = []
        plans: list[dict[str, Any]] = []
        for index in range(source.shape[0]):
            x, y, width, height = _context_region(
                generation_mask[index], target_w, target_h, context_from_mask_extend_factor, edge_mask[index]
            )
            crop, crop_mask, bounds = _crop_with_edge_padding(
                source[index:index + 1],
                generation_mask[index:index + 1],
                x,
                y,
                width,
                height,
            )
            stitch_mask = stitch_mask_source[
                index:index + 1,
                bounds["source_y"]:bounds["source_y"] + bounds["source_height"],
                bounds["source_x"]:bounds["source_x"] + bounds["source_width"],
            ]
            if output_resize_to_target_size:
                algorithm = upscale_algorithm if target_w > width or target_h > height else downscale_algorithm
                crop = _resize_image(crop, target_w, target_h, algorithm)
                crop_mask = _resize_mask(crop_mask, target_w, target_h, algorithm)
            if reference is None:
                reference_crop = crop
            else:
                left, top = bounds["crop_x"], bounds["crop_y"]
                right = width - left - bounds["source_width"]
                bottom = height - top - bounds["source_height"]
                reference_crop = reference_source[
                    index:index + 1,
                    bounds["source_y"]:bounds["source_y"] + bounds["source_height"],
                    bounds["source_x"]:bounds["source_x"] + bounds["source_width"],
                    :,
                ]
                reference_crop = F.pad(
                    reference_crop.movedim(-1, 1),
                    (left, right, top, bottom),
                    mode="replicate",
                ).movedim(1, -1)
                if output_resize_to_target_size:
                    reference_crop = _resize_image(reference_crop, target_w, target_h, algorithm)
            crop_cpu = crop.squeeze(0).cpu()
            crops.append(crop_cpu)
            crop_masks.append(crop_mask.squeeze(0).cpu())
            reference_crops.append(crop_cpu if reference is None else reference_crop.squeeze(0).cpu())
            # Keep the original-resolution blend mask separately.  Resampling
            # a hard edge to the model resolution can spread subpixel alpha
            # outside the intended mask; stitching from this native mask keeps
            # untouched pixels mathematically unchanged.
            plans.append({"x": x, "y": y, "width": width, "height": height, "mask": stitch_mask.cpu(), **bounds})

        stitcher = {
            "rms_crop_stitch_version": 1,
            "canvas": image.detach().to(device="cpu", dtype=torch.float32),
            "plans": plans,
            "downscale_algorithm": downscale_algorithm,
            "upscale_algorithm": upscale_algorithm,
        }
        return (
            stitcher,
            torch.stack(crops, dim=0),
            torch.stack(crop_masks, dim=0),
            torch.stack(reference_crops, dim=0),
        )



NODE_CLASS_MAPPINGS = {"RMSMultinodeComposeCrop": RMSMultinodeComposeCrop}
NODE_DISPLAY_NAME_MAPPINGS = {"RMSMultinodeComposeCrop": "RMS Inpaint Crop (For compose)"}
