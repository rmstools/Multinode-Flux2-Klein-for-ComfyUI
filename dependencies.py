"""Model dependency discovery and explicit user-triggered downloads."""
from __future__ import annotations

import asyncio
import hashlib
import importlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
import webbrowser
from pathlib import Path
from typing import Any
from urllib.parse import urlparse, urljoin
from contextlib import asynccontextmanager

import aiohttp
import folder_paths


_CONFIG_PATH = Path(__file__).with_name("model_dependencies.json")
_JOBS: dict[str, dict[str, Any]] = {}
_DOWNLOAD_TASKS: dict[str, asyncio.Task] = {}
_DOWNLOAD_QUEUE: list[str] = []
_DOWNLOAD_QUEUE_TASK: asyncio.Task | None = None
_ACTIVE_JOB_STATES = {"queued", "downloading", "resuming", "verifying", "pausing", "cancelling"}
_UNFINISHED_JOB_STATES = _ACTIVE_JOB_STATES | {"paused"}
_ALLOWED_DOWNLOAD_HOSTS = {"huggingface.co", "www.huggingface.co"}
_ALLOWED_REPOSITORY_HOSTS = _ALLOWED_DOWNLOAD_HOSTS | {"github.com", "www.github.com"}
_BASE_DEPENDENCIES = ("flux2_klein_9b", "flux2_vae", "qwen3_8b_flux2")
_UPSCALE_DEPENDENCIES = ("seedvr2_7b_int8", "seedvr2_vae_fp16")
_RUNTIME_DEPENDENCIES = ("rms_node_pack",)
_DEPENDENCY_GROUP_ORDER = {"runtime": 0, "base": 1, "upscale": 2, "detected": 3, "loras": 4}

# Resolving one dependency can walk every registered model root (``rglob``), and
# the settings panel polls the status route once per second while a download is
# running. The answer only changes when a file appears on disk, so the probe is
# cached behind a short TTL and invalidated explicitly once a download finishes.
_INSTALLED_CACHE_TTL_SECONDS = 10.0
_INSTALLED_CACHE_LOCK = threading.Lock()
_INSTALLED_CACHE: dict[str, Any] = {}
_INSTALLED_CACHE_AT = 0.0

# Hugging Face always redirects an LFS download to its CDN, so the host that
# actually serves the bytes is never the allow-listed entry point. Checking only
# the initial URL therefore proves nothing about where the file came from. These
# suffixes bound every redirect hop to infrastructure Hugging Face controls.
_ALLOWED_DOWNLOAD_HOST_SUFFIXES = ("huggingface.co", "hf.co")


def _download_host_allowed(host: str | None) -> bool:
    """True when ``host`` is, or is a subdomain of, an allowed download host."""
    normalized = (host or "").strip().lower().rstrip(".")
    return any(
        normalized == suffix or normalized.endswith(f".{suffix}")
        for suffix in _ALLOWED_DOWNLOAD_HOST_SUFFIXES
    )


def _definitions() -> list[dict[str, Any]]:
    try:
        data = json.loads(_CONFIG_PATH.read_text(encoding="utf-8-sig"))
    except Exception:
        return []
    return [item for item in data if isinstance(item, dict) and item.get("id")]


def _safe_relative(value: str) -> Path:
    path = Path(str(value or "").replace("\\", "/"))
    if path.is_absolute() or ".." in path.parts:
        raise ValueError("unsafe dependency path")
    return path


def _category_roots(category: str) -> list[Path]:
    roots: list[Path] = []
    try:
        roots.extend(Path(path).resolve() for path in folder_paths.get_folder_paths(category))
    except Exception:
        pass
    roots.append((Path(folder_paths.models_dir) / category).resolve())
    unique: list[Path] = []
    for root in roots:
        if root not in unique:
            unique.append(root)
    return unique


def _default_category_root(category: str) -> Path:
    normalized = str(category or "models")
    return (Path(folder_paths.models_dir) / normalized).resolve()


