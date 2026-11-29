"""Internal FaceSwap mask inference; model weights are supplied separately."""


from __future__ import annotations
import os
import cv2
import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image, ImageFilter
import folder_paths
from .vendor.network.models.segface_celeb import SegFaceCeleb
from .vendor.network.models.segface_lapa import SegFaceLapa


SEGFACE_MODELS = {
    "fast": {
        "folder": "mobilenet_celeba_512",
        "backbone": "mobilenet",
    },
    "quality": {
        "folder": "convnext_celeba_512",
        "backbone": "convnext_base",
        "dataset": "celeba",
    },
    "lapa_swin": {
        "folder": "swinb_lapa_512",
        "backbone": "swin_base",
        "dataset": "lapa",
    },
}


SEGFORMER_REPO = "jonathandinu/face-parsing"


SEGFORMER_MAX_SIDE = 1024


HF_CACHE_DIR = os.path.join(folder_paths.models_dir, "face-parsing")


FACE_MODELS = {
    "yolov8l": os.path.join("bbox", "face_yolov8l.pt"),
    "yolov8m": os.path.join("bbox", "face_yolov8m.pt"),
    "yolov8n": os.path.join("bbox", "face_yolov8n.pt"),
}


INPUT_RESOLUTION = 512


MAX_DETAIL_BLUR = 64


CELEBA_CLASSES = {
    "background": 0,
    "neck": 1,
    "skin": 2,
    "cloth": 3,
    "l_ear": 4,
    "r_ear": 5,
    "l_brow": 6,
    "r_brow": 7,
    "l_eye": 8,
    "r_eye": 9,
    "nose": 10,
    "mouth": 11,
    "l_lip": 12,
    "u_lip": 13,
    "hair": 14,
    "eye_g": 15,
    "hat": 16,
    "ear_r": 17,
    "neck_l": 18,
}


SEGFORMER_CLASSES = {
    "background": 0,
    "skin": 1,
    "nose": 2,
    "eye_g": 3,
    "l_eye": 4,
    "r_eye": 5,
    "l_brow": 6,
    "r_brow": 7,
    "l_ear": 8,
    "r_ear": 9,
    "mouth": 10,
    "u_lip": 11,
    "l_lip": 12,
    "hair": 13,
    "hat": 14,
    "ear_r": 15,
    "neck_l": 16,
    "neck": 17,
    "cloth": 18,
}


LAPA_CLASSES = {
    "background": 0,
    "skin": 1,
    "l_brow": 2,
    "r_brow": 3,
    "l_eye": 4,
    "r_eye": 5,
    "nose": 6,
    "u_lip": 7,
    "mouth": 8,
    "l_lip": 9,
    "hair": 10,
}


FACE_BBOX_DETECTORS = {
    "YOLOv8-L Face — Best Quality": "yolov8l",
    "YOLOv8-M Face — Balanced": "yolov8m",
    "YOLOv8-N Face — Fast": "yolov8n",
}


DETAILED_FACE_DETECTORS = {
    "SegFace Swin-B LaPa 512 — Face Detail": ("lapa", "lapa_swin"),
    "SegFace ConvNeXt 512 — Quality / All Parts": ("legacy", "quality"),
    "SegFace MobileNet 512 — Fast": ("legacy", "fast"),
    "SegFormer Face — Previous": ("segformer_face", "quality"),
}


PART_PRESETS = {
    "face": ["skin", "l_ear", "r_ear", "l_brow", "r_brow", "l_eye", "r_eye", "nose", "mouth", "l_lip", "u_lip"],
    "hair": ["hair"],
    "skin": ["skin"],
    "head": ["neck", "skin", "l_ear", "r_ear", "l_brow", "r_brow", "l_eye", "r_eye", "nose", "mouth", "l_lip", "u_lip", "hair"],
    "neck": ["neck"],
    "eyes": ["l_eye", "r_eye"],
    "nose": ["nose"],
    "mouth": ["mouth", "l_lip", "u_lip"],
}


def _to_device(device: str) -> str:
    if device == "cuda" and torch.cuda.is_available():
        return "cuda"
    return "cpu"


def _segface_model_file(model_quality: str) -> str:
    model_info = SEGFACE_MODELS.get(model_quality, SEGFACE_MODELS["quality"])
    return os.path.join(folder_paths.models_dir, "SegFace", model_info["folder"], "model_299.pt")


