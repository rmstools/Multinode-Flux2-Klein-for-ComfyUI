"""Small, optional-dependency system statistics provider for Multinode.

The frontend polls this module only while the statistics toolbar is visible.
It intentionally has no dependency on a third-party ComfyUI custom node.
"""
from __future__ import annotations

import threading
from typing import Any

_NVML_LOCK = threading.Lock()
_NVML_INITIALIZED = False


def _device_name(value: Any) -> str:
    return value.decode("utf-8", errors="replace") if isinstance(value, bytes) else str(value)


def _gpu_stats() -> list[dict[str, float | int | str | None]]:
    """Read NVIDIA metrics when NVML is available; otherwise return no GPUs."""
    global _NVML_INITIALIZED
    try:
        import pynvml  # type: ignore[import-not-found]
    except ImportError:
        return []
    try:
        with _NVML_LOCK:
            if not _NVML_INITIALIZED:
                pynvml.nvmlInit()
                _NVML_INITIALIZED = True
        result: list[dict[str, float | int | str | None]] = []
        for index in range(pynvml.nvmlDeviceGetCount()):
            try:
                handle = pynvml.nvmlDeviceGetHandleByIndex(index)
                name = _device_name(pynvml.nvmlDeviceGetName(handle))
            except pynvml.NVMLError:
                continue
            gpu = {"name": name, "gpu_utilization": None, "gpu_temperature": None,
                   "vram_total": None, "vram_used": None, "vram_used_percent": None}
            try:
                memory = pynvml.nvmlDeviceGetMemoryInfo(handle)
                total, used = int(memory.total), int(memory.used)
                gpu.update(vram_total=total, vram_used=used,
                           vram_used_percent=(used * 100.0 / total) if total else None)
            except pynvml.NVMLError:
                pass
            try:
                gpu["gpu_utilization"] = float(pynvml.nvmlDeviceGetUtilizationRates(handle).gpu)
            except pynvml.NVMLError:
                pass
            try:
                gpu["gpu_temperature"] = float(pynvml.nvmlDeviceGetTemperature(handle, pynvml.NVML_TEMPERATURE_GPU))
            except pynvml.NVMLError:
                pass
            result.append(gpu)
        return result
    except pynvml.NVMLError:  # Driver/NVML failures must never affect generation.
        return []


def read_system_stats() -> dict[str, Any]:
    """Return the small, JSON-safe contract consumed by Multinode's toolbar."""
    result: dict[str, Any] = {
        "cpu_utilization": None,
        "ram_total": None,
        "ram_used": None,
        "ram_used_percent": None,
        "gpus": _gpu_stats(),
    }
    try:
        import psutil  # type: ignore[import-not-found]

        memory = psutil.virtual_memory()
        result.update({
            "cpu_utilization": float(psutil.cpu_percent(interval=None)),
            "ram_total": int(memory.total),
            "ram_used": int(memory.used),
            "ram_used_percent": float(memory.percent),
        })
    except Exception:  # psutil is optional; keep the toolbar informative.
        pass
    return result