def _custom_node_roots() -> list[Path]:
    """Use ComfyUI's configured search paths, including --base-directory."""
    try:
        configured = folder_paths.get_folder_paths("custom_nodes")
    except Exception:
        configured = []
    roots = list(dict.fromkeys(Path(path).resolve() for path in configured))
    if not roots:
        base = getattr(folder_paths, "base_path", Path(folder_paths.__file__).resolve().parent)
        roots.append((Path(base) / "custom_nodes").resolve())
    return roots


def _complete_model_file(path: Path) -> bool:
    # Model discovery must never see staging files, even after a server restart.
    if path.name.startswith(".") or any(
        part == ".cache" or part.lower().endswith((".part", ".tmp", ".incomplete", ".crdownload"))
        or (part.startswith(".") and ".previous-" in part) for part in path.parts
    ):
        return False
    try:
        return path.is_file() and path.stat().st_size > 0
    except OSError:
        return False


def _find_standard_file(category: str, filename: str) -> Path | None:
    wanted = _safe_relative(filename).as_posix().lower()
    wanted_name = Path(wanted).name
    try:
        names = folder_paths.get_filename_list(category)
    except Exception:
        names = []
    for name in names:
        normalized = str(name).replace("\\", "/").lower()
        if normalized != wanted and Path(normalized).name != wanted_name:
            continue
        try:
            full = folder_paths.get_full_path(category, name)
        except Exception:
            full = None
        if full and _complete_model_file(Path(full)):
            return Path(full).resolve()
    for root in _category_roots(category):
        direct = root / _safe_relative(filename)
        if _complete_model_file(direct):
            return direct.resolve()
        if root.is_dir():
            for candidate in root.rglob(Path(filename).name):
                if _complete_model_file(candidate):
                    return candidate.resolve()
    return None


def _find_standard_variant(category: str, tokens: list[str], suffix: str) -> Path | None:
    normalized_tokens = tuple(str(token).strip().lower() for token in tokens if str(token).strip())
    if not normalized_tokens:
        return None
    for root in _category_roots(category):
        if not root.is_dir():
            continue
        for candidate in root.rglob("*"):
            if (candidate.suffix.lower() == suffix.lower()
                    and all(token in candidate.name.lower() for token in normalized_tokens)
                    and _complete_model_file(candidate)):
                return candidate.resolve()
    return None


def _target_for(item: dict[str, Any]) -> Path:
    storage = item.get("storage")
    if storage == "custom_node":
        relative = _safe_relative(item.get("folder", ""))
        candidates = [root / relative for root in _custom_node_roots()]
        return next((path.resolve() for path in candidates if path.is_dir()), candidates[0].resolve())
    root = _default_category_root(str(item.get("category") or "models"))
    if storage == "comfy_snapshot":
        return (root / _safe_relative(item.get("folder", ""))).resolve()
    return (root / _safe_relative(item.get("filename", ""))).resolve()


def _installed_path(item: dict[str, Any]) -> Path | None:
    storage = item.get("storage")
    if storage == "custom_node":
        target = _target_for(item)
        marker = _safe_relative(item.get("marker_file", "__init__.py"))
        module_name = str(item.get("module") or "").strip()

        def usable(candidate: Path) -> Path | None:
            if not (candidate / marker).is_file():
                return None
            if _custom_node_compatibility_issue(item, candidate):
                return None
            if module_name:
                try:
                    importlib.import_module(module_name)
                except Exception:
                    return None
            return candidate.resolve()

        direct = usable(target)
        if direct is not None:
            return direct
        for custom_root in _custom_node_roots():
            if custom_root.is_dir():
                for candidate in custom_root.iterdir():
                    if candidate.is_dir():
                        installed = usable(candidate)
                        if installed is not None:
                            return installed
        return None
    if storage == "comfy":
        category = str(item.get("category") or "")
        return _find_standard_file(category, str(item.get("filename") or "")) or _find_standard_variant(
            category, list(item.get("variant_tokens") or []), Path(str(item.get("filename") or "")).suffix
        )
    if storage == "comfy_snapshot":
        required = [str(name) for name in item.get("required_files", [])]
        for root in _category_roots(str(item.get("category") or "")):
            folders = [root / _safe_relative(item.get("folder", ""))]
            if item.get("allow_root"):
                folders.insert(0, root)
            for folder in folders:
                if folder.is_dir() and required and all(_complete_model_file(folder / _safe_relative(name)) for name in required):
                    return folder.resolve()
    return None