def _load_model(device: str, model_quality: str) -> SegFaceCeleb | SegFaceLapa:
    device = _to_device(device)
    model_quality = model_quality if model_quality in SEGFACE_MODELS else 'quality'
    model_file = _segface_model_file(model_quality)
    if not os.path.exists(model_file):
        raise FileNotFoundError('SegFace checkpoint is missing. Expected: ' + model_file)
    model_info = SEGFACE_MODELS[model_quality]
    model_class = SegFaceLapa if model_info.get('dataset') == 'lapa' else SegFaceCeleb
    model = model_class(INPUT_RESOLUTION, model_info['backbone'])
    checkpoint = torch.load(model_file, map_location='cpu', weights_only=True)
    state = checkpoint.get('state_dict_backbone', checkpoint)
    (missing, unexpected) = model.load_state_dict(state, strict=False)
    if unexpected:
        print(f'[Detecter] Unexpected checkpoint keys: {len(unexpected)}')
    if missing:
        print(f'[Detecter] Missing checkpoint keys: {len(missing)}')
    model.eval().to(device)
    return model


def _load_segformer_model(device: str):
    device = _to_device(device)
    from transformers import AutoModelForSemanticSegmentation
    model = AutoModelForSemanticSegmentation.from_pretrained(SEGFORMER_REPO, cache_dir=HF_CACHE_DIR, local_files_only=True)
    model.eval().to(device)
    return model


def _load_face_model(face_model: str):
    try:
        roots = list(folder_paths.get_folder_paths('ultralytics'))
    except Exception:
        roots = []
    roots.append(os.path.join(folder_paths.models_dir, 'ultralytics'))
    requested_rel = FACE_MODELS.get(face_model, FACE_MODELS['yolov8m'])
    fallback_rels = [FACE_MODELS['yolov8m'], FACE_MODELS['yolov8n']]
    ordered_rels = [requested_rel] + [rel for rel in fallback_rels if rel != requested_rel]
    candidates = [os.path.join(root, rel) for rel in ordered_rels for root in roots]
    requested_path = os.path.join(roots[0], requested_rel)
    model_path = next((path for path in candidates if os.path.exists(path)), None)
    if model_path is None:
        print(f"[RMS Human Parts] No face detector found. Checked: {', '.join(candidates)}")
        return None
    if model_path != requested_path:
        print(f'[RMS Human Parts] Face detector is missing: {requested_path}; using {model_path}')
    from .face_detector import load_checkpoint
    detector = load_checkpoint(model_path)
    return detector


def _detect_face_boxes(
    image: torch.Tensor,
    face_model: str,
    device: str,
    confidence: float,
    detector_resolution: int,
) -> list[tuple[float, float, float, float, float]]:
    detector = _load_face_model(face_model)
    if detector is None:
        return []

    rgb = np.clip(image[..., :3].detach().cpu().numpy() * 255.0, 0, 255).astype(np.uint8)
    from .face_detector import detect_boxes
    detector.to(_to_device(device))
    return detect_boxes(detector, rgb, confidence, detector_resolution)


def _select_face_boxes(
    boxes: list[tuple[float, float, float, float, float]],
    width: int,
    height: int,
    selection: str,
    max_faces: int,
) -> list[tuple[float, float, float, float, float]]:
    if not boxes:
        return []

    def area(item):
        return max(1.0, item[3] - item[1]) * max(1.0, item[4] - item[2])

    if selection == "largest":
        return [max(boxes, key=lambda item: (area(item), item[0]))]
    if selection == "center":
        cx, cy = width * 0.5, height * 0.5
        return [min(boxes, key=lambda item: (((item[1] + item[3]) * 0.5 - cx) / max(width, 1)) ** 2 + (((item[2] + item[4]) * 0.5 - cy) / max(height, 1)) ** 2)]

    limit = max(1, min(int(max_faces), 64))
    return sorted(boxes, key=lambda item: (area(item), item[0]), reverse=True)[:limit]


def _face_box_to_roi(
    box: tuple[float, float, float, float, float],
    width: int,
    height: int,
    crop_scale: float,
    top_factor: float,
    bottom_factor: float,
) -> tuple[int, int, int, int]:
    _, x1, y1, x2, y2 = box
    bw = max(1.0, x2 - x1)
    bh = max(1.0, y2 - y1)
    cx = (x1 + x2) * 0.5
    cy = (y1 + y2) * 0.5 + bh * 0.12
    side = max(bw, bh) * max(1.2, min(float(crop_scale), 5.0))

    left = int(round(cx - side * 0.5))
    top = int(round(cy - side * float(top_factor)))
    right = int(round(cx + side * 0.5))
    bottom = int(round(cy + side * float(bottom_factor)))

    left = max(0, min(width - 1, left))
    top = max(0, min(height - 1, top))
    right = max(left + 1, min(width, right))
    bottom = max(top + 1, min(height, bottom))
    return left, top, right, bottom


