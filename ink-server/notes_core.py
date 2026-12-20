"""One temporary, in-memory PDF. Only its two student URLs listen on the LAN."""
import html
import ipaddress
import math
import secrets
import socket
import threading
import time
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlsplit
from zipimport import zipimporter

MAX_BYTES = 25 * 1024 * 1024
LIFETIME = 15 * 60
PORT = 8765
NETWORKS = tuple(map(ipaddress.ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))


def lan_addresses():
    addresses = set()
    try:
        addresses.update(addr[0] for *_, addr in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET))
    except OSError:
        pass
    # Android may not resolve its own host name. Ask the local routing table
    # which address it would use for a LAN destination. No packets are sent.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as route:
            route.connect(("192.168.0.1", 80))
            addresses.add(route.getsockname()[0])
    except OSError:
        pass
    return sorted(ip for ip in addresses if any(ipaddress.ip_address(ip) in net for net in NETWORKS))


@lru_cache(maxsize=1)
def student_font():
    # Inline the board's own font so a phone only requests the two existing URLs.
    try:
        if isinstance(__spec__.loader, zipimporter):
            return __spec__.loader.get_data("board/assets/inter.css").decode()
        assets = Path(__file__).resolve().parents[1] / "classroom-board/public/assets"
        return (assets / "inter.css").read_text(encoding="utf-8")
    except OSError:
        return ""  # An API-only installation can still share notes.


def student_page(title, path, length):
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} · Mini-Board</title>
<style>
{student_font()}
body{{margin:0;background:#eff5fc;color:#081e3e;font:16px/1.5 Inter,system-ui,sans-serif;
display:grid;min-height:100dvh;place-items:center}}
main{{width:min(84vw,390px);padding:26px 20px;box-sizing:border-box;background:white;
border-radius:18px;box-shadow:0 4px 20px #08234315}}
strong{{font-size:14px;color:#1d5fd1}}h1{{line-height:1.2;overflow-wrap:anywhere;margin:12px 0}}
a{{display:block;text-align:center;color:white;background:#1d5fd1;
padding:13px 10px;border-radius:10px;text-decoration:none;font-weight:600}}
p{{color:#475a72;font-size:14px;margin-bottom:0}}
</style></head><body><main><strong>Mini-Board &nbsp; / &nbsp; Class notes</strong>
<h1>{html.escape(title)}</h1>
<a href="{path}/download" download>Download PDF · {math.ceil(length / 1024)} KB</a>
<p>Save a copy before your teacher stops sharing. You can read it offline.</p>
</main></body></html>""".encode()


class StudentHandler(BaseHTTPRequestHandler):
    timeout = 15

    def log_message(self, *args):
        pass  # Keep the QR link and student addresses out of logs.

    def do_GET(self):
        server = self.server
        with server.lock:
            path = server.path
            valid = server.pdf is not None and time.monotonic() < server.deadline
            download = self.path == path + "/download"
            if not valid or (self.path != path and not download):
                data = None
            else:
                title = server.title
                data = server.pdf if download else student_page(title, path, len(server.pdf))
        if data is None:
            self.send_error(404, "Notes unavailable")
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/pdf" if download else "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; font-src data:; frame-ancestors 'none'")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Length", str(len(data)))
        if download:
            self.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + quote(title, safe="") + ".pdf")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (ConnectionError, TimeoutError):
            return
        if download:
            with server.lock:
                if server.path == path:
                    server.downloads += 1


class StudentServer(ThreadingHTTPServer):
    request_queue_size = 128
    allow_reuse_address = False

    def __init__(self, address, title, pdf):
        super().__init__(address, StudentHandler)
        self.lock = threading.Lock()
        self.title, self.pdf = title, pdf
        self.deadline = time.monotonic() + LIFETIME
        self.renew()

    def renew(self):
        with self.lock:
            self.path = "/notes/" + secrets.token_urlsafe(18)
            self.session = secrets.token_hex(12)
            self.downloads = 0

    def status(self):
        host, port = self.server_address
        with self.lock:
            return {"url": f"http://{host}:{port}{self.path}", "title": self.title,
                    "remaining": max(0, math.ceil(self.deadline - time.monotonic())),
                    "downloads": self.downloads, "session": self.session}


class Notes:
    def __init__(self, error):
        self.error = error
        self.lock = threading.Lock()
        self.server = None

    def start(self, address, title, pdf):
        with self.lock:
            if self.server:
                raise self.error(409, "A PDF is already shared. Stop sharing it first.")
            try:
                server = StudentServer((address, PORT), title, pdf)
            except OSError as exc:
                raise self.error(503, "Cannot open the classroom address. Check Wi-Fi and port 8765.") from exc
            self.server = server
            threading.Thread(target=server.serve_forever, args=(0.1,), daemon=True).start()
            self.timer = threading.Timer(LIFETIME, self.stop, kwargs={"expected": server})
            self.timer.daemon = True
            self.timer.start()
            return server.status()

    def status(self):
        with self.lock:
            return self.server.status() if self.server else None

    def renew(self, session):
        with self.lock:
            if not self.server or self.server.session != session:
                raise self.error(409, "The shared PDF changed or expired.")
            self.server.renew()
            return self.server.status()

    def stop(self, session=None, expected=None):
        with self.lock:
            server = self.server
            if server is None or (expected is not None and expected is not server):
                return
            if session is not None and server.session != session:
                raise self.error(409, "The shared PDF changed. Reopen sharing to check it.")
            self.timer.cancel()
            with server.lock:
                server.pdf = None
            server.shutdown()
            server.server_close()
            self.server = None


def local_teacher(client, headers):
    host = headers.get("host", "")
    origin = headers.get("origin")
    try:
        name = urlsplit("//" + host).hostname
    except ValueError:
        return False
    return (client in ("127.0.0.1", "::1") and name in ("127.0.0.1", "localhost", "::1")
            and (not origin or origin in ("http://" + host, "https://" + host))
            and headers.get("x-mini-board") == "notes"
            and headers.get("sec-fetch-site", "same-origin") == "same-origin")