def _custom_node_compatibility_issue(item: dict[str, Any], candidate: Path) -> str:
    """Explain why an installed custom-node folder cannot satisfy its API contract."""
    if item.get("storage") != "custom_node" or not candidate.is_dir():
        return ""
    manifest_name = str(item.get("api_manifest") or "").strip()
    required_classes = {str(value) for value in item.get("required_node_classes", []) if str(value)}
    minimum_version = int(item.get("min_api_version") or 0)
    if not manifest_name and not required_classes and minimum_version <= 0:
        return ""
    if not manifest_name and minimum_version > 0:
        return "custom-node API manifest is not declared"
    if manifest_name:
        manifest_path = candidate / _safe_relative(manifest_name)
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
        except Exception:
            return f"missing or invalid {manifest_name}"
        if not isinstance(manifest, dict):
            return f"invalid {manifest_name}: expected an object"
        api_version = manifest.get("api_version", 0)
        if isinstance(api_version, bool) or not isinstance(api_version, int) or api_version < 0:
            return f"invalid {manifest_name}: api_version must be a non-negative integer"
        if api_version < minimum_version:
            return f"RMS API {api_version} is installed; API {minimum_version}+ is required"
        class_names = manifest.get("node_classes", [])
        if not isinstance(class_names, list) or any(not isinstance(value, str) for value in class_names):
            return f"invalid {manifest_name}: node_classes must be a list of names"
        declared_classes = set(class_names)
        missing_declared = sorted(required_classes - declared_classes)
        if missing_declared:
            return "RMS API manifest is missing: " + ", ".join(missing_declared)
    try:
        import nodes as comfy_nodes
        runtime_classes = set(getattr(comfy_nodes, "NODE_CLASS_MAPPINGS", {}))
    except Exception:
        runtime_classes = set()
    missing_runtime = sorted(required_classes - runtime_classes)
    if missing_runtime:
        label = str(item.get("label") or item.get("folder") or "RMS")
        return f"restart ComfyUI after installing/updating {label}; unavailable nodes: " + ", ".join(missing_runtime)
    return ""


def invalidate_installed_cache() -> None:
    """Drop the cached filesystem probes (a download just changed the disk)."""
    global _INSTALLED_CACHE_AT
    with _INSTALLED_CACHE_LOCK:
        _INSTALLED_CACHE.clear()
        _INSTALLED_CACHE_AT = 0.0


def _installed_path_cached(item: dict[str, Any]) -> Path | None:
    """``_installed_path`` with a short TTL, for the poll-driven status routes.

    Callers that must observe the disk exactly as it is right now (starting a
    download) keep using :func:`_installed_path` directly.
    """
    global _INSTALLED_CACHE_AT
    dependency_id = str(item.get("id") or "")
    if not dependency_id:
        return _installed_path(item)
    now = time.monotonic()
    with _INSTALLED_CACHE_LOCK:
        if now - _INSTALLED_CACHE_AT >= _INSTALLED_CACHE_TTL_SECONDS:
            _INSTALLED_CACHE.clear()
            _INSTALLED_CACHE_AT = now
        if dependency_id in _INSTALLED_CACHE:
            return _INSTALLED_CACHE[dependency_id]
        cache_at = _INSTALLED_CACHE_AT
    resolved = _installed_path(item)
    with _INSTALLED_CACHE_LOCK:
        if cache_at == _INSTALLED_CACHE_AT:
            _INSTALLED_CACHE[dependency_id] = resolved
    return resolved


def _required_file_status(item: dict[str, Any], installed: Path | None) -> list[dict[str, Any]]:
    if not item.get("manual_install"):
        return []
    target = installed or _target_for(item)
    return [
        {
            "name": name,
            "installed": _complete_model_file(target / _safe_relative(name)),
        }
        for name in (str(value) for value in item.get("required_files", []))
    ]