def _crop_scale_for_parts(
    face: bool,
    hair: bool,
    skin: bool,
    head: bool,
    neck: bool,
    eyes: bool,
    nose: bool,
    mouth: bool,
) -> float:
    if neck:
        return 2.8
    if head or hair:
        return 2.5
    if skin:
        return 2.2
    if face:
        return 2.0
    if eyes or nose or mouth:
        return 1.7
    return 2.2


def _roi_factors_for_parts(
    face: bool,
    hair: bool,
    skin: bool,
    head: bool,
    neck: bool,
    eyes: bool,
    nose: bool,
    mouth: bool,
) -> tuple[float, float]:
    if hair or head:
        return 0.66, 1.08
    if skin or neck:
        return 0.58, 0.95
    if face:
        return 0.62, 0.76
    if eyes or nose or mouth:
        return 0.50, 0.62
    return 0.56, 0.58


def _uses_face_roi(
    face: bool,
    hair: bool,
    skin: bool,
    head: bool,
    neck: bool,
    eyes: bool,
    nose: bool,
    mouth: bool,
) -> bool:
    return bool(face or hair or skin or head or neck or eyes or nose or mouth)


def _preprocess(image: torch.Tensor) -> torch.Tensor:
    # IMAGE arrives as HWC RGB float in [0, 1]. SegFace was trained with ImageNet normalization.
    img = image[..., :3].permute(2, 0, 1).unsqueeze(0).float()
    img = F.interpolate(img, size=(INPUT_RESOLUTION, INPUT_RESOLUTION), mode="bicubic", align_corners=False)
    mean = torch.tensor([0.485, 0.456, 0.406], dtype=img.dtype, device=img.device).view(1, 3, 1, 1)
    std = torch.tensor([0.229, 0.224, 0.225], dtype=img.dtype, device=img.device).view(1, 3, 1, 1)
    return (img - mean) / std


def _selected_class_ids(class_map: dict[str, int], **parts: bool) -> list[int]:
    names: set[str] = set()
    for part, enabled in parts.items():
        if enabled:
            names.update(PART_PRESETS.get(part, []))
    if not names:
        names.update(PART_PRESETS["face"])
    return [class_map[name] for name in sorted(names) if name in class_map]


def _lapa_landmarks(batch_size: int, device: str, dtype: torch.dtype) -> dict[str, torch.Tensor]:
    # Canonical five-point landmarks keep the model's trained tanh-warp preprocessing
    # while YOLO ROI placement supplies the coarse face alignment.
    points = torch.tensor(
        [[196.0, 226.0], [316.0, 226.0], [256.0, 286.0], [220.0, 360.4], [292.0, 360.4]],
        dtype=dtype,
        device=device,
    )
    return {"lnm_seg": points.unsqueeze(0).expand(batch_size, -1, -1).contiguous()}


def _segformer_preprocess(image: torch.Tensor) -> torch.Tensor:
    h, w = image.shape[:2]
    scale = min(1.0, float(SEGFORMER_MAX_SIDE) / float(max(int(h), int(w))))
    model_h = max(32, int(round((int(h) * scale) / 32.0)) * 32)
    model_w = max(32, int(round((int(w) * scale) / 32.0)) * 32)

    img = image[..., :3].permute(2, 0, 1).unsqueeze(0).float()
    if model_h != int(h) or model_w != int(w):
        img = F.interpolate(img, size=(model_h, model_w), mode="bicubic", align_corners=False)

    mean = torch.tensor([0.485, 0.456, 0.406], dtype=img.dtype, device=img.device).view(1, 3, 1, 1)
    std = torch.tensor([0.229, 0.224, 0.225], dtype=img.dtype, device=img.device).view(1, 3, 1, 1)
    return (img - mean) / std


def _infer_segformer_raw_mask(
    model: Any,
    img: torch.Tensor,
    class_ids_tensor: torch.Tensor,
    runtime_device: str,
) -> torch.Tensor:
    h, w = img.shape[:2]
    model_input = _segformer_preprocess(img).to(runtime_device)
    logits = model(pixel_values=model_input).logits
    logits = F.interpolate(logits, size=(int(h), int(w)), mode="bilinear", align_corners=False)
    pred = torch.argmax(logits, dim=1)[0].cpu()
    return torch.isin(pred, class_ids_tensor).float()


