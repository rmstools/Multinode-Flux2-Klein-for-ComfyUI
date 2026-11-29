"""Submit a prepared folder to ComfyUI's queue; the browser is only a viewer."""
import asyncio
import copy
import time
import uuid

from aiohttp import web
import execution


class UpscaleBatches:
    def __init__(self, server, validate=execution.validate_prompt):
        self.server = server
        self.validate = validate
        self.jobs = {}
        self.lock = asyncio.Lock()

    async def submit(self, body):
        job_id = str(uuid.UUID(body["id"]))
        async with self.lock:
            if job_id in self.jobs:
                return self.status(job_id)
            items = body.get("items")
            if not isinstance(items, list) or not items:
                raise ValueError("Choose images before starting the batch")
            job = {"items": [], "stopped": False, "preparing": True, "error": ""}
            self.jobs[job_id] = job
            try:
                prepared = []
                for item in items:
                    data = self.server.trigger_on_prompt(copy.deepcopy(item))
                    prompt = data["prompt"]
                    from .upscale_output import apply_output_options
                    apply_output_options(prompt, body.get("output_options"), item)
                    self.server.node_replace_manager.apply_replacements(prompt)
                    prompt_id = str(uuid.uuid4())
                    valid = await self.validate(prompt_id, prompt, None)
                    if not valid[0]:
                        raise ValueError(f"{item.get('filename', 'Image')}: {valid[1]}")
                    extra = data.get("extra_data", {})
                    extra["preview_method"] = "none"
                    extra["create_time"] = int(time.time() * 1000)
                    # No browser client owns execution or continuation of this batch.
                    extra.pop("client_id", None)
                    sensitive = {key: extra.pop(key) for key in execution.SENSITIVE_EXTRA_DATA_KEYS if key in extra}
                    prepared.append((prompt_id, prompt, extra, valid[2], sensitive, item.get("filename", "Image"), item.get("source", "")))
            except Exception as error:
                job["preparing"] = False
                job["error"] = str(error)
                raise
            job["preparing"] = False
            if job["stopped"]:
                return self.status(job_id)
            # Validate the entire batch before putting any item on the queue.
            job["queued_at"] = int(time.time() * 1000)
            job["items"] = [{"id": row[0], "filename": row[5], "source": row[6]} for row in prepared]
            for prompt_id, prompt, extra, outputs, sensitive, _, _ in prepared:
                number = self.server.number
                self.server.number += 1
                self.server.prompt_queue.put((number, prompt_id, prompt, extra, outputs, sensitive))
            return self.status(job_id)

    def status(self, job_id):
        job = self.jobs[job_id]
        now = int(time.time() * 1000)
        queue = self.server.prompt_queue
        running, pending = queue.get_current_queue_volatile()
        running_ids = {row[1] for row in running}
        pending_ids = {row[1] for row in pending}
        items = []
        for item in job["items"]:
            prompt_id = item["id"]
            history = queue.get_history(prompt_id, map_function=lambda h: {
                "status": h.get("status", {}), "outputs": h.get("outputs", {}),
            }).get(prompt_id)
            images = []
            error = ""
            if history:
                status = "done" if history["status"].get("status_str") == "success" else "error"
                for event, data in history["status"].get("messages", []):
                    if event == "execution_start":
                        item["started_at"] = data["timestamp"]
                    elif event in {"execution_success", "execution_error", "execution_interrupted"}:
                        item["finished_at"] = data["timestamp"]
                    if event == "execution_error":
                        error = str(data.get("exception_message") or "Upscale failed").strip()
                for output in history["outputs"].values():
                    images.extend(output.get("images", []))
            else:
                status = "running" if prompt_id in running_ids else "queued" if prompt_id in pending_ids else "stopped"
                if status == "running":
                    # Observed start is approximate (poll interval); completed
                    # durations always come from native execution timestamps.
                    item.setdefault("running_since", now)
            items.append({**item, "status": status, "images": images, "error": error})
        active = job["preparing"] or any(item["status"] in {"running", "queued"} for item in items)
        if not active and job.get("queued_at") and not job.get("finished_at"):
            ends = [item.get("finished_at", 0) for item in items]
            job["finished_at"] = max(ends) if all(ends) else now
        first_error = next((f"{item.get('filename', 'Image')}: {item['error']}" for item in items if item["error"]), "")
        return {"ok": True, "id": job_id, "items": items, "stopped": job["stopped"],
                "error": job["error"] or first_error, "active": active, "server_time": now,
                "queued_at": job.get("queued_at", 0), "finished_at": job.get("finished_at", 0)}

    def stop(self, job_id):
        job = self.jobs[job_id]
        owned = {item["id"] for item in job["items"]}
        queue = self.server.prompt_queue
        while queue.delete_queue_item(lambda item: item[1] in owned):
            pass
        for prompt_id in owned:
            if queue.interrupt_if_running(prompt_id):
                break
        job["stopped"] = True
        return self.status(job_id)