def dependency_status() -> dict[str, Any]:
    items = []
    definitions = _definitions()
    definitions.sort(key=_dependency_sort_key)
    for definition in definitions:
        # Snapshot the job before probing disk: a download can finish in the
        # event loop while this status request scans files in a worker thread.
        job = next(
            (
                dict(value) for value in reversed(list(_JOBS.values()))
                if value.get("dependency_id") == definition["id"]
            ),
            None,
        )
        installed = _installed_path_cached(definition)
        compatibility_issue = _custom_node_compatibility_issue(definition, installed or _target_for(definition))
        if job and job.get("status") in _UNFINISHED_JOB_STATES:
            installed = None
        items.append({
            "id": definition["id"],
            "label": definition.get("label") or definition["id"],
            "required": definition.get("required", True),
            "installed": installed is not None,
            "path": str(installed or _target_for(definition)),
            "source": definition.get("url") or (f"https://huggingface.co/{definition.get('repo_id')}" if definition.get("repo_id") else ""),
            "repository": _repository_url(definition),
            "terms_url": definition.get("terms_url", ""),
            "size_bytes": definition.get("size_bytes"),
            "download_url": _manual_download_url(definition),
            "install_note": str(definition.get("install_note") or ""),
            "compatibility_issue": compatibility_issue,
            "category": definition.get("category") or "other",
            "group": _dependency_group(definition),
            "installable": definition.get("storage") != "custom_node" and not definition.get("manual_install"),
            "manual_install": bool(definition.get("manual_install")),
            "download_controls": definition.get("storage") == "comfy" and not definition.get("manual_install"),
            "required_files": _required_file_status(definition, installed),
            "job": dict(job) if job else None,
        })
    return {"ok": True, "dependencies": items}


def controlnet_model_options() -> dict[str, list[str]]:
    """Expose only ControlNet editor models whose required local files exist."""
    definitions = {str(item["id"]): item for item in _definitions()}

    def installed(dependency_id: str) -> bool:
        item = definitions.get(dependency_id)
        return item is not None and _installed_path_cached(item) is not None

    pose_ready = installed("dwpose_estimator") and installed("dwpose_bbox")
    depth_ready = installed("depth_anything_3_mono_large")
    return {
        "pose": ["dw-ll_ucoco_384_bs5.torchscript.pt"] if pose_ready else [],
        "depth": ["depth_anything_3"] if depth_ready else [],
        "depth_ckpt": ["depth_anything_3_mono_large.safetensors"] if depth_ready else [],
        "rmbg": ["RMBG-2.0"] if installed("rmbg_2") else [],
    }


def faceswap_model_options() -> dict[str, list[str]]:
    """Expose only Face Swap detector choices whose checkpoints exist locally."""
    definitions = {str(item["id"]): item for item in _definitions()}

    def installed(dependency_id: str) -> bool:
        item = definitions.get(dependency_id)
        return item is not None and _installed_path_cached(item) is not None

    return {
        "face_detector": ["YOLOv8-M Face — Balanced"] if installed("faceswap_yolov8m_detector") else [],
        "detailed_face_detector": ["SegFace Swin-B LaPa 512 — Face Detail"] if installed("faceswap_segface_swinb_lapa") else [],
    }


def _dependency_group(item: dict[str, Any]) -> str:
    dependency_id = str(item.get("id") or "")
    if dependency_id in _RUNTIME_DEPENDENCIES:
        return "runtime"
    if dependency_id in _BASE_DEPENDENCIES:
        return "base"
    if dependency_id in _UPSCALE_DEPENDENCIES:
        return "upscale"
    if str(item.get("category") or "").lower() == "loras":
        return "loras"
    return "detected"


