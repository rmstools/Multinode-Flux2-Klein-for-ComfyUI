"""Independent, loopback-only recovery for a blocked ComfyUI process."""
import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import threading
import time

import psutil

if __package__:
    from .desktop_shortcuts import find_launchers, inspect_shortcuts
else:
    # Portable Python's ._pth omits the script directory.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from desktop_shortcuts import find_launchers, inspect_shortcuts


def comfy_directory(process):
    """Match the executed script and installation, never just 'python.exe'."""
    argv = process.cmdline()
    if not argv or not Path(argv[0]).stem.lower().startswith("python"):
        return None
    for argument in argv[1:]:
        if argument in {"-c", "-m"}:
            return None
        if argument.startswith("-"):
            continue
        script = Path(argument)
        if script.name.lower() != "main.py":
            return None
        script = (Path(process.cwd()) / script).resolve()
        root = script.parent
        if all((root / file).is_file() for file in ("main.py", "server.py", "execution.py", "comfy/cli_args.py")):
            return root
        return None
    return None


def discover_comfy_processes():
    found = []
    for process in psutil.process_iter():
        try:
            root = comfy_directory(process)
            if root:
                found.append((process, root))
        except (psutil.NoSuchProcess, psutil.AccessDenied, OSError):
            continue
    return found


def restart_shortcut(comfy):
    installation = hashlib.sha256(str(comfy).casefold().encode("utf-8")).hexdigest()[:16]
    spec = {"kind": "comfyui", "owner": f"RMS Helper:{installation}:comfyui",
            "previousOwner": f"RMS Keeper:{installation}:comfyui"}
    links = inspect_shortcuts([spec])["comfyui"]
    if len(links) != 1 or not links[0]["targetExists"]:
        raise RuntimeError("Repair this installation's ComfyUI desktop shortcut in RMS Settings.")
    link = links[0]
    # Only launch this installation's known BAT or its RMS console wrapper.
    launchers = find_launchers(comfy)
    target = Path(link["target"]).resolve()
    direct = any(target == Path(item["path"]) for item in launchers)
    wrapper = str(comfy / "user" / "rms-launch" / "runtime" / "console_launcher.py")
    wrapped = (target == Path(sys.executable).resolve()
               and any(link["arguments"] == subprocess.list2cmdline(
                   ["-I", wrapper, item["path"], f"RMS.Helper.ComfyUI.{installation}"]) for item in launchers))
    if not direct and not wrapped:
        raise RuntimeError("The ComfyUI desktop shortcut points to a different launcher. Repair it in Settings.")
    return link["path"]


def stop_comfy_processes(instances):
    targets = {}
    for process, root in instances:
        try:
            targets[process.pid] = process
            targets.update((child.pid, child) for child in process.children(recursive=True))
            # Close only the recognized BAT shell / RMS wrapper, never Terminal.
            parent = process.parent()
            bat_paths = [item["path"].casefold() for item in find_launchers(root)]
            if parent and parent.name().lower() == "cmd.exe":
                command = " ".join(parent.cmdline()).casefold()
                if any(path in command for path in bat_paths):
                    targets[parent.pid] = parent
                    wrapper = parent.parent()
                    if wrapper:
                        args = wrapper.cmdline()
                        expected = root / "user" / "rms-launch" / "runtime" / "console_launcher.py"
                        if any(Path(arg) == expected for arg in args[1:]):
                            targets[wrapper.pid] = wrapper
        except psutil.NoSuchProcess:
            continue
    targets.pop(os.getpid(), None)
    for process in targets.values():
        try:
            process.kill()
        except psutil.NoSuchProcess:
            pass
    _, alive = psutil.wait_procs(list(targets.values()), timeout=12)
    if alive:
        raise RuntimeError("Some ComfyUI processes did not exit. A second instance was not started.")


class Recovery:
    def __init__(self, comfy, owner, created):
        self.comfy = Path(comfy).resolve()
        self.owner = psutil.Process(owner)
        if self.owner.create_time() != created:
            raise RuntimeError("ComfyUI process changed during recovery startup.")
        self.lock = threading.Lock()
        self.state = {"stage": "idle"}
        self.finished = None

    def restart(self):
        with self.lock:
            if self.state["stage"] in {"preparing", "stopping", "starting", "started"}:
                return False
            self.state = {"stage": "preparing"}
            threading.Thread(target=self.run, daemon=True).start()
            return True

    def run(self):
        try:
            shortcut = restart_shortcut(self.comfy)
            instances = discover_comfy_processes()
            if not any(root == self.comfy for _, root in instances):
                # The original process may already have crashed.
                if self.owner.is_running():
                    raise RuntimeError("Could not identify the active ComfyUI process; nothing was stopped.")
            self.state = {"stage": "stopping"}
            stop_comfy_processes(instances)
            self.state = {"stage": "starting"}
            os.startfile(shortcut)
            self.state = {"stage": "started"}
        except (OSError, RuntimeError, psutil.Error, subprocess.SubprocessError) as error:
            self.state = {"stage": "error", "error": str(error)}
        finally:
            self.finished = time.monotonic()


