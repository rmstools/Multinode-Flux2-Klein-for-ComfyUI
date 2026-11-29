"""Coordinate editor inference with ComfyUI prompt submission."""
import asyncio

from aiohttp import web


_INFERENCE = {
    "/multinode_compositor/segment", "/multinode_compositor/remove_bg",
    "/multinode_control_editor/estimate", "/multinode_control_editor/depth",
    "/multinode_control_editor/rmbg", "/multinode/faceswap/detect",
}


def editor_queue_middleware(server):
    gate = asyncio.Lock()

    @web.middleware
    async def dispatch(request, handler):
        path = request.path[4:] if request.path.startswith("/api/") else request.path
        if request.method != "POST" or (path not in {"/prompt", "/multinode/upscale-batch"} and path not in _INFERENCE):
            return await handler(request)
        if path == "/prompt":
            async with gate:
                return await handler(request)
        await gate.acquire()
        active = None

        def finished(task):
            gate.release()
            if not task.cancelled():
                task.exception()

        try:
            if path in _INFERENCE and server.prompt_queue.get_tasks_remaining():
                message = "Generation is in progress. Try this editor tool when the queue finishes."
                return web.json_response({"ok": False, "status": "error", "error": message, "message": message}, status=409)
            # The editor worker and a submitted folder batch can outlive the HTTP client.
            active = asyncio.create_task(handler(request))
            active.add_done_callback(finished)
            return await asyncio.shield(active)
        finally:
            if active is None:
                gate.release()

    return dispatch
