from __future__ import annotations

import json
import math
import os
from typing import Any, Optional

import cv2
import numpy as np
import torch
from PIL import Image

import folder_paths


_SUBFOLDER = "multinode_control_editor"


def _input_subdir() -> str:
    path = os.path.join(folder_paths.get_input_directory(), _SUBFOLDER)
    os.makedirs(path, exist_ok=True)
    return path


# ---------- OpenPose drawing primitives (ported from ComfyUI-OpenPose-Studio) ----------
# Copyright (c) 2026 andreszs. MIT: licenses/OpenPose-Studio-MIT.txt.

LIMB_SEQ = [
    [0, 1], [1, 2], [2, 3], [3, 4], [1, 5], [5, 6], [6, 7], [1, 8],
    [8, 9], [9, 10], [1, 11], [11, 12], [12, 13], [14, 0], [14, 16],
    [15, 0], [15, 17],
]
LIMB_COLORS = [
    [0, 0, 255], [255, 0, 0], [255, 170, 0], [255, 255, 0],
    [255, 85, 0], [170, 255, 0], [85, 255, 0], [0, 255, 0],
    [0, 255, 85], [0, 255, 170], [0, 255, 255], [0, 170, 255],
    [0, 85, 255], [85, 0, 255], [170, 0, 255], [255, 0, 255],
    [255, 0, 170], [255, 0, 85],
]
KEYPOINT_COLORS = [
    [255, 0, 0], [255, 85, 0], [255, 170, 0], [255, 255, 0],
    [170, 255, 0], [85, 255, 0], [0, 255, 0], [0, 255, 85],
    [0, 255, 170], [0, 255, 255], [0, 170, 255], [0, 85, 255],
    [0, 0, 255], [85, 0, 255], [170, 0, 255], [255, 0, 255],
    [255, 0, 170], [255, 0, 85],
]
HAND_EDGES = [
    [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
    [0, 9], [9, 10], [10, 11], [11, 12], [0, 13], [13, 14], [14, 15],
    [15, 16], [0, 17], [17, 18], [18, 19], [19, 20],
]
HAND_COLORS = [
    [255, 255, 255],
    [255, 0, 0], [255, 0, 0], [255, 0, 0], [255, 0, 0],
    [255, 255, 0], [255, 255, 0], [255, 255, 0], [255, 255, 0],
    [0, 255, 0], [0, 255, 0], [0, 255, 0], [0, 255, 0],
    [0, 255, 255], [0, 255, 255], [0, 255, 255], [0, 255, 255],
    [255, 0, 255], [255, 0, 255], [255, 0, 255], [255, 0, 255],
]


def _draw_body(canvas: np.ndarray, kps: list, stickwidth: int = 4, dot_radius: int = 4) -> np.ndarray:
    for i, (a, b) in enumerate(LIMB_SEQ):
        if a >= len(kps) or b >= len(kps):
            continue
        p1, p2 = kps[a], kps[b]
        if not p1 or not p2:
            continue
        x1, y1 = int(p1[0]), int(p1[1])
        x2, y2 = int(p2[0]), int(p2[1])
        if x1 <= 0 or y1 <= 0 or x2 <= 0 or y2 <= 0:
            continue
        color = [int(c * 0.6) for c in LIMB_COLORS[i][::-1]]
        mX, mY = (x1 + x2) / 2, (y1 + y2) / 2
        length = math.hypot(x1 - x2, y1 - y2)
        angle = math.degrees(math.atan2(y1 - y2, x1 - x2))
        poly = cv2.ellipse2Poly((int(mX), int(mY)), (int(length / 2), stickwidth), int(angle), 0, 360, 1)
        cv2.fillConvexPoly(canvas, poly, color)
    for i, p in enumerate(kps):
        if not p:
            continue
        x, y = int(p[0]), int(p[1])
        if x <= 0 or y <= 0:
            continue
        c = KEYPOINT_COLORS[i] if i < len(KEYPOINT_COLORS) else [255, 255, 255]
        cv2.circle(canvas, (x, y), dot_radius, c[::-1], thickness=-1)
    return canvas


def _draw_hand(canvas: np.ndarray, kps: list, line_width: int = 2, dot_radius: int = 2) -> np.ndarray:
    if not kps:
        return canvas
    for a, b in HAND_EDGES:
        if a >= len(kps) or b >= len(kps):
            continue
        p1, p2 = kps[a], kps[b]
        if not p1 or not p2:
            continue
        x1, y1 = int(p1[0]), int(p1[1])
        x2, y2 = int(p2[0]), int(p2[1])
        if x1 <= 0 or y1 <= 0 or x2 <= 0 or y2 <= 0:
            continue
        c = HAND_COLORS[b] if b < len(HAND_COLORS) else [255, 255, 255]
        cv2.line(canvas, (x1, y1), (x2, y2), c[::-1], thickness=line_width)
    for p in kps:
        if not p:
            continue
        x, y = int(p[0]), int(p[1])
        if x <= 0 or y <= 0:
            continue
        cv2.circle(canvas, (x, y), dot_radius, (0, 0, 255), thickness=-1)
    return canvas


def _draw_face(canvas: np.ndarray, kps: list, radius: int = 2) -> np.ndarray:
    if not kps:
        return canvas
    for p in kps:
        if not p:
            continue
        x, y = int(p[0]), int(p[1])
        if x <= 0 or y <= 0:
            continue
        cv2.circle(canvas, (x, y), radius, (255, 255, 255), thickness=-1)
    return canvas


def _extra_joint(people: list, ref: dict):
    fields = {"body": "pose_keypoints_2d", "face": "face_keypoints_2d",
              "hand_left": "hand_left_keypoints_2d", "hand_right": "hand_right_keypoints_2d",
              "extra": "extra_keypoints_2d"}
    if not isinstance(ref, dict):
        return None
    person_index, point_index = ref.get("personIdx"), ref.get("pointIdx")
    field = fields.get(ref.get("kind"))
    if not field or not isinstance(person_index, int) or not 0 <= person_index < len(people):
        return None
    points = _flat_to_points(people[person_index].get(field)) or []
    if not isinstance(point_index, int) or not 0 <= point_index < len(points):
        return None
    point = points[point_index]
    return point if point and all(math.isfinite(v) for v in point) else None


def _draw_extra_pose(canvas: np.ndarray, people: list, edges: list):
    colors = {}
    connected = {}
    for edge in edges:
        if not isinstance(edge, dict):
            continue
        a, b = edge.get("a"), edge.get("b")
        p1, p2 = _extra_joint(people, a), _extra_joint(people, b)
        if not p1 or not p2 or a == b:
            continue
        rgb = edge.get("color", [255, 255, 255])
        if not isinstance(rgb, list) or len(rgb) != 3 or not all(isinstance(v, (int, float)) and math.isfinite(v) for v in rgb):
            rgb = [255, 255, 255]
        color = tuple(int(max(0, min(255, v))) for v in rgb[::-1])
        x1, y1 = p1; x2, y2 = p2
        length = math.hypot(x1 - x2, y1 - y2)
        angle = math.degrees(math.atan2(y1 - y2, x1 - x2))
        poly = cv2.ellipse2Poly((int((x1 + x2) / 2), int((y1 + y2) / 2)), (int(length / 2), 4), int(angle), 0, 360, 1)
        cv2.fillConvexPoly(canvas, poly, tuple(int(v * 0.6) for v in color))
        for ref in (a, b):
            connected.setdefault((ref["personIdx"], ref["kind"]), set()).add(ref["pointIdx"])
            if ref["kind"] == "extra":
                colors.setdefault((ref["personIdx"], ref["pointIdx"]), color)
    for pi, person in enumerate(people):
        for i, point in enumerate(_flat_to_points(person.get("extra_keypoints_2d")) or []):
            if point and (pi, i) in colors:
                cv2.circle(canvas, (int(point[0]), int(point[1])), 4, colors[(pi, i)], thickness=-1)
    return connected


def _connected_points(points: list, edges: list, manual: set) -> list:
    connected = set(manual)
    for a, b in edges:
        if a < len(points) and b < len(points) and points[a] and points[b]:
            if all(math.isfinite(v) for p in (points[a], points[b]) for v in p):
                connected.update((a, b))
    return [point if i in connected else None for i, point in enumerate(points)]


def _render_skeleton(pose_payload: dict, width: int, height: int) -> np.ndarray:
    """Render skeleton on black RGB canvas. pose_payload is OpenPose JSON format:
       { canvas_width, canvas_height, people: [{ pose_keypoints_2d, face_keypoints_2d, hand_left_keypoints_2d, hand_right_keypoints_2d }] }
       Coordinates are pixel-space."""
    canvas = np.zeros((height, width, 3), dtype=np.uint8)
    people = pose_payload.get("people") or []
    connected = _draw_extra_pose(canvas, people, pose_payload.get("extra_edges") or [])
    for pi, person in enumerate(people):
        body = _flat_to_points(person.get("pose_keypoints_2d"))
        if body:
            _draw_body(canvas, _connected_points(body, LIMB_SEQ, connected.get((pi, "body"), set())))
        for kind in ("hand_left", "hand_right"):
            hand = _flat_to_points(person.get(kind + "_keypoints_2d"))
            if hand:
                _draw_hand(canvas, _connected_points(hand, HAND_EDGES, connected.get((pi, kind), set())))
        face = _flat_to_points(person.get("face_keypoints_2d"))
        if face:
            _draw_face(canvas, face)
    return cv2.cvtColor(canvas, cv2.COLOR_BGR2RGB)


def _flat_to_points(flat) -> Optional[list]:
    if not isinstance(flat, list) or not flat:
        return None
    step = 3 if (len(flat) % 3 == 0) else (2 if len(flat) % 2 == 0 else 0)
    if step == 0:
        return None
    out = []
    for i in range(0, len(flat), step):
        try:
            x = float(flat[i]); y = float(flat[i + 1])
        except Exception:
            out.append(None); continue
        conf = float(flat[i + 2]) if step == 3 else (1.0 if (abs(x) > 0.5 or abs(y) > 0.5) else 0.0)
        out.append([x, y] if conf > 0 else None)
    return out


def _compose_layers(skel: np.ndarray, image_arr: Optional[np.ndarray], depth_arr: Optional[np.ndarray],
                    layers: dict) -> np.ndarray:
    """Layered Photoshop-style composite. `layers` shape:
         { image: {v:bool, a:0..1}, skeleton: {v:bool, a:0..1}, depth: {v:bool, a:0..1} }
       Rendering order (bottom→top): depth, image, skeleton."""
    h, w = skel.shape[:2]

    def _fit(arr: np.ndarray) -> np.ndarray:
        if arr is None:
            return np.zeros((h, w, 3), dtype=np.uint8)
        if arr.shape[:2] != (h, w):
            arr = cv2.resize(arr, (w, h), interpolation=cv2.INTER_LINEAR)
        if arr.ndim == 2:
            arr = cv2.cvtColor(arr, cv2.COLOR_GRAY2RGB)
        if arr.shape[2] == 4:
            arr = arr[..., :3]
        return arr.astype(np.uint8)

    canvas = np.zeros((h, w, 3), dtype=np.float32)

    def _blend(layer: np.ndarray, alpha: float):
        nonlocal canvas
        a = max(0.0, min(1.0, float(alpha)))
        canvas = canvas * (1.0 - a) + layer.astype(np.float32) * a

    d_cfg = layers.get("depth") or {}
    if d_cfg.get("v") and depth_arr is not None:
        depth_layer = _fit(depth_arr)
        blur = max(0.0, min(64.0, float(d_cfg.get("blur", 0) or 0)))
        if blur and min(depth_layer.shape[:2]) > 1:
            depth_layer = cv2.GaussianBlur(depth_layer, (0, 0), blur, borderType=cv2.BORDER_REPLICATE)
        _blend(depth_layer, d_cfg.get("a", 0.25))
    i_cfg = layers.get("image") or {}
    if i_cfg.get("v") and image_arr is not None:
        _blend(_fit(image_arr), i_cfg.get("a", 0.30))
    s_cfg = layers.get("skeleton") or {}
    if s_cfg.get("v"):
        # Skeleton uses (0,0,0) for transparent — only blend where skeleton is non-black.
        mask = (skel.sum(axis=2) > 4).astype(np.float32)[:, :, None]
        a = max(0.0, min(1.0, float(s_cfg.get("a", 1.0))))
        canvas = canvas * (1.0 - mask * a) + skel.astype(np.float32) * (mask * a)

    return canvas.clip(0, 255).astype(np.uint8)


# ---------- Multinode-internal renderer ----------

DEFAULT_POSE_JSON = json.dumps({"canvas_width": 512, "canvas_height": 512, "people": []})
DEFAULT_LAYERS_JSON = json.dumps({
    "image":    {"v": False, "a": 1.00},
    "skeleton": {"v": True,  "a": 1.00},
    "depth":    {"v": False, "a": 0.80, "blur": 0},
})


def control_depth_mode(layers_json: str = DEFAULT_LAYERS_JSON) -> bool:
    """Match RMSPoseEditor's mutually exclusive Depth/Pose mode switch."""
    try:
        layers = json.loads(layers_json) if layers_json else {}
    except (TypeError, ValueError):
        layers = {}
    if not isinstance(layers, dict):
        return False
    return bool((layers.get("depth") or {}).get("v"))


class _ControlImageRenderer:
    """Single-node pose editor: upload image → DWPose → editable skeleton → IMAGE out.
       All editing & per-image caching happens in the JS card. Python just renders
       the final pose JSON onto the requested composite at execute-time."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "pose_json": ("STRING", {"default": DEFAULT_POSE_JSON, "multiline": True}),
                "layers_json": ("STRING", {"default": DEFAULT_LAYERS_JSON, "multiline": False}),
                "depth_cache": ("STRING", {"default": ""}),
                "skeleton_only": ("BOOLEAN", {"default": False}),
            }
        }

    RETURN_TYPES = ("IMAGE", "IMAGE")
    RETURN_NAMES = ("image", "original_image")
    FUNCTION = "execute"
    CATEGORY = "RMS"

    @classmethod
    def IS_CHANGED(cls, image, pose_json, layers_json, depth_cache, skeleton_only=False):
        return f"{hash(pose_json)}|{hash(layers_json)}|{hash(depth_cache)}|{bool(skeleton_only)}"

    def execute(self, image: torch.Tensor, pose_json: str, layers_json: str, depth_cache: str,
                skeleton_only: bool = False):
        try:
            payload = json.loads(pose_json) if pose_json else {}
        except Exception:
            payload = {}
        if not isinstance(payload, dict):
            payload = {}

        try:
            layers = json.loads(layers_json) if layers_json else {}
        except Exception:
            layers = {}
        if not isinstance(layers, dict):
            layers = {}

        # The updated standalone RMSPoseEditor treats depth and pose as two
        # mutually exclusive control modes. Keep the Multinode renderer on the
        # same contract so the rendered map and selected RefControl LoRA agree.
        depth_mode = control_depth_mode(layers_json)
        layers["depth"] = {**(layers.get("depth") or {}), "v": depth_mode}
        layers["skeleton"] = {**(layers.get("skeleton") or {}), "v": not depth_mode}

        # Generation receives the source through Bridge Input. Editor uploads are
        # only preprocessing/cache transport and are never a workflow dependency.
        image_arr: Optional[np.ndarray] = None
        if isinstance(image, torch.Tensor) and image.numel():
            current = image[0].detach().float().cpu().clamp(0.0, 1.0)
            if current.ndim == 3:
                image_arr = (current[..., :3].numpy() * 255.0).round().astype(np.uint8)

        if image_arr is not None:
            ch, cw = image_arr.shape[:2]
        else:
            cw = int(payload.get("canvas_width") or 512)
            ch = int(payload.get("canvas_height") or 512)

        if cw <= 0 or ch <= 0:
            cw, ch = 512, 512

        skel = _render_skeleton(payload, cw, ch)

        if skeleton_only:
            output = skel
        else:
            depth_arr: Optional[np.ndarray] = None
            if (layers.get("depth") or {}).get("v") and depth_cache:
                depth_arr = _decode_depth_cache(depth_cache)
            output = _compose_layers(skel, image_arr, depth_arr, layers)

        tensor = torch.from_numpy(output.astype(np.float32) / 255.0).unsqueeze(0)
        original = image_arr if image_arr is not None else np.zeros((ch, cw, 3), dtype=np.uint8)
        original_tensor = torch.from_numpy(np.ascontiguousarray(original).astype(np.float32) / 255.0).unsqueeze(0)
        return (tensor, original_tensor)


def _decode_depth_cache(b64_png: str) -> Optional[np.ndarray]:
    """Decode the base64 PNG the JS posted into depth_cache widget."""
    try:
        import base64
        from io import BytesIO
        raw = b64_png
        if raw.startswith("data:"):
            raw = raw.split(",", 1)[1]
        data = base64.b64decode(raw)
        pil = Image.open(BytesIO(data)).convert("RGB")
        return np.array(pil)
    except Exception:
        return None


def render_control_image(
    image: torch.Tensor,
    pose_json: str = DEFAULT_POSE_JSON,
    layers_json: str = DEFAULT_LAYERS_JSON,
    depth_cache: str = "",
    skeleton_only: bool = False,
) -> torch.Tensor:
    """Return the ready control IMAGE; called privately by RMSBridgeInput."""
    result, _original = _ControlImageRenderer().execute(
        image, pose_json, layers_json, depth_cache, skeleton_only
    )
    return result
