"""RMS Multinode — a single shell/controller node.

The node itself holds no generative logic. It is a frontend-driven mini-app that
loads external API-format workflows from ``RMS_Multinode/workflows/<mode>`` via a
manifest mapping, patches parameters by node id, optionally overrides
model/clip/vae from the node's connected inputs, and submits the result to
ComfyUI's ``/prompt`` queue.

Backend responsibilities are intentionally tiny:
  * register ``RMSMultinode`` (no-op, OUTPUT_NODE) with optional model/clip/vae
    inputs — class name kept for saved-workflow compatibility, display name is
    ``Multinode``;
  * serve the workflow registry and individual workflow templates (with reload);
  * scan model folders for the optional settings dropdowns.
"""
from __future__ import annotations

from .startup_banner import print_logo, print_pack

print_logo()


import asyncio
import base64
import hashlib
from io import BytesIO
import os
import re
import stat
import subprocess
import sys
import threading
import time

from aiohttp import web
import folder_paths
import nodes as comfy_nodes
from PIL import Image, ImageOps
from server import PromptServer

from pathlib import Path

from .internal_nodes import user_assets
from .internal_nodes.editor_queue import editor_queue_middleware
from . import registry
from . import dependencies as model_dependencies
from .bridge_nodes import NODE_CLASS_MAPPINGS as BRIDGE_NODE_CLASS_MAPPINGS
from .bridge_nodes import NODE_DISPLAY_NAME_MAPPINGS as BRIDGE_NODE_DISPLAY_NAME_MAPPINGS
# Bundled editor and workflow nodes have Multinode-specific IDs.
from .internal_nodes import NODE_CLASS_MAPPINGS as INTERNAL_NODE_CLASS_MAPPINGS
from .internal_nodes import NODE_DISPLAY_NAME_MAPPINGS as INTERNAL_NODE_DISPLAY_NAME_MAPPINGS
from .internal_nodes.system_stats import read_system_stats
from .internal_nodes.upscale_batch import register_upscale_batches
from .browser_images import register_browser_images
from .rms_launch import register as register_launch_tools, register_recovery
from comfy.cli_args import args as _comfy_launch_args

register_launch_tools(PromptServer.instance, os.path.dirname(folder_paths.__file__),
                      folder_paths.models_dir, folder_paths.get_output_directory(),
                      folder_paths.get_folder_paths("custom_nodes")[0], bool(_comfy_launch_args.cache_none),
                      bool(getattr(_comfy_launch_args, "disable_dynamic_vram", False) and not getattr(_comfy_launch_args, "enable_dynamic_vram", False)))
_recovery_service = register_recovery(PromptServer.instance, os.path.dirname(folder_paths.__file__), _comfy_launch_args.port)
from .rms_launch.comfy_update import register as register_comfy_updates
register_comfy_updates(PromptServer.instance, os.path.dirname(folder_paths.__file__), _recovery_service)
from .rms_update import register as register_multinode_updates
register_multinode_updates(PromptServer.instance, Path(__file__).resolve().parent,
                           os.path.dirname(folder_paths.__file__), _comfy_launch_args.port)

# Results live in output/Multinode/<mode>; manual Compose exports use Saved images.
_OUTPUT_SUBROOT = "Multinode"
_OUTPUT_EXTS = (".png", ".jpg", ".jpeg", ".webp")
_GALLERY_THUMB_SIZE = 384
_GALLERY_THUMB_SEMAPHORE = threading.BoundedSemaphore(3)
_GALLERY_DATA_URL_RE = re.compile(r"^data:image/(?P<format>png|jpe?g|webp);base64,(?P<data>.+)$", re.IGNORECASE | re.DOTALL)
_MODEL_SCAN_CACHE_TTL_SECONDS = 10.0
_MODEL_SCAN_CACHE_LOCK = threading.Lock()
_MODEL_SCAN_CACHE: tuple[float, dict[str, list[str]]] | None = None


