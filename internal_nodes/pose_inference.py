"""RMS pose inference adapter: model tensors in, editable keypoints out.

Copyright (c) 2026 RMS.
No OpenPose rendering code or ControlNet Aux DWPose module is loaded here.
The numerical model contracts are YOLOX/YOLO-NAS boxes and DWPose SimCC.
"""
from pathlib import Path

import cv2
import numpy as np
import torch
from torchvision.ops import nms


POSE_REPOSITORIES = {
    "dw-ll_ucoco_384_bs5.torchscript.pt": "hr16/DWPose-TorchScript-BatchSize5",
    "dw-ll_ucoco_384.onnx": "yzd-v/DWPose",
    "dw-ll_ucoco.onnx": "hr16/UnJIT-DWPose",
}


def model_file(root, name, kind):
    if Path(name).name != name:
        raise ValueError("Expected a model filename")
    if kind == "pose":
        repository = POSE_REPOSITORIES.get(name)
    elif name.startswith("yolo_nas_") and name.endswith(".onnx"):
        repository = "hr16/yolo-nas-fp16"
    elif name.startswith("yolox") and name.endswith((".onnx", ".torchscript.pt")):
        repository = "yzd-v/DWPose" if name == "yolox_l.onnx" else "hr16/yolox-onnx"
    else:
        repository = None
    if repository is None:
        raise ValueError(f"Unsupported {kind} model: {name}")
    # ComfyUI model roots, including extra_model_paths.yaml, own the weights.
    from ..dependencies import _find_standard_file
    existing = _find_standard_file("pose", name)
    if existing:
        return existing
    path = Path(root) / name
    if path.is_file():
        return path
    # This function is called only by an explicit Estimate action. Keep the
    # ComfyUI model storage; download only the selected weight file.
    from huggingface_hub import hf_hub_download
    return Path(hf_hub_download(repository, filename=name, local_dir=path.parent))


def pose_input_image(rgb, resolution):
    if resolution <= 0:
        return np.ascontiguousarray(rgb)
    h, w = rgb.shape[:2]
    ratio = resolution / min(h, w)
    size = (round(w * ratio), round(h * ratio))
    resized = cv2.resize(rgb, size, interpolation=cv2.INTER_CUBIC if ratio > 1 else cv2.INTER_AREA)
    return np.pad(resized, ((0, -size[1] % 64), (0, -size[0] % 64), (0, 0)), mode="edge")


def pose_crops(rgb, boxes, size):
    width, height = size
    crops, origins, scales = [], [], []
    for x0, y0, x1, y1 in boxes:
        center = np.array(((x0 + x1) / 2, (y0 + y1) / 2), dtype=np.float32)
        span = np.array((x1 - x0, y1 - y0), dtype=np.float32) * 1.25
        span[0] = max(span[0], span[1] * width / height)
        span[1] = span[0] * height / width
        origin = center - span / 2
        factor = width / span[0]
        matrix = np.array(((factor, 0, width / 2 - center[0] * factor),
                           (0, factor, height / 2 - center[1] * factor)), dtype=np.float64)
        crop = cv2.warpAffine(rgb, matrix, (width, height), flags=cv2.INTER_LINEAR)
        normalized = (crop.astype(np.float64) - (123.675, 116.28, 103.53)) / (58.395, 57.12, 57.375)
        crops.append(normalized.transpose(2, 0, 1))
        origins.append(origin)
        scales.append(span)
    return np.stack(crops), np.asarray(origins), np.asarray(scales)


def decode_simcc(x_distribution, y_distribution, origins, scales, size):
    scores = np.minimum(x_distribution.max(axis=-1), y_distribution.max(axis=-1))
    positions = np.stack((x_distribution.argmax(axis=-1), y_distribution.argmax(axis=-1)), axis=-1).astype(np.float32)
    positions[scores <= 0] = -1
    positions /= 2
    points = positions / np.array(size) * scales[:, None] + origins[:, None]
    return points, scores


def pose_payload(points, scores, canvas_size, output_size, body=True, hands=True, face=True):
    # COCO-WholeBody -> OpenPose body-18. The neck is the shoulder midpoint.
    order = [0, -1, 6, 8, 10, 5, 7, 9, 12, 14, 16, 11, 13, 15, 2, 1, 4, 3]
    ratio = np.array(output_size) / np.array(canvas_size)
    people = []
    for person, confidence in zip(points, scores):
        if len(person) != 133:
            raise ValueError("Expected 133 COCO-WholeBody keypoints")
        joints = [(person[index], confidence[index] >= 0.3) for index in order]
        joints[1] = ((person[5] + person[6]) / 2, bool(confidence[5] > 0.3 and confidence[6] > 0.3))
        def flatten(entries):
            return [value for xy, visible in entries for value in
                    ([float(xy[0] * ratio[0]), float(xy[1] * ratio[1]), 1.0] if visible else [0.0, 0.0, 0.0])]
        def part(start, end):
            return [(person[index], confidence[index] >= 0.3) for index in range(start, end)]
        face_points = part(23, 91)
        has_face = any(valid for _, valid in face_points)
        left, right = part(91, 112), part(112, 133)
        people.append({
            "pose_keypoints_2d": flatten(joints) if body else [],
            "face_keypoints_2d": flatten(face_points + [joints[14], joints[15]]) if face and has_face else [],
            "hand_left_keypoints_2d": flatten(left) if hands and any(valid for _, valid in left) else [],
            "hand_right_keypoints_2d": flatten(right) if hands and any(valid for _, valid in right) else [],
        })
    return {"people": people, "canvas_width": output_size[0], "canvas_height": output_size[1]}


