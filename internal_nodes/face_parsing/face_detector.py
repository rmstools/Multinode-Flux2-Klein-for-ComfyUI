"""Local inference for the YOLOv8 face checkpoint graph.

Copyright (c) 2026 RMS. MIT license, as provided in ../../licenses/RMS-MIT.txt.
Independent implementation using PyTorch operators and checkpoint metadata.
No Ultralytics Python module is imported or executed. Checkpoint/model rights
remain separate from this implementation's license.
"""
from pathlib import Path
from types import SimpleNamespace

import cv2
import numpy as np
import torch
from torch import nn
from torchvision.ops import nms


class Conv(nn.Module):
    def forward(self, image):
        result = self.conv(image)
        if "bn" in self._modules:
            result = self.bn(result)
        return self.act(result)


class Bottleneck(nn.Module):
    def forward(self, image):
        result = self.cv2(self.cv1(image))
        return result + image if self.add else result


class C2f(nn.Module):
    def forward(self, image):
        parts = list(self.cv1(image).split(self.c, dim=1))
        for block in self.m:
            parts.append(block(parts[-1]))
        return self.cv2(torch.cat(parts, dim=1))


class SPPF(nn.Module):
    def forward(self, image):
        levels = [self.cv1(image)]
        for _ in range(3):
            levels.append(self.m(levels[-1]))
        return self.cv2(torch.cat(levels, dim=1))


class Concat(nn.Module):
    def forward(self, tensors):
        return torch.cat(tensors, dim=self.d)


class DFL(nn.Module):
    def forward(self, bins):
        batch, _, count = bins.shape
        probabilities = bins.reshape(batch, 4, self.c1, count).softmax(dim=2)
        positions = self.conv.weight.reshape(1, 1, self.c1, 1)
        return (probabilities * positions).sum(dim=2)


class Detect(nn.Module):
    def forward(self, levels):
        predictions = []
        for index, feature in enumerate(levels):
            batch, _, height, width = feature.shape
            distances = self.dfl(self.cv2[index](feature).reshape(batch, 4 * self.reg_max, -1))
            yy, xx = torch.meshgrid(
                torch.arange(height, device=feature.device, dtype=feature.dtype),
                torch.arange(width, device=feature.device, dtype=feature.dtype), indexing="ij")
            anchors = torch.stack((xx.flatten() + 0.5, yy.flatten() + 0.5))[None]
            low = anchors - distances[:, :2]
            high = anchors + distances[:, 2:]
            boxes = torch.cat(((low + high) / 2, high - low), dim=1) * float(self.stride[index])
            scores = self.cv3[index](feature).reshape(batch, self.nc, -1).sigmoid()
            predictions.append(torch.cat((boxes, scores), dim=1))
        return torch.cat(predictions, dim=2)


class DetectionModel(nn.Module):
    def forward(self, image):
        outputs = []
        result = image
        for layer in self.model:
            connections = layer.f
            if isinstance(connections, int):
                inputs = result if connections == -1 else outputs[connections]
            else:
                inputs = [result if entry == -1 else outputs[entry] for entry in connections]
            result = layer(inputs)
            outputs.append(result)
        return result


class TrainingMetadata:
    """Unused checkpoint state; intentionally has no training implementation."""


def load_checkpoint(path, device="cpu"):
    # Deserialize only these known data containers/operators. Never import a
    # pickle-specified module or fall back to unrestricted torch.load.
    aliases = {
        "conv.Conv": Conv, "conv.Concat": Concat, "block.Bottleneck": Bottleneck,
        "block.C2f": C2f, "block.SPPF": SPPF, "block.DFL": DFL, "head.Detect": Detect,
    }
    allowed = [nn.Conv2d, nn.BatchNorm2d, nn.SiLU, nn.Sequential, nn.ModuleList,
               nn.MaxPool2d, nn.Upsample, nn.BCEWithLogitsLoss, set]
    allowed += [(cls, "ultralytics.nn.modules." + name) for name, cls in aliases.items()]
    # Early YOLOv8 checkpoints used a single modules.py rather than submodules.
    allowed += [(cls, "ultralytics.nn.modules." + name.split(".")[-1]) for name, cls in aliases.items()]
    allowed.append((DetectionModel, "ultralytics.nn.tasks.DetectionModel"))
    allowed += [(TrainingMetadata, "ultralytics.utils.loss.v8DetectionLoss"),
                (nn.Module, "ultralytics.utils.loss.BboxLoss"),
                (nn.Module, "ultralytics.utils.tal.TaskAlignedAssigner"),
                (SimpleNamespace, "ultralytics.utils.IterableSimpleNamespace")]
    with torch.serialization.safe_globals(allowed):
        payload = torch.load(Path(path), map_location="cpu", weights_only=True)
    model = payload.get("ema") or payload.get("model")
    if not isinstance(model, DetectionModel) or not isinstance(model.model[-1], Detect):
        raise ValueError("Expected a YOLOv8 detection checkpoint")
    if model.model[-1].nc != 1:
        raise ValueError("Expected a single-class face detector")
    return model.float().eval().to(device)


def detect_boxes(model, rgb, confidence=0.25, resolution=640):
    height, width = rgb.shape[:2]
    limit = max(320, min(int(resolution), 1280))
    limit = ((limit + 31) // 32) * 32
    ratio = min(limit / height, limit / width)
    resized_w, resized_h = round(width * ratio), round(height * ratio)
    # Rectangular stride-aligned letterbox used by single-image YOLOv8 inference.
    pad_w, pad_h = (limit - resized_w) % 32, (limit - resized_h) % 32
    left, top = round(pad_w / 2 - 0.1), round(pad_h / 2 - 0.1)
    image = cv2.resize(rgb, (resized_w, resized_h), interpolation=cv2.INTER_LINEAR)
    image = cv2.copyMakeBorder(image, top, pad_h - top, left, pad_w - left,
                               cv2.BORDER_CONSTANT, value=(114, 114, 114))
    image = np.ascontiguousarray(image.transpose(2, 0, 1))
    tensor = torch.from_numpy(image).to(device=next(model.parameters()).device, dtype=torch.float32)[None] / 255
    prediction = model(tensor)[0].transpose(0, 1)
    prediction = prediction[prediction[:, 4] > max(0.01, min(float(confidence), 0.99))]
    if prediction.numel() == 0:
        return []
    corners = torch.cat((prediction[:, :2] - prediction[:, 2:4] / 2,
                         prediction[:, :2] + prediction[:, 2:4] / 2), dim=1)
    keep = nms(corners, prediction[:, 4], 0.7)[:300]
    boxes = corners[keep].detach().cpu().numpy()
    boxes[:, (0, 2)] = np.clip((boxes[:, (0, 2)] - left) / ratio, 0, width)
    boxes[:, (1, 3)] = np.clip((boxes[:, (1, 3)] - top) / ratio, 0, height)
    scores = prediction[keep, 4].detach().cpu().tolist()
    return [(float(score), *map(float, box)) for score, box in zip(scores, boxes)
            if box[2] > box[0] and box[3] > box[1]]