def _missing_workflow_node_classes(workflow) -> list[str]:
    """Return workflow classes unavailable in this running ComfyUI process."""
    available = set(getattr(comfy_nodes, "NODE_CLASS_MAPPINGS", {}))
    available.update({"RMSMultinode"})
    available.update(BRIDGE_NODE_CLASS_MAPPINGS)
    available.update(INTERNAL_NODE_CLASS_MAPPINGS)
    required = {
        str(node.get("class_type") or "")
        for node in (workflow or {}).values()
        if isinstance(node, dict) and node.get("class_type")
    }
    return sorted(required - available)


# --------------------------------------------------------------------------- #
# HTTP routes                                                                  #
# --------------------------------------------------------------------------- #
# Guard so re-import never double-registers aiohttp routes (which would raise).
if not getattr(PromptServer.instance, "_rms_multinode_routes", False):
    PromptServer.instance._rms_multinode_routes = True
    PromptServer.instance.app.middlewares.append(editor_queue_middleware(PromptServer.instance))
    # ComfyUI recursively imports every .js under WEB_DIRECTORY. Keep private
    # modules/workers outside that discovery root so dynamic imports stay lazy.
    bundled_cards = Path(__file__).resolve().parent / "web" / "multinode" / "preset_cards"

    @PromptServer.instance.routes.get("/multinode/assets/multinode/preset_cards/{mode}/{filename}")
    async def _rms_multinode_card_asset(request):
        mode = request.match_info["mode"]
        try:
            bundled = user_assets.child(bundled_cards, mode)
            if not bundled.is_dir():
                raise web.HTTPNotFound()
            personal = user_assets.child(user_assets.library(folder_paths.get_user_directory(), "preset_cards"), mode)
            path = user_assets.card_asset(bundled, personal, request.match_info["filename"])
        except (ValueError, OSError):
            raise web.HTTPNotFound()
        if path is None:
            raise web.HTTPNotFound()
        return web.FileResponse(path, headers={"Cache-Control": "no-cache"})

    PromptServer.instance.routes.static(
        "/multinode/assets", Path(__file__).resolve().parent / "web")
    register_upscale_batches(PromptServer.instance)
    register_browser_images(PromptServer.instance)
    from .browser_branding import register_browser_branding
    register_browser_branding(PromptServer.instance)

    @PromptServer.instance.routes.get("/multinode/system-stats")
    async def _rms_multinode_system_stats(request):  # noqa: ANN001
        """Return lightweight host metrics for the optional Multinode toolbar."""
        return web.json_response({"ok": True, **await asyncio.to_thread(read_system_stats)})

    def _workflow_user_root(request):
        try:
            path = PromptServer.instance.user_manager.get_request_user_filepath(request, None, create_dir=False)
        except KeyError:
            path = None
        if path is None:
            raise web.HTTPForbidden(text="Unknown ComfyUI profile")
        return Path(path)

    @PromptServer.instance.routes.get("/multinode/registry")
    async def _rms_multinode_registry(request):  # noqa: ANN001
        """List every available mode (re-read from disk so Reload works live)."""
        root = _workflow_user_root(request)
        try:
            return web.json_response({"ok": True, "modes": registry.list_modes(root)})
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    @PromptServer.instance.routes.get("/multinode/workflow")
    async def _rms_multinode_workflow(request):  # noqa: ANN001
        """Return {manifest, workflow} for ?mode=<name>."""
        mode = request.query.get("mode", "")
        try:
            data = registry.get_mode(mode, _workflow_user_root(request))
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=422)
        if data is None:
            return web.json_response({"ok": False, "error": f"unknown mode: {mode}"}, status=404)
        if data.get("workflow") is None:
            return web.json_response(
                {"ok": False, "error": f"workflow.json missing/invalid for mode: {mode}",
                 "manifest": data.get("manifest")},
                status=422,
            )
        return web.json_response({
            "ok": True,
            **data,
            "missing_node_classes": _missing_workflow_node_classes(data.get("workflow")),
        })

    @PromptServer.instance.routes.post("/multinode/workflow/save")
    async def _rms_multinode_workflow_save(request):  # noqa: ANN001
        """Save the mode's graph and editor layout in the active ComfyUI profile."""
        root = _workflow_user_root(request)
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "invalid JSON body"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "JSON body must be an object"}, status=400)
        mode = body.get("mode", "")
        try:
            saved = registry.save_mode_workflow(
                mode,
                body.get("workflow"),
                body.get("ui_workflow"),
                user_root=root,
                **({"base_sha256": body["base_sha256"]} if "base_sha256" in body else {}),
            )
        except FileNotFoundError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=404)
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=422)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": f"save failed: {exc}"}, status=500)
        return web.json_response({"ok": True, **saved})

    @PromptServer.instance.routes.post("/multinode/workflow/reset")
    async def _rms_multinode_workflow_reset(request):
        root = _workflow_user_root(request)
        mode = request.query.get("mode", "")
        try:
            registry.reset_mode_workflow(mode, user_root=root)
        except FileNotFoundError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=404)
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=422)
        return web.json_response({"ok": True})

    def _is_link_or_reparse_directory(path: str) -> bool:
        """Do not recurse through nested links, junctions, or mount points.

        A registered ComfyUI model root may itself be a user-managed link; that
        is valid and is resolved once by ``_scan_dir``. What must be avoided is
        following links *inside* that root, because they can create cycles or
        unexpectedly crawl another large model library.
        """
        try:
            if os.path.islink(path):
                return True
            attributes = getattr(os.lstat(path), "st_file_attributes", 0)
            return bool(attributes & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400))
        except OSError:
            return True

    def _scan_dir(base_path, exts):
        """Safely scan one model root and return relative matching filenames."""
        base = os.path.realpath(os.fspath(base_path))
        if not os.path.isdir(base):
            return []
        suffixes = tuple(str(ext).lower() for ext in exts)
        found = []
        for root, directories, files in os.walk(base, topdown=True, followlinks=False):
            # ``followlinks=False`` does not protect all Windows reparse-point
            # variants consistently, so prune those explicitly as well.
            directories[:] = [
                directory
                for directory in directories
                if not _is_link_or_reparse_directory(os.path.join(root, directory))
            ]
            for filename in files:
                if filename.lower().endswith(suffixes):
                    found.append(os.path.relpath(os.path.join(root, filename), base))
        return sorted(set(found))

    def _scan(folder_key, exts):
        try:
            bases = folder_paths.get_folder_paths(folder_key)
        except Exception:
            return []
        roots = dict.fromkeys(os.path.realpath(os.fspath(base)) for base in bases)
        return sorted({filename for base in roots if os.path.isdir(base) for filename in _scan_dir(base, exts)})

    def _model_scan_payload(force_refresh: bool = False) -> dict[str, list[str]]:
        """Build cached settings dropdown data without blocking ComfyUI's loop."""
        global _MODEL_SCAN_CACHE
        now = time.monotonic()
        with _MODEL_SCAN_CACHE_LOCK:
            if not force_refresh and _MODEL_SCAN_CACHE is not None:
                cached_at, payload = _MODEL_SCAN_CACHE
                if now - cached_at < _MODEL_SCAN_CACHE_TTL_SECONDS:
                    return payload

            wt = [".safetensors", ".ckpt", ".pt", ".pth", ".sft", ".gguf"]
            diffusion_models = _scan("diffusion_models", wt)
            vae_models = _scan("vae", [".safetensors", ".pt", ".pth", ".sft"])
            payload = {
                "diffusion_models": diffusion_models,
                "text_encoders": _scan("text_encoders", wt),
                "vae": vae_models,
                "loras": _scan("loras", wt),
                "upscale_models": _scan("upscale_models", wt),
                "seedvr2_native_dit": [name for name in diffusion_models if Path(name).name.lower().startswith("seedvr2_") and not Path(name).name.lower().startswith("seedvr2_ema_")],
                "seedvr2_native_vae": [name for name in vae_models if "seedvr2" in name.lower() or Path(name).name.lower() == "ema_vae_fp16.safetensors"],
            }
            _MODEL_SCAN_CACHE = (now, payload)
            return payload

    def _gallery_scan(mode: str) -> list[dict]:
        """Walk output/Multinode/[<mode>/] and return the 200 newest images."""
        out_root = _gallery_output_root()
        scan = out_root / _OUTPUT_SUBROOT
        if mode:
            scan = scan / mode
        items: list[dict] = []
        if scan.is_dir():
            for root, _, files in os.walk(scan):
                for fn in files:
                    if fn.lower().endswith(_OUTPUT_EXTS):
                        p = Path(root) / fn
                        try:
                            rel = p.parent.relative_to(out_root).as_posix()
                        except ValueError:
                            continue
                        info = p.stat()
                        created = getattr(info, "st_birthtime", info.st_ctime)
                        items.append({
                            "filename": fn,
                            "subfolder": rel,
                            "created": created,
                            "mtime": info.st_mtime,
                            "type": "output",
                        })
        items.sort(key=lambda x: (x["created"], x["mtime"]), reverse=True)
        return items[:200]

    @PromptServer.instance.routes.get("/multinode/gallery")
    async def _rms_multinode_gallery(request):  # noqa: ANN001
        """List images in output/Multinode/[<mode>/] (newest first), capped at 200."""
        mode = request.query.get("mode", "").strip()
        # path traversal guard: mode must be a single safe segment if provided
        if mode and (os.path.basename(mode) != mode or mode.startswith(".")):
            return web.json_response({"ok": False, "error": "invalid mode"}, status=400)
        # A large output/ tree must never stall ComfyUI's event loop, which is
        # also serving the sampler WebSocket and the /prompt queue.
        images = await asyncio.to_thread(_gallery_scan, mode)
        return web.json_response({"ok": True, "images": images})

    def _gallery_output_root() -> Path:
        try:
            return Path(folder_paths.get_output_directory()).resolve()
        except Exception:
            return (Path.cwd() / "output").resolve()

    def _safe_gallery_mode(mode: str) -> bool:
        return not mode or (os.path.basename(mode) == mode and not mode.startswith("."))

    def _gallery_image_path(filename: str, subfolder: str, image_type: str) -> tuple[Path, Path]:
        if not filename or os.path.basename(filename) != filename or not filename.lower().endswith(_OUTPUT_EXTS):
            raise ValueError("invalid filename")
        clean_subfolder = str(subfolder or "").strip().replace("\\", "/")
        if image_type == "output":
            base = _gallery_output_root()
            allowed_root = (base / _OUTPUT_SUBROOT).resolve()
        elif image_type == "temp":
            base = Path(folder_paths.get_temp_directory()).resolve()
            allowed_root = base
        else:
            raise ValueError("unsupported image type")
        target = (base / clean_subfolder / filename).resolve()
        try:
            target.relative_to(allowed_root)
        except ValueError as exc:
            raise ValueError("path outside gallery") from exc
        return target, allowed_root

    def _gallery_thumbnail_path(source: Path) -> Path:
        cache_root = Path(folder_paths.get_temp_directory()).resolve() / "rms_multinode_gallery_thumbs"
        cache_root.mkdir(parents=True, exist_ok=True)
        key = hashlib.sha1(os.path.normcase(str(source)).encode("utf-8", "ignore")).hexdigest()
        return cache_root / f"{key}.webp"

    def _gallery_save_name(label: str) -> str:
        base = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(label or "compositor")).strip("._-")
        base = re.sub(r"\.(png|jpe?g|webp)$", "", base, flags=re.IGNORECASE)[:80] or "compositor"
        stamp = time.strftime("%Y%m%d_%H%M%S")
        return f"{base}_{stamp}_{int(time.time() * 1000) % 1000:03d}.jpg"

    def _decode_gallery_image(data_url: str) -> Image.Image:
        match = _GALLERY_DATA_URL_RE.match(str(data_url or "").strip())
        if not match:
            raise ValueError("invalid image data")
        raw = base64.b64decode(match.group("data"), validate=True)
        with Image.open(BytesIO(raw)) as opened:
            image = ImageOps.exif_transpose(opened)
            if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
                rgba = image.convert("RGBA")
                background = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
                background.alpha_composite(rgba)
                return background.convert("RGB")
            return image.convert("RGB")

    def _build_gallery_thumbnail(source: Path) -> Path:
        thumb = _gallery_thumbnail_path(source)
        source_stat = source.stat()
        if thumb.is_file():
            thumb_stat = thumb.stat()
            if thumb_stat.st_size > 0 and thumb_stat.st_mtime_ns >= source_stat.st_mtime_ns:
                return thumb
        with _GALLERY_THUMB_SEMAPHORE:
            if thumb.is_file():
                thumb_stat = thumb.stat()
                if thumb_stat.st_size > 0 and thumb_stat.st_mtime_ns >= source_stat.st_mtime_ns:
                    return thumb
            temp = thumb.with_name(f"{thumb.stem}.{threading.get_ident()}.tmp")
            try:
                with Image.open(source) as opened:
                    image = ImageOps.exif_transpose(opened).convert("RGB")
                    image.thumbnail(
                        (_GALLERY_THUMB_SIZE, _GALLERY_THUMB_SIZE),
                        Image.Resampling.LANCZOS,
                        reducing_gap=3.0,
                    )
                    image.save(temp, format="WEBP", quality=78, method=4)
                os.replace(temp, thumb)
            finally:
                if temp.exists():
                    temp.unlink(missing_ok=True)
        return thumb

    @PromptServer.instance.routes.post("/multinode/gallery/save")
    async def _rms_multinode_gallery_save(request):  # noqa: ANN001
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "invalid JSON body"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "invalid request"}, status=400)
        mode = str(body.get("mode", "compose")).strip() or "compose"
        if not _safe_gallery_mode(mode):
            return web.json_response({"ok": False, "error": "invalid mode"}, status=400)
        gallery_root = (_gallery_output_root() / _OUTPUT_SUBROOT).resolve()
        target_dir = (gallery_root / mode).resolve()
        try:
            target_dir.relative_to(gallery_root)
        except ValueError:
            return web.json_response({"ok": False, "error": "folder outside gallery"}, status=400)
        try:
            image = await asyncio.to_thread(_decode_gallery_image, str(body.get("image", "")))
            target_dir.mkdir(parents=True, exist_ok=True)
            filename = _gallery_save_name(str(body.get("name", "compositor")))
            target = (target_dir / filename).resolve()
            target.relative_to(gallery_root)
            await asyncio.to_thread(image.save, target, format="JPEG", quality=92, optimize=True)
            stat = target.stat()
            try:
                from app.assets.scanner import seed_assets

                seed_assets(("output",))
            except Exception as seed_exc:
                print(f"[Multinode] gallery asset seed after save failed: {seed_exc}")
            return web.json_response({
                "ok": True,
                "status": "ok",
                "filename": filename,
                "subfolder": target.parent.relative_to(_gallery_output_root()).as_posix(),
                "type": "output",
                "mode": mode,
                "created": getattr(stat, "st_birthtime", stat.st_ctime),
                "mtime": stat.st_mtime,
            })
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    @PromptServer.instance.routes.get("/multinode/gallery/thumbnail")
    async def _rms_multinode_gallery_thumbnail(request):  # noqa: ANN001
        filename = request.query.get("filename", "").strip()
        subfolder = request.query.get("subfolder", "").strip()
        image_type = request.query.get("type", "output").strip()
        try:
            source, _ = _gallery_image_path(filename, subfolder, image_type)
            if not source.is_file():
                return web.json_response({"ok": False, "error": "image not found"}, status=404)
            thumb = await asyncio.to_thread(_build_gallery_thumbnail, source)
            return web.FileResponse(
                thumb,
                headers={"Cache-Control": "public, max-age=86400"},
            )
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    def _open_gallery_location(path: Path, *, select_file: bool = False) -> None:
        """Open a gallery directory or reveal one concrete image cross-platform."""
        target = path.resolve()
        if sys.platform == "win32":
            if select_file:
                subprocess.Popen(["explorer", "/select,", str(target)])
            else:
                os.startfile(str(target))  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", "-R", str(target)] if select_file else ["open", str(target)])
        else:
            subprocess.Popen(["xdg-open", str(target.parent if select_file else target)])

    @PromptServer.instance.routes.post("/multinode/gallery/open-folder")
    async def _rms_multinode_gallery_open_folder(request):  # noqa: ANN001
        try:
            body = await request.json()
        except Exception:
            body = {}
        filename = str(body.get("filename", "")).strip() if isinstance(body, dict) else ""
        if filename:
            subfolder = str(body.get("subfolder", "")).strip() if isinstance(body, dict) else ""
            image_type = str(body.get("type", "output")).strip() if isinstance(body, dict) else "output"
            try:
                target, _ = _gallery_image_path(filename, subfolder, image_type)
            except ValueError as exc:
                return web.json_response({"ok": False, "error": str(exc)}, status=400)
            if not target.is_file():
                return web.json_response({"ok": False, "error": "image not found"}, status=404)
            try:
                await asyncio.to_thread(_open_gallery_location, target, select_file=True)
            except Exception as exc:  # noqa: BLE001
                return web.json_response({"ok": False, "error": str(exc)}, status=500)
            return web.json_response({"ok": True, "folder": str(target.parent), "file": str(target)})

        mode = str(body.get("mode", "")).strip() if isinstance(body, dict) else ""
        if not _safe_gallery_mode(mode):
            return web.json_response({"ok": False, "error": "invalid mode"}, status=400)
        gallery_root = (_gallery_output_root() / _OUTPUT_SUBROOT).resolve()
        folder = (gallery_root / mode).resolve() if mode else gallery_root
        try:
            folder.relative_to(gallery_root)
        except ValueError:
            return web.json_response({"ok": False, "error": "folder outside gallery"}, status=400)
        folder.mkdir(parents=True, exist_ok=True)
        try:
            await asyncio.to_thread(_open_gallery_location, folder)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
        return web.json_response({"ok": True, "folder": str(folder)})

    @PromptServer.instance.routes.post("/multinode/preset-cards/open-folder")
    async def _rms_multinode_preset_cards_open_folder(request):  # noqa: ANN001
        try:
            body = await request.json()
        except Exception:
            body = {}
        mode = str(body.get("mode", "")).strip() if isinstance(body, dict) else ""
        if mode and (not _safe_gallery_mode(mode) or not (bundled_cards / mode / "prompts.json").is_file()):
            return web.json_response({"ok": False, "error": "unknown preset card mode"}, status=400)
        try:
            folder = user_assets.library(folder_paths.get_user_directory(), "preset_cards")
            if mode:
                folder = user_assets.open_card_directory(bundled_cards / mode, user_assets.child(folder, mode))
            else:
                folder.mkdir(parents=True, exist_ok=True)
            if sys.platform == "win32":
                os.startfile(str(folder))  # type: ignore[attr-defined]
            elif sys.platform == "darwin":
                subprocess.Popen(["open", str(folder)])
            else:
                subprocess.Popen(["xdg-open", str(folder)])
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
        return web.json_response({"ok": True, "folder": str(folder)})

    @PromptServer.instance.routes.post("/multinode/gallery/delete")
    async def _rms_multinode_gallery_delete(request):  # noqa: ANN001
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "invalid JSON body"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "invalid request"}, status=400)
        filename = str(body.get("filename", "")).strip()
        subfolder = str(body.get("subfolder", "")).strip().replace("\\", "/")
        image_type = str(body.get("type", "output")).strip()
        try:
            target, _ = _gallery_image_path(filename, subfolder, image_type)
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)
        if not target.is_file():
            return web.json_response({"ok": False, "error": "image not found"}, status=404)
        try:
            target.unlink()
            _gallery_thumbnail_path(target).unlink(missing_ok=True)
        except OSError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
        return web.json_response({"ok": True})

    @PromptServer.instance.routes.get("/multinode/models")
    async def _rms_multinode_models(request):  # noqa: ANN001
        """Scan model folders for the optional model/clip/vae settings dropdowns."""
        force_refresh = request.query.get("refresh", "").strip().lower() in {"1", "true", "yes"}
        payload = await asyncio.to_thread(_model_scan_payload, force_refresh)
        return web.json_response({"ok": True, **payload})

    @PromptServer.instance.routes.get("/multinode/model-options")
    async def _rms_multinode_model_options(request):  # noqa: ANN001
        """Return a node's declared combo choices for manifest-driven external models."""
        class_type = request.query.get("class_type", "").strip()
        input_name = request.query.get("input", "").strip()
        node_class = comfy_nodes.NODE_CLASS_MAPPINGS.get(class_type)
        if node_class is None or not input_name:
            return web.json_response({"ok": False, "error": "unknown node/input"}, status=404)
        try:
            declared = node_class.INPUT_TYPES()
            spec = None
            for section in ("required", "optional"):
                if input_name in declared.get(section, {}):
                    spec = declared[section][input_name]
                    break
            options = list(spec[0]) if spec and isinstance(spec[0], (list, tuple)) else []
            return web.json_response({"ok": True, "options": options})
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=422)

    # The three routes below resolve dependencies by probing the filesystem,
    # which can walk every registered model root. The settings panel polls the
    # status route once per second while a download runs, so they are offloaded
    # to a worker thread — a model library on a network share or a slow disk
    # must not block ComfyUI's event loop.
    @PromptServer.instance.routes.get("/multinode/controlnet-models")
    async def _rms_multinode_controlnet_models(_request):  # noqa: ANN001
        options = await asyncio.to_thread(model_dependencies.controlnet_model_options)
        return web.json_response({"ok": True, "options": options})

    @PromptServer.instance.routes.get("/multinode/faceswap-models")
    async def _rms_multinode_faceswap_models(_request):  # noqa: ANN001
        options = await asyncio.to_thread(model_dependencies.faceswap_model_options)
        return web.json_response({"ok": True, "options": options})

    @PromptServer.instance.routes.post("/multinode/faceswap/detect")
    async def _rms_multinode_faceswap_detect(request):
        from .internal_nodes.face_mask import prepare_face_mask, DEFAULT_DETECTOR, DEFAULT_PARSER
        try:
            body = await request.json()
            result = await asyncio.to_thread(
                prepare_face_mask, body.get("image_file", ""),
                body.get("face_detector") or DEFAULT_DETECTOR,
                body.get("face_detail_detector") or DEFAULT_PARSER,
                body.get("mask_blend", 10),
            )
            return web.json_response({"ok": True, **result})
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=422)

    @PromptServer.instance.routes.get("/multinode/dependencies")
    async def _rms_multinode_dependencies(request):  # noqa: ANN001
        """Resolve required models across ComfyUI/YAML and private aux paths."""
        try:
            return web.json_response(await asyncio.to_thread(model_dependencies.dependency_status))
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    @PromptServer.instance.routes.post("/multinode/dependencies/download")
    async def _rms_multinode_dependency_download(request):  # noqa: ANN001
        """Start an explicit, allow-listed model download requested by the user."""
        try:
            body = await request.json()
            dependency_id = str(body.get("id") or "") if isinstance(body, dict) else ""
            job = model_dependencies.start_download(dependency_id)
            return web.json_response({"ok": True, "job": job})
        except KeyError:
            return web.json_response({"ok": False, "error": "unknown dependency"}, status=404)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    @PromptServer.instance.routes.post("/multinode/dependencies/download-all")
    async def _rms_multinode_dependencies_download_all(request):  # noqa: ANN001
        """Queue missing automatic downloads only after an explicit Install all click."""
        try:
            ids = None
            if request.can_read_body:
                body = await request.json()
                if not isinstance(body, dict) or not isinstance(body.get("ids"), list) or not all(isinstance(i, str) for i in body["ids"]):
                    raise ValueError("expected a list of model ids")
                ids = set(body["ids"])
            return web.json_response(await model_dependencies.start_all_downloads(ids))
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    @PromptServer.instance.routes.post("/multinode/dependencies/control")
    async def _rms_multinode_dependency_control(request):  # noqa: ANN001
        try:
            body = await request.json()
            if not isinstance(body, dict):
                raise ValueError("expected a download control request")
            job = await model_dependencies.control_download(
                str(body.get("id") or ""), str(body.get("job_id") or ""), str(body.get("action") or ""),
            )
            return web.json_response({"ok": True, "job": job})
        except KeyError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=404)
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    @PromptServer.instance.routes.post("/multinode/dependencies/open-folder")
    async def _rms_multinode_dependency_open_folder(request):  # noqa: ANN001
        """Open the resolved local folder for an allow-listed dependency."""
        try:
            body = await request.json()
            dependency_id = str(body.get("id") or "") if isinstance(body, dict) else ""
            path = model_dependencies.open_dependency_folder(dependency_id)
            return web.json_response({"ok": True, "path": path})
        except KeyError:
            return web.json_response({"ok": False, "error": "unknown dependency"}, status=404)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    @PromptServer.instance.routes.post("/multinode/dependencies/open-download")
    async def _rms_multinode_dependency_open_download(request):  # noqa: ANN001
        """Open a pinned custom-node archive in the system browser."""
        try:
            body = await request.json()
            dependency_id = str(body.get("id") or "") if isinstance(body, dict) else ""
            download_url = model_dependencies.open_dependency_download(dependency_id)
            return web.json_response({"ok": True, "download_url": download_url})
        except KeyError:
            return web.json_response({"ok": False, "error": "unknown dependency"}, status=404)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    @PromptServer.instance.routes.post("/multinode/dependencies/open-repository")
    async def _rms_multinode_dependency_open_repository(request):  # noqa: ANN001
        """Open an allow-listed dependency repository in the system browser."""
        try:
            body = await request.json()
            dependency_id = str(body.get("id") or "") if isinstance(body, dict) else ""
            repository = model_dependencies.open_dependency_repository(dependency_id)
            return web.json_response({"ok": True, "repository": repository})
        except KeyError:
            return web.json_response({"ok": False, "error": "unknown dependency"}, status=404)
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(exc)}, status=500)