def _post_process_mask(mask: torch.Tensor, expand: int, blur: int, detail: str) -> torch.Tensor:
    mask_np = (mask.detach().cpu().numpy() * 255.0).astype(np.uint8)

    if expand != 0:
        radius = min(abs(int(expand)), 128)
        size = radius * 2 + 1
        # OpenCV's rectangular morphology is optimized for large kernels. PIL's
        # rank filters become extremely slow as `size` approaches 257x257.
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (size, size))
        if expand > 0:
            mask_np = cv2.dilate(mask_np, kernel, borderType=cv2.BORDER_CONSTANT, borderValue=0)
        else:
            mask_np = cv2.erode(mask_np, kernel, borderType=cv2.BORDER_CONSTANT, borderValue=0)

    blur_radius = max(0, min(int(blur), MAX_DETAIL_BLUR))
    if detail == "soft":
        blur_radius = max(blur_radius, 2)
    elif detail == "strong":
        mask_np = cv2.dilate(mask_np, np.ones((3, 3), dtype=np.uint8))
        blur_radius = max(blur_radius, 1)

    pil = Image.fromarray(mask_np, mode="L")
    if blur_radius > 0:
        pil = pil.filter(ImageFilter.GaussianBlur(radius=blur_radius))

    out = torch.from_numpy(np.asarray(pil).astype(np.float32) / 255.0)
    return out.clamp(0.0, 1.0)


def _remove_lower_detached_components(mask: torch.Tensor, max_top_ratio: float = 0.68, threshold: float = 0.02) -> torch.Tensor:
    mask_np = mask.detach().cpu().numpy()
    binary = mask_np > float(threshold)
    height, width = binary.shape
    visited = np.zeros_like(binary, dtype=bool)
    keep = np.zeros_like(binary, dtype=bool)
    max_top = int(round(height * float(max_top_ratio)))

    for start_y, start_x in np.argwhere(binary):
        if visited[start_y, start_x]:
            continue

        stack = [(int(start_y), int(start_x))]
        visited[start_y, start_x] = True
        component = []
        min_y = int(start_y)

        while stack:
            y, x = stack.pop()
            component.append((y, x))
            if y < min_y:
                min_y = y

            for ny in (y - 1, y, y + 1):
                if ny < 0 or ny >= height:
                    continue
                for nx in (x - 1, x, x + 1):
                    if nx < 0 or nx >= width or (ny == y and nx == x):
                        continue
                    if not binary[ny, nx] or visited[ny, nx]:
                        continue
                    visited[ny, nx] = True
                    stack.append((ny, nx))

        if min_y <= max_top:
            ys, xs = zip(*component)
            keep[np.array(ys), np.array(xs)] = True

    filtered = np.where(keep, mask_np, 0.0).astype(np.float32)
    return torch.from_numpy(filtered).to(dtype=mask.dtype)