def register_upscale_batches(server):
    batches = UpscaleBatches(server)
    from .upscale_output import select_folder, resolve_source, output_options
    import os
    picker_task = None

    async def pick_folder():
        from .upscale_folder_dialog import choose_folder
        try:
            directory = await asyncio.to_thread(choose_folder, "")
            data = await asyncio.to_thread(select_folder, directory) if directory else {"cancelled": True}
            return data, 200
        except (OSError, ValueError) as error:
            return {"error": str(error)}, 400

    @server.routes.post("/multinode/upscale-output-options")
    async def prepare_output_options(request):
        try:
            data = await request.json()
            settings = output_options(data.get("options"), data.get("item"))
            return web.json_response({"settings": settings})
        except (ValueError, KeyError, TypeError, AttributeError) as error:
            return web.json_response({"error": str(error)}, status=400)

    @server.routes.post("/multinode/upscale-source-folder")
    async def choose_source_folder(request):
        if os.name != "nt" or request.remote not in {"127.0.0.1", "::1", "::ffff:127.0.0.1"}:
            return web.json_response({"error": "Source-folder saving requires local Windows folder selection"}, status=501)
        nonlocal picker_task
        # A retry/tab switch joins the existing picker, never opens another window.
        # Disconnecting a browser request must not release a still-open native dialog.
        if picker_task is None or picker_task.done():
            picker_task = asyncio.create_task(pick_folder())
        data, status = await asyncio.shield(picker_task)
        return web.json_response(data, status=status)

    @server.routes.get("/multinode/upscale-source/{token}/{index}")
    async def source_file(request):
        try:
            path = resolve_source({"token": request.match_info["token"], "index": int(request.match_info["index"])})
            return web.FileResponse(path)
        except ValueError as error:
            return web.json_response({"error": str(error)}, status=404)

    @server.routes.get("/multinode/upscale-batch")
    async def available(request):
        return web.json_response({"ok": True})

    @server.routes.post("/multinode/upscale-batch")
    async def submit(request):
        try:
            # Closing the browser after upload must not cancel validation/queueing.
            return web.json_response(await asyncio.shield(batches.submit(await request.json())))
        except (ValueError, KeyError, TypeError) as error:
            return web.json_response({"ok": False, "error": str(error)}, status=400)

    @server.routes.get("/multinode/upscale-batch/{job_id}")
    async def status(request):
        try:
            return web.json_response(batches.status(request.match_info["job_id"]))
        except KeyError:
            return web.json_response({"ok": False, "error": "Batch unavailable; ComfyUI may have restarted"}, status=404)

    @server.routes.post("/multinode/upscale-batch/{job_id}/stop")
    async def stop(request):
        try:
            return web.json_response(batches.stop(request.match_info["job_id"]))
        except KeyError:
            return web.json_response({"ok": False, "error": "Batch unavailable"}, status=404)