class ModelRunner:
    def __init__(self, path, device):
        self.scripted = str(path).endswith(".torchscript.pt")
        if self.scripted:
            self.model = torch.jit.load(str(path), map_location=device).eval()
            self.dtype = np.float32
            self.shape = None
        else:
            import onnxruntime as ort
            self.model = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
            field = self.model.get_inputs()[0]
            self.input_name = field.name
            self.shape = field.shape
            self.dtype = {"tensor(float)": np.float32, "tensor(float16)": np.float16,
                          "tensor(uint8)": np.uint8}[field.type]

    def __call__(self, values):
        if not self.scripted:
            return self.model.run(None, {self.input_name: np.ascontiguousarray(values, dtype=self.dtype)})
        parameter = next(self.model.parameters())
        tensor = torch.as_tensor(values, device=parameter.device, dtype=parameter.dtype)
        result = self.model(tensor)
        return [entry.detach().float().cpu().numpy() for entry in result]


class PoseDetector:
    def __init__(self, bbox_path, pose_path, device):
        self.boxes = ModelRunner(bbox_path, "cpu") if bbox_path else None
        self.nas = bool(bbox_path and "yolo_nas" in str(bbox_path))
        self.pose = ModelRunner(pose_path, device)
        self.size = (288, 384) if "384" in str(pose_path) else (192, 256)
        if self.pose.shape and all(isinstance(value, int) for value in self.pose.shape[-2:]):
            self.size = tuple(reversed(self.pose.shape[-2:]))

    def detect_boxes(self, rgb):
        if self.boxes is None:
            return np.array([[0, 0, rgb.shape[1], rgb.shape[0]]], dtype=np.float32)
        size = 640
        ratio = size / max(rgb.shape[:2])
        resized = cv2.resize(rgb, (int(rgb.shape[1] * ratio), int(rgb.shape[0] * ratio)))
        image = np.full((size, size, 3), 114, dtype=np.uint8)
        image[:resized.shape[0], :resized.shape[1]] = resized
        output = self.boxes(image.transpose(2, 0, 1)[None])
        if self.nas:
            count, corners, confidence, classes = output
            total = int(count[0, 0])
            selected = (classes[0, :total] == 0) & (confidence[0, :total] > 0.3)
            return corners[0, :total][selected] / ratio
        predictions = np.array(output[0][0], copy=True)
        offset = 0
        for stride in (8, 16, 32):
            cells = size // stride
            count = cells * cells
            yy, xx = np.indices((cells, cells))
            grid = np.stack((xx.ravel(), yy.ravel()), axis=-1)
            chunk = predictions[offset:offset + count]
            chunk[:, :2] = (chunk[:, :2] + grid) * stride
            chunk[:, 2:4] = np.exp(chunk[:, 2:4]) * stride
            offset += count
        confidence = predictions[:, 4] * predictions[:, 5]
        valid = confidence > 0.1
        predictions, confidence = predictions[valid], confidence[valid]
        corners = np.concatenate((predictions[:, :2] - predictions[:, 2:4] / 2,
                                  predictions[:, :2] + predictions[:, 2:4] / 2), axis=1) / ratio
        # YOLOX's published inclusive-pixel IoU convention adds one to the far corner.
        inclusive = corners.copy()
        inclusive[:, 2:] += 1
        keep = nms(torch.from_numpy(inclusive), torch.from_numpy(confidence), 0.45).numpy()
        return corners[keep][confidence[keep] > 0.3]

    def estimate(self, rgb, output_size, body=True, hands=True, face=True):
        boxes = self.detect_boxes(rgb)
        if len(boxes) == 0:
            return {"people": [], "canvas_width": output_size[0], "canvas_height": output_size[1]}
        crops, origins, scales = pose_crops(rgb, boxes, self.size)
        batch = 5 if self.pose.scripted else self.pose.shape[0]
        batch = batch if isinstance(batch, int) and batch > 0 else len(crops)
        distributions = [[], []]
        for start in range(0, len(crops), batch):
            chunk = crops[start:start + batch]
            valid = len(chunk)
            if valid < batch:
                chunk = np.pad(chunk, ((0, batch - valid), (0, 0), (0, 0), (0, 0)))
            output = self.pose(chunk)
            for axis in range(2):
                distributions[axis].append(output[axis][:valid])
        x, y = (np.concatenate(entries) for entries in distributions)
        points, scores = decode_simcc(x, y, origins, scales, self.size)
        return pose_payload(points, scores, (rgb.shape[1], rgb.shape[0]), output_size, body, hands, face)
