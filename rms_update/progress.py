"""Read-only loopback progress endpoint that survives the ComfyUI restart."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import secrets
import threading
from urllib.parse import urlsplit


class ProgressServer:
    def __init__(self, home, origin):
        token = '/' + secrets.token_urlsafe(24) + '/state'
        server_origin = urlsplit(origin)
        if server_origin.scheme != 'http' or server_origin.hostname != '127.0.0.1':
            raise ValueError('Invalid local progress origin.')
        allowed_origins = {f'http://{host}:{server_origin.port}' for host in ['127.0.0.1', 'localhost', '[::1]']}

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                if (self.path != token or self.headers.get('Host') != f'127.0.0.1:{self.server.server_port}'
                        or self.headers.get('Origin') not in {None, *allowed_origins}):
                    self.send_error(403)
                    return
                try:
                    operation = json.loads((home / 'status.json').read_text(encoding='utf-8'))
                    log = home / 'operation.log'
                    tail = ''
                    if log.exists():
                        with log.open('rb') as stream:
                            stream.seek(max(0, log.stat().st_size - 1800))
                            tail = stream.read().decode('utf-8', errors='replace')
                    body = json.dumps({'operation': operation, 'log': tail}).encode('utf-8')
                except (OSError, ValueError):
                    self.send_error(503)
                    return
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Access-Control-Allow-Origin', self.headers.get('Origin') or origin)
                self.send_header('Vary', 'Origin')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *_):
                pass

        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.url = f'http://127.0.0.1:{self.server.server_port}' + token
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