def _dependency_sort_key(item: dict[str, Any]) -> tuple[int, int]:
    group = _dependency_group(item)
    dependency_id = str(item.get("id") or "")
    if group == "runtime":
        return _DEPENDENCY_GROUP_ORDER[group], _RUNTIME_DEPENDENCIES.index(dependency_id)
    if group == "base":
        return _DEPENDENCY_GROUP_ORDER[group], _BASE_DEPENDENCIES.index(dependency_id)
    if group == "upscale":
        return _DEPENDENCY_GROUP_ORDER[group], _UPSCALE_DEPENDENCIES.index(dependency_id)
    if group == "loras":
        return _DEPENDENCY_GROUP_ORDER[group], 0
    category = str(item.get("category") or "").lower()
    identity = " ".join(
        str(item.get(key) or "").lower()
        for key in ("id", "label", "filename")
    )
    if category == "diffusion_models" or " dit " in f" {identity} ":
        return _DEPENDENCY_GROUP_ORDER[group], 0
    if category in {"text_encoders", "clip"}:
        return _DEPENDENCY_GROUP_ORDER[group], 1
    if category == "vae" or "vae" in identity:
        return _DEPENDENCY_GROUP_ORDER[group], 2
    return _DEPENDENCY_GROUP_ORDER[group], 3


def _repository_url(item: dict[str, Any]) -> str:
    repository = str(item.get("repository") or "").strip()
    if repository:
        return repository
    repo_id = str(item.get("repo_id") or "").strip().strip("/")
    if repo_id:
        return f"https://huggingface.co/{repo_id}"
    parsed = urlparse(str(item.get("url") or ""))
    parts = [part for part in parsed.path.split("/") if part]
    if parsed.hostname in _ALLOWED_DOWNLOAD_HOSTS and len(parts) >= 2:
        return f"https://huggingface.co/{parts[0]}/{parts[1]}"
    if parsed.hostname in {"github.com", "www.github.com"} and len(parts) >= 2:
        return f"https://github.com/{parts[0]}/{parts[1]}"
    return ""


def _manual_download_url(item: dict[str, Any]) -> str:
    download_url = str(item.get("download_url") or "").strip()
    parsed = urlparse(download_url)
    if parsed.scheme != "https" or parsed.hostname not in _ALLOWED_REPOSITORY_HOSTS:
        return ""
    return download_url


def open_dependency_folder(dependency_id: str) -> str:
    item = next((entry for entry in _definitions() if entry["id"] == dependency_id), None)
    if item is None:
        raise KeyError(dependency_id)
    installed = _installed_path(item)
    target = installed or _target_for(item)
    folder = target if target.is_dir() else target.parent
    folder.mkdir(parents=True, exist_ok=True)
    if os.name == "nt":
        subprocess.Popen(["explorer.exe", str(folder)])
    elif sys.platform == "darwin":
        subprocess.Popen(["open", str(folder)])
    else:
        subprocess.Popen(["xdg-open", str(folder)])
    return str(folder)


def open_dependency_repository(dependency_id: str) -> str:
    item = next((entry for entry in _definitions() if entry["id"] == dependency_id), None)
    if item is None:
        raise KeyError(dependency_id)
    repository = _repository_url(item)
    parsed = urlparse(repository)
    if parsed.scheme != "https" or parsed.hostname not in _ALLOWED_REPOSITORY_HOSTS:
        raise ValueError("repository URL is not allowed")
    if os.name == "nt":
        os.startfile(repository)  # type: ignore[attr-defined]
    else:
        webbrowser.open(repository, new=2)
    return repository


def open_dependency_download(dependency_id: str) -> str:
    item = next((entry for entry in _definitions() if entry["id"] == dependency_id), None)
    if item is None:
        raise KeyError(dependency_id)
    download_url = _manual_download_url(item)
    if not download_url:
        raise ValueError("download URL is not declared")
    if os.name == "nt":
        os.startfile(download_url)  # type: ignore[attr-defined]
    else:
        webbrowser.open(download_url, new=2)
    return download_url


@asynccontextmanager
async def _download_response(session, url: str, *, offset: int = 0):
    """Validate each redirect before connecting to its destination."""
    for _ in range(11):
        parsed = urlparse(url)
        if (parsed.scheme != "https" or not _download_host_allowed(parsed.hostname)
                or parsed.username is not None or parsed.password is not None
                or parsed.port not in (None, 443)):
            raise ValueError("download redirected to a disallowed URL")
        options = {"headers": {"Range": f"bytes={offset}-"}} if offset else {}
        async with session.get(url, allow_redirects=False, **options) as response:
            if response.status in (301, 302, 303, 307, 308):
                location = response.headers.get("Location")
                if not location:
                    raise RuntimeError("download redirect has no Location")
                url = urljoin(url, location)
                continue
            if response.status not in ({200, 206, 416} if offset else {200}):
                raise RuntimeError(f"download failed: HTTP {response.status}")
            yield response
            return
    raise RuntimeError("download exceeded redirect limit")


