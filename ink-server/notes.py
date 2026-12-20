"""One temporary, in-memory PDF. Only its two student URLs listen on the LAN."""
import html
import ipaddress
import math
import secrets
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, unquote, urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response

MAX_BYTES = 25 * 1024 * 1024
LIFETIME = 15 * 60
PORT = 8765
NETWORKS = tuple(map(ipaddress.ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))


def lan_addresses():
    try:
        entries = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
    except OSError:
        return []
    return sorted({addr[0] for *_, addr in entries
                   if any(ipaddress.ip_address(addr[0]) in net for net in NETWORKS)})


def student_page(title, path, length):
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} · Mini-Board</title>
<style>
body{{margin:0;background:#eff5fc;color:#081e3e;font:16px/1.5 system-ui,sans-serif;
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
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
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
    def __init__(self):
        self.lock = threading.Lock()
        self.server = None

    def start(self, address, title, pdf):
        with self.lock:
            if self.server:
                raise HTTPException(409, "A PDF is already shared. Stop sharing it first.")
            try:
                server = StudentServer((address, PORT), title, pdf)
            except OSError as exc:
                raise HTTPException(503, "Cannot open the classroom address. Check Wi-Fi and port 8765.") from exc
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
                raise HTTPException(409, "The shared PDF changed or expired.")
            self.server.renew()
            return self.server.status()

    def stop(self, session=None, expected=None):
        with self.lock:
            server = self.server
            if server is None or (expected is not None and expected is not server):
                return
            if session is not None and server.session != session:
                raise HTTPException(409, "The shared PDF changed. Reopen sharing to check it.")
            self.timer.cancel()
            with server.lock:
                server.pdf = None
            server.shutdown()
            server.server_close()
            self.server = None


def teacher_only(request: Request, response: Response):
    # The browser uses the same origin, including through the Vite proxy.
    # The recognition endpoint's cross-origin policy must not grant control.
    host = request.headers.get("host", "")
    origin = request.headers.get("origin")
    if (not request.client or request.client.host not in ("127.0.0.1", "::1")
            or urlsplit("//" + host).hostname not in ("127.0.0.1", "localhost", "::1")
            or (origin and origin not in ("http://" + host, "https://" + host))
            or request.headers.get("x-mini-board") != "notes"
            or request.headers.get("sec-fetch-site", "same-origin") != "same-origin"):
        raise HTTPException(403, "Open sharing on the teacher's local board.")
    response.headers["Cache-Control"] = "no-store"


notes = Notes()
router = APIRouter(prefix="/api/notes", dependencies=[Depends(teacher_only)])


@router.get("")
def state():
    return {"addresses": lan_addresses(), "active": notes.status()}


@router.post("")
async def start(request: Request, address: str):
    title = unquote(request.headers.get("x-notes-title", ""))
    if address not in lan_addresses():
        raise HTTPException(400, "Choose an available classroom Wi-Fi address.")
    if not title.strip() or len(title) > 80 or not title.isprintable():
        raise HTTPException(400, "Use a lesson title of 1 to 80 characters.")
    if request.headers.get("content-type") != "application/pdf":
        raise HTTPException(415, "Choose a PDF.")
    pdf = bytearray()
    async for chunk in request.stream():
        if len(pdf) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "PDF exceeds 25 MB. Share fewer slides or download a copy.")
        pdf.extend(chunk)
    if not pdf.startswith(b"%PDF-") or b"%%EOF" not in pdf[-1024:]:
        raise HTTPException(400, "The PDF is incomplete.")
    return notes.start(address, title.strip(), bytes(pdf))


@router.post("/renew")
def renew(session: str):
    return notes.renew(session)


@router.delete("")
def stop(session: str):
    notes.stop(session)
    return {"active": None}