def make_server(recovery, token, comfy_port):
    origins = {f"http://{host}:{comfy_port}" for host in ("127.0.0.1", "localhost", "[::1]")}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def allowed_origin(self):
            return (self.headers.get("Origin") in origins
                    and self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}")

        def reply(self, status, data=None):
            body = b"" if status == 204 else json.dumps(data or {}).encode()
            self.send_response(status)
            if self.allowed_origin():
                self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Headers", "X-RMS-Recovery, Content-Type")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self):
            self.reply(204 if self.allowed_origin() else 403)

        def authorized(self):
            return self.allowed_origin() and hmac.compare_digest(self.headers.get("X-RMS-Recovery", ""), token)

        def do_GET(self):
            if not self.authorized():
                self.reply(403)
            elif self.path == "/status":
                self.reply(200, recovery.state)
            else:
                self.reply(404)

        def do_POST(self):
            if not self.authorized():
                self.reply(403)
            elif self.path != "/restart":
                self.reply(404)
            elif int(self.headers.get("Content-Length", "0")) != 0:
                self.reply(400)
            elif recovery.restart():
                self.reply(202, {"ok": True})
            else:
                self.reply(409, {"error": "Restart already in progress."})

    return ThreadingHTTPServer(("127.0.0.1", 0), Handler)


def start_recovery(comfy, port):
    if sys.platform != "win32":
        return None, None
    owner = psutil.Process()
    with tempfile.TemporaryDirectory(prefix="rms-recovery-") as directory:
        ready = Path(directory) / "ready.json"
        child = subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), str(owner.pid), str(owner.create_time()),
             str(comfy), str(port), str(ready)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        for _ in range(100):
            if ready.exists():
                return json.loads(ready.read_text()), child
            if child.poll() is not None:
                break
            time.sleep(0.05)
        child.kill()
        child.wait(timeout=5)
    raise RuntimeError("Could not start RMS local recovery process.")


def register(server, comfy, port):
    """One independent recovery listener, whichever RMS extension loads first."""
    existing = getattr(server, '_rms_recovery_service_v1', None)
    if existing is not None:
        return existing
    import asyncio
    import logging
    from aiohttp import web
    state = {"connection": None, "process": None}
    server._rms_recovery_service_v1 = state

    async def startup(_):
        try:
            state["connection"], state["process"] = await asyncio.to_thread(start_recovery, comfy, port)
        except (OSError, RuntimeError, subprocess.SubprocessError, psutil.Error) as error:
            logging.warning('[RMS] Recovery unavailable: %s', error)

    async def connection(request):
        header = 'X-RMS-Helper-Action' if request.path == '/rms-helper/recovery' else 'X-RMS-Recovery-Action'
        if (request.remote not in {'127.0.0.1', '::1', '::ffff:127.0.0.1'}
                or request.headers.get(header) != 'recovery'
                or request.headers.get('Sec-Fetch-Site', 'same-origin') not in {'same-origin', 'none'}):
            return web.json_response({'error': 'Local interface only.'}, status=403)
        if state['connection'] is None or state['process'].poll() is not None:
            return web.json_response({'error': 'Restart ComfyUI to enable recovery.'}, status=503)
        return web.json_response(state['connection'], headers={'Cache-Control': 'no-store'})

    server.routes.get('/rms/recovery')(connection)
    # Older cached Helper frontends keep working with the shared listener.
    server.routes.get('/rms-helper/recovery')(connection)
    server.app.on_startup.append(startup)
    return state


def main():
    recovery = Recovery(sys.argv[3], int(sys.argv[1]), float(sys.argv[2]))
    token = secrets.token_urlsafe(32)
    server = make_server(recovery, token, int(sys.argv[4]))
    ready = Path(sys.argv[5])
    temporary = ready.with_suffix(".tmp")
    temporary.write_text(json.dumps({"url": f"http://127.0.0.1:{server.server_port}", "token": token}))
    temporary.replace(ready)
    server.timeout = 1
    try:
        while True:
            server.handle_request()
            busy = recovery.state["stage"] in {"preparing", "stopping", "starting"}
            if not busy and not recovery.owner.is_running():
                if recovery.finished is None or time.monotonic() - recovery.finished > 300:
                    break
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