def _temporary_download(item: dict[str, Any], job: dict[str, Any]) -> Path:
    target = _target_for(item)
    return target.with_name(f".{target.name}.{job['id']}.part")


async def _download_file(item: dict[str, Any], job: dict[str, Any]) -> None:
    url = str(item.get("url") or "")
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in _ALLOWED_DOWNLOAD_HOSTS:
        raise ValueError("download URL is not allowed")
    target = _target_for(item)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = _temporary_download(item, job)
    digest = hashlib.sha256()
    timeout = aiohttp.ClientTimeout(total=None, connect=60, sock_read=300)
    try:
        offset = temporary.stat().st_size if temporary.exists() else 0
        job["downloaded"] = offset
        if offset:
            job["status"] = "resuming"
            with open(temporary, "rb") as handle:
                while chunk := handle.read(1024 * 1024):
                    digest.update(chunk)
                    await asyncio.sleep(0)  # Pause/cancel also work during the local checksum pass.
        job["status"] = "downloading"
        async with aiohttp.ClientSession(timeout=timeout, auto_decompress=False, headers={"Accept-Encoding": "identity"}) as session:
            async with _download_response(session, url, offset=offset) as response:
                length = int(response.headers.get("content-length") or 0)
                if response.status == 206:
                    match = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", response.headers.get("Content-Range", ""))
                    if not match:
                        raise RuntimeError("Invalid Content-Range while resuming download")
                    start, end, total = map(int, match.groups())
                    if (start != offset or end < start or end >= total
                            or (length and length != end - start + 1)
                            or (job["total"] and total != job["total"])):
                        raise RuntimeError("Download range does not match the saved file")
                    job["total"] = total
                elif response.status == 416:
                    if response.headers.get("Content-Range") != f"bytes */{offset}":
                        raise RuntimeError("Saved download size no longer matches the server")
                    job["total"] = offset
                else:
                    # A server may ignore Range. Start fresh rather than append a full file.
                    offset = 0
                    digest = hashlib.sha256()
                    job["downloaded"] = 0
                    job["total"] = length
                with open(temporary, "ab" if offset else "wb") as handle:
                    async for chunk in response.content.iter_chunked(8 * 1024 * 1024):
                        if response.status == 416:
                            break  # Error-response text is not model data.
                        handle.write(chunk)
                        digest.update(chunk)
                        job["downloaded"] += len(chunk)
        job["status"] = "verifying"
        if not job["downloaded"] or (job["total"] and job["downloaded"] != job["total"]):
            raise RuntimeError("Incomplete download: received size does not match the expected file")
        expected = str(item.get("sha256") or "").lower()
        actual = digest.hexdigest().lower()
        if expected:
            if actual != expected:
                raise RuntimeError("SHA-256 verification failed")
        else:
            # Not fatal (a user may add their own entry), but never silent:
            # print the real hash so it can be pinned in one copy/paste.
            print(
                f"[Multinode] WARNING: dependency {item.get('id')!r} has no sha256 in "
                f"model_dependencies.json — the download was NOT integrity-checked.\n"
                f"            Pin it by adding: \"sha256\": \"{actual}\""
            )
        os.replace(temporary, target)
    finally:
        if temporary.exists() and job.get("status") != "pausing":
            temporary.unlink(missing_ok=True)


