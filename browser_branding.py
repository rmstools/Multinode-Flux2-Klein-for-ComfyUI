"""RMS tab icon for standalone Multinode installs, without requiring Helper."""
import asyncio
import hashlib
from pathlib import Path
import re

from aiohttp import web


def register_browser_branding(server):
    root = Path(__file__).resolve().parent
    icon = root / "rms_launch/icons/ComfyUI.ico"
    script = root / "web/multinode/browser_icon.js"
    version = hashlib.sha256(icon.read_bytes() + script.read_bytes()).hexdigest()[:16]

    @server.routes.get("/multinode/favicon.ico")
    async def favicon(_):
        return web.FileResponse(icon, headers={"Cache-Control": "no-cache"})

    @server.routes.get("/multinode/favicon.js")
    async def favicon_script(_):
        return web.FileResponse(script, headers={"Cache-Control": "no-cache"})

    @web.middleware
    async def browser_icon(request, handler):
        response = await handler(request)
        # A registered Helper route is not an active icon. Older Helper installs
        # default to no icon. Yield to actual injected HTML, not mere presence.
        if (request.path not in {"/", "/index.html", "/api/"}
                or not isinstance(response, web.FileResponse) or response.status != 200):
            return response
        html = await asyncio.to_thread((Path(server.web_root) / "index.html").read_text, encoding="utf-8")
        head = re.search(r"<head\b[^>]*>", html, re.IGNORECASE)
        if not head:
            return response
        # Relative URLs also work when ComfyUI is hosted below a proxy prefix.
        bootstrap = (f'<link rel="icon" type="image/x-icon" href="./multinode/favicon.ico?v={version}">'
                     f'<script id="rms-multinode-favicon-script" src="./multinode/favicon.js?v={version}"></script>')
        html = html[:head.end()] + bootstrap + html[head.end():]
        headers = {key: value for key, value in response.headers.items()
                   if key.lower() not in {"content-type", "content-length", "content-encoding", "etag", "last-modified"}}
        headers["Cache-Control"] = "no-store, must-revalidate"
        return web.Response(text=html, content_type="text/html", headers=headers)

    server.app.middlewares.append(browser_icon)