def _fade_internal_crop_edges(
    mask: torch.Tensor,
    crop_box: tuple[int, int, int, int],
    image_width: int,
    image_height: int,
    margin: int = 18,
) -> torch.Tensor:
    x1, y1, x2, y2 = crop_box
    crop_h, crop_w = mask.shape[:2]
    margin = max(0, min(int(margin), crop_h // 3, crop_w // 3))
    if margin <= 1:
        return mask

    faded = mask.clone()
    device = faded.device
    dtype = faded.dtype

    if y1 > 0:
        ramp = torch.linspace(0.0, 1.0, margin, dtype=dtype, device=device).view(margin, 1)
        faded[:margin, :] *= ramp
    if y2 < image_height:
        ramp = torch.linspace(1.0, 0.0, margin, dtype=dtype, device=device).view(margin, 1)
        faded[-margin:, :] *= ramp
    if x1 > 0:
        ramp = torch.linspace(0.0, 1.0, margin, dtype=dtype, device=device).view(1, margin)
        faded[:, :margin] *= ramp
    if x2 < image_width:
        ramp = torch.linspace(1.0, 0.0, margin, dtype=dtype, device=device).view(1, margin)
        faded[:, -margin:] *= ramp

    return faded.clamp(0.0, 1.0)


def _parse_mask(image, face=False, hair=False, skin=False, head=False, neck=False, eyes=False, nose=False, mouth=False, model_type='quality', expand=0, blur=10, detail='soft', face_model='yolov8m', device='cuda', backend='segformer_face', use_face_roi=True, face_selection='all', max_faces=8, detector_confidence=0.25, detector_resolution='640', roi_scale=1.0, no_face_fallback='full_image'):
    runtime_device = _to_device(device)
    backend = str(backend)
    if backend in ('legacy', 'lapa'):
        model = _load_model(runtime_device, str(model_type))
        class_map = LAPA_CLASSES if backend == 'lapa' else CELEBA_CLASSES
    else:
        model = _load_segformer_model(runtime_device)
        class_map = SEGFORMER_CLASSES
    class_ids = _selected_class_ids(class_map, face=face, hair=hair, skin=skin, head=head, neck=neck, eyes=eyes, nose=nose, mouth=mouth)
    class_ids_tensor = torch.tensor(class_ids, dtype=torch.long, device='cpu')
    output_masks = []
    for img in image:
        (h, w) = (int(value) for value in img.shape[:2])
        use_roi = bool(use_face_roi) and _uses_face_roi(face=bool(face), hair=bool(hair), skin=bool(skin), head=bool(head), neck=bool(neck), eyes=bool(eyes), nose=bool(nose), mouth=bool(mouth))
        crop_boxes: list[tuple[int, int, int, int]] = []
        if use_roi:
            crop_scale = _crop_scale_for_parts(face=bool(face), hair=bool(hair), skin=bool(skin), head=bool(head), neck=bool(neck), eyes=bool(eyes), nose=bool(nose), mouth=bool(mouth))
            crop_scale *= max(0.5, min(float(roi_scale), 2.0))
            (top_factor, bottom_factor) = _roi_factors_for_parts(face=bool(face), hair=bool(hair), skin=bool(skin), head=bool(head), neck=bool(neck), eyes=bool(eyes), nose=bool(nose), mouth=bool(mouth))
            detected = _detect_face_boxes(img, str(face_model), runtime_device, float(detector_confidence), int(detector_resolution))
            selected = _select_face_boxes(detected, w, h, str(face_selection), int(max_faces))
            crop_boxes = [_face_box_to_roi(box, w, h, crop_scale, top_factor, bottom_factor) for box in selected]
        detected_roi = bool(crop_boxes)
        if not crop_boxes and (not use_roi or str(no_face_fallback) == 'full_image'):
            crop_boxes = [(0, 0, w, h)]
        raw_mask = torch.zeros((h, w), dtype=torch.float32)
        for crop_box in crop_boxes:
            (x1, y1, x2, y2) = crop_box
            roi = img[y1:y2, x1:x2, :3]
            if backend in ('legacy', 'lapa'):
                model_input = _preprocess(roi).to(runtime_device)
                if backend == 'lapa':
                    labels = _lapa_landmarks(model_input.shape[0], runtime_device, model_input.dtype)
                    dataset = torch.ones(model_input.shape[0], dtype=torch.long, device=runtime_device)
                    logits = model(model_input, labels, dataset)
                else:
                    logits = model(model_input, None, None)
                (roi_h, roi_w) = roi.shape[:2]
                logits = F.interpolate(logits, size=(int(roi_h), int(roi_w)), mode='bilinear', align_corners=False)
                pred = torch.argmax(logits, dim=1)[0].cpu()
                roi_mask = torch.isin(pred, class_ids_tensor).float()
                if detected_roi:
                    roi_mask = _remove_lower_detached_components(roi_mask)
            else:
                roi_mask = _infer_segformer_raw_mask(model, roi, class_ids_tensor, runtime_device)
            if detected_roi:
                fade_margin = max(8, min(24, min(roi_mask.shape) // 32))
                roi_mask = _fade_internal_crop_edges(roi_mask, crop_box, w, h, fade_margin)
            raw_mask[y1:y2, x1:x2] = torch.maximum(raw_mask[y1:y2, x1:x2], roi_mask)
        final_mask = _post_process_mask(raw_mask, int(expand), int(blur), str(detail))
        output_masks.append(final_mask.unsqueeze(0))
    masks_out = torch.cat(output_masks, dim=0)
    return masks_out


def validate_models(detector, parser):
    if detector not in FACE_BBOX_DETECTORS:
        raise ValueError(f"FaceSwap: unsupported Face BBox Detector: {detector}")
    if parser not in DETAILED_FACE_DETECTORS:
        raise ValueError(f"FaceSwap: unsupported Detailed Face Detector: {parser}")


def detect_head_mask(image, detector, parser, blur, device):
    """Return a [batch, height, width] mask of the central head."""
    validate_models(detector, parser)
    backend, model_type = DETAILED_FACE_DETECTORS[parser]
    return _parse_mask(
        image=image, head=True, face_model=FACE_BBOX_DETECTORS[detector],
        model_type=model_type, backend=backend, device=device, expand=0,
        blur=blur, detail="soft", use_face_roi=True, face_selection="center",
        max_faces=1, detector_confidence=0.25, detector_resolution="640",
        no_face_fallback="empty_mask",
    )