async def _download_snapshot(item: dict[str, Any], job: dict[str, Any]) -> None:
    target = _target_for(item)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(f".{target.name}.{job['id']}.part")
    if temporary.exists():
        shutil.rmtree(temporary, ignore_errors=True)
    temporary.mkdir(parents=True, exist_ok=True)
    backup = target.with_name(f".{target.name}.previous-{job['id']}")
    try:
        from huggingface_hub import snapshot_download
        await asyncio.to_thread(
            snapshot_download,
            repo_id=str(item["repo_id"]),
            revision=str(item.get("revision") or "").strip() or None,
            local_dir=str(temporary),
            allow_patterns=list(item.get("allow_patterns") or []),
        )
        job["status"] = "verifying"
        required = [str(name) for name in item.get("required_files", [])]
        if not required or not all((temporary / _safe_relative(name)).is_file() and (temporary / _safe_relative(name)).stat().st_size > 0 for name in required):
            raise RuntimeError("downloaded repository is missing required files")
        # Swap through a backup instead of deleting first. Removing the existing
        # folder up front means a crash between the delete and the move leaves
        # the user with neither the old nor the new model — an expensive loss
        # for a multi-gigabyte download.
        had_previous = target.exists()
        if had_previous:
            if backup.exists():
                shutil.rmtree(backup, ignore_errors=True)
            os.replace(target, backup)
        try:
            os.replace(temporary, target)
        except Exception:
            if had_previous and not target.exists():
                os.replace(backup, target)  # put the working version back
            raise
    finally:
        if temporary.exists():
            shutil.rmtree(temporary, ignore_errors=True)
        # Only reached once the new snapshot is in place (or was restored).
        if backup.exists():
            shutil.rmtree(backup, ignore_errors=True)


async def _run_job(item: dict[str, Any], job: dict[str, Any]) -> None:
    job["status"] = "resuming" if job["downloaded"] else "downloading"
    try:
        if item.get("storage") == "comfy_snapshot":
            await _download_snapshot(item, job)
        else:
            await _download_file(item, job)
        job["status"] = "complete"
    except asyncio.CancelledError:
        job["status"] = "paused" if job.get("status") == "pausing" else "cancelled"
    except Exception as exc:
        job["status"] = "error"
        job["error"] = str(exc)
    finally:
        # The download either landed a file or left a partial one behind; in
        # both cases the cached probe is now stale, and the settings panel is
        # polling right at this moment.
        invalidate_installed_cache()
        if _DOWNLOAD_TASKS.get(job["id"]) is asyncio.current_task():
            _DOWNLOAD_TASKS.pop(job["id"], None)


async def _run_download_queue() -> None:
    while _DOWNLOAD_QUEUE:
        # Finish downloads the user started before Install all before taking a slot.
        active = [task for task in _DOWNLOAD_TASKS.values() if task is not None and not task.done()]
        if active:
            await asyncio.gather(*(asyncio.shield(task) for task in active), return_exceptions=True)
            continue
        job_id = _DOWNLOAD_QUEUE.pop(0)
        job = _JOBS.get(job_id)
        if job is None or job["status"] != "queued":
            continue
        item = next((entry for entry in _definitions() if entry["id"] == job["dependency_id"]), None)
        if item is None:
            job.update(status="error", error="dependency definition no longer exists")
            continue
        try:
            installed = await asyncio.to_thread(_installed_path, item)
        except Exception as exc:
            if job["status"] == "queued":
                job.update(status="error", error=str(exc))
            continue
        # Pause/cancel can arrive while the filesystem probe is in progress.
        if job["status"] != "queued":
            continue
        if installed is not None:
            job["status"] = "complete"
            invalidate_installed_cache()
            continue
        task = asyncio.create_task(_run_job(item, job))
        _DOWNLOAD_TASKS[job_id] = task
        await asyncio.gather(asyncio.shield(task), return_exceptions=True)


def _schedule_download(item: dict[str, Any], job: dict[str, Any]) -> None:
    global _DOWNLOAD_QUEUE_TASK
    queue_running = _DOWNLOAD_QUEUE_TASK is not None and not _DOWNLOAD_QUEUE_TASK.done()
    if job.get("sequential") or queue_running:
        job.update(status="queued", sequential=True)
        if job["id"] not in _DOWNLOAD_QUEUE:
            _DOWNLOAD_QUEUE.append(job["id"])
        if not queue_running:
            _DOWNLOAD_QUEUE_TASK = asyncio.create_task(_run_download_queue())
    else:
        job["status"] = "resuming" if job["downloaded"] else "queued"
        _DOWNLOAD_TASKS[job["id"]] = asyncio.create_task(_run_job(item, job))