# --------------------------------------------------------------------------- #
# Node                                                                          #
# --------------------------------------------------------------------------- #
class RMSMultinode:
    """Shell node. Real execution happens on the frontend via /prompt.

    Optional model/clip/vae inputs are read by the frontend (from the litegraph
    links) and serialized into the queued prompt to override the internal loaders
    of the selected workflow. The Python side never consumes them.
    """

    @classmethod
    def INPUT_TYPES(cls):
        # model/clip/vae inputs are added/removed dynamically on the frontend
        # (Settings toggles), mirroring one-node-flux-2-klein. They are never
        # consumed by Python — the frontend serializes the connected loaders.
        return {
            "required": {},
            "hidden": {
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ()
    FUNCTION = "noop"
    CATEGORY = "RMS"
    OUTPUT_NODE = True

    def noop(self, **kwargs):
        return {}

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        return float("nan")


NODE_CLASS_MAPPINGS = {"RMSMultinode": RMSMultinode}
NODE_CLASS_MAPPINGS.update(BRIDGE_NODE_CLASS_MAPPINGS)
NODE_CLASS_MAPPINGS.update(INTERNAL_NODE_CLASS_MAPPINGS)
NODE_DISPLAY_NAME_MAPPINGS = {"RMSMultinode": "Multinode"}
NODE_DISPLAY_NAME_MAPPINGS.update(BRIDGE_NODE_DISPLAY_NAME_MAPPINGS)
NODE_DISPLAY_NAME_MAPPINGS.update(INTERNAL_NODE_DISPLAY_NAME_MAPPINGS)

WEB_DIRECTORY = "./web/entry"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]

print_pack("RMS Multinode", f"{len(NODE_CLASS_MAPPINGS)} nodes loaded",
           "Generation, editing, composition, and upscale workspace")