async def control_download(dependency_id: str, job_id: str, action: str) -> dict[str, Any]:
    if action not in {"pause", "resume", "cancel"}:
        raise ValueError("unknown download action")
    item = next((entry for entry in _definitions() if entry["id"] == dependency_id), None)
    job = _JOBS.get(job_id)
    if item is None or job is None or job.get("dependency_id") != dependency_id:
        raise KeyError("download job not found; refresh its status")
    if item.get("storage") != "comfy" or item.get("manual_install"):
        raise ValueError("this download is not controlled by Multinode")
    state = job["status"]
    if action == "resume":
        if state == "paused":
            _schedule_download(item, job)
        return dict(job)
    if state not in _UNFINISHED_JOB_STATES or (action == "pause" and state in {"paused", "verifying", "cancelling"}):
        return dict(job)
    job["status"] = "pausing" if action == "pause" else "cancelling"
    task = _DOWNLOAD_TASKS.get(job_id)
    if task is not None:
        if state not in {"pausing", "cancelling"}:
            task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        if _DOWNLOAD_TASKS.get(job_id) is task:
            _DOWNLOAD_TASKS.pop(job_id, None)
    # A queued task can be cancelled before entering _run_job's try/finally.
    if job["status"] == "pausing":
        job["status"] = "paused"
    if job["status"] in {"cancelling", "cancelled"}:
        _temporary_download(item, job).unlink(missing_ok=True)
        job.update(status="cancelled", downloaded=0, total=0, error="")
    invalidate_installed_cache()
    return dict(job)


def start_download(dependency_id: str) -> dict[str, Any]:
    item = next((entry for entry in _definitions() if entry["id"] == dependency_id), None)
    if item is None:
        raise KeyError(dependency_id)
    if item.get("storage") == "custom_node":
        raise ValueError("install this custom node manually from its repository")
    if item.get("manual_install"):
        raise ValueError("download this dependency manually from its repository")
    active = next((value for value in _JOBS.values() if value.get("dependency_id") == dependency_id and value.get("status") in _UNFINISHED_JOB_STATES), None)
    if active:
        return dict(active)
    installed = _installed_path(item)
    if installed is not None:
        return {"id": "", "dependency_id": dependency_id, "status": "complete", "downloaded": 0, "total": 0}
    job = _new_download_job(dependency_id)
    _schedule_download(item, job)
    return dict(job)


def _new_download_job(dependency_id: str) -> dict[str, Any]:
    # Retrying a download used to append a new record forever, and the status
    # route scans the whole dict on every one-second poll. Only the newest
    # terminal record per dependency carries information (the panel shows its
    # error and offers "Retry"), so drop this dependency's finished records
    # before adding the replacement. That bounds _JOBS by the number of
    # declared dependencies instead of by the number of retries.
    for stale_id in [
        key for key, value in _JOBS.items()
        if value.get("dependency_id") == dependency_id
        and value.get("status") in {"complete", "error", "cancelled"}
    ]:
        _JOBS.pop(stale_id, None)
        _DOWNLOAD_TASKS.pop(stale_id, None)
    job_id = uuid.uuid4().hex
    job = {"id": job_id, "dependency_id": dependency_id, "status": "queued", "downloaded": 0, "total": 0, "error": ""}
    _JOBS[job_id] = job
    return job


async def start_all_downloads(ids: set[str] | None = None) -> dict[str, Any]:
    definitions = sorted(_definitions(), key=_dependency_sort_key)
    candidates = [item for item in definitions
                  if item.get("storage") in {"comfy", "comfy_snapshot"} and not item.get("manual_install")]
    if ids is not None:
        candidates = [item for item in candidates if item["id"] in ids]
    missing = await asyncio.to_thread(lambda: [item for item in candidates if _installed_path(item) is None])
    queued = []
    for item in missing:
        if any(job.get("dependency_id") == item["id"] and job.get("status") in _UNFINISHED_JOB_STATES
               for job in _JOBS.values()):
            continue
        job = _new_download_job(item["id"])
        job["sequential"] = True
        _schedule_download(item, job)
        queued.append(dict(job))
    return {"ok": True, "jobs": queued}
