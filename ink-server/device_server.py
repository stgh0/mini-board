"""Portable local launcher, packaged as __main__.py inside mini-board.pyz."""
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import PurePosixPath
from urllib.parse import parse_qs, unquote, urlsplit
import sys
from zipfile import ZipFile

from notes_core import MAX_BYTES, Notes, lan_addresses, local_teacher

MIME = {".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
        ".css": "text/css", ".json": "application/json", ".html": "text/html; charset=utf-8"}


class RequestError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


class Board(BaseHTTPRequestHandler):
    timeout = 20

    def log_message(self, *args):
        pass

    def respond(self, status, content, mime="application/json"):
        body = content if isinstance(content, bytes) else json.dumps(content).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def dispatch(self):
        if self.headers.get("Host") not in ("127.0.0.1:8030", "localhost:8030"):
            raise RequestError(403, "Open the board on this device.")
        url = urlsplit(self.path)
        if url.path not in ("/api/notes", "/api/notes/renew"):
            if self.command != "GET":
                raise RequestError(405, "Unavailable")
            # Only exact compiled web asset names in the archive are served.
            key = "board/" + ("index.html" if url.path == "/" else url.path[1:])
            try:
                data = self.server.archive.read(key)
            except KeyError:
                raise RequestError(404, "Unavailable")
            self.respond(200, data, MIME.get(PurePosixPath(key).suffix, "application/octet-stream"))
            return
        if not local_teacher(self.client_address[0], self.headers):
            raise RequestError(403, "Use the local teacher board.")
        params = parse_qs(url.query)
        session = params.get("session", [""])[0]
        notes = self.server.notes
        if self.command == "GET":
            self.respond(200, {"addresses": lan_addresses(), "active": notes.status()})
        elif self.command == "DELETE":
            notes.stop(session)
            self.respond(200, {"active": None})
        elif url.path == "/api/notes/renew":
            self.respond(200, notes.renew(session))
        else:
            address = params.get("address", [""])[0]
            title = unquote(self.headers.get("X-Notes-Title", "")).strip()
            if address not in lan_addresses():
                raise RequestError(400, "Choose an available classroom Wi-Fi address.")
            if not title or len(title) > 80 or not title.isprintable():
                raise RequestError(400, "Choose a title of 1 to 80 characters.")
            size = self.headers.get("Content-Length", "")
            if not size.isdecimal() or len(size) > 9 or not 0 < int(size) <= MAX_BYTES:
                raise RequestError(413, "Share a PDF up to 25 MB.")
            if self.headers.get("Content-Type") != "application/pdf":
                raise RequestError(415, "Choose a PDF.")
            data = self.rfile.read(int(size))
            if not data.startswith(b"%PDF-") or b"%%EOF" not in data[-1024:]:
                raise RequestError(400, "The PDF is incomplete.")
            self.respond(200, notes.start(address, title, data))

    def do_GET(self):
        try:
            self.dispatch()
        except RequestError as error:
            self.respond(error.code, {"detail": str(error)})
        except (ConnectionError, TimeoutError):
            pass

    do_POST = do_DELETE = do_GET


if __name__ == "__main__":
    with ZipFile(sys.argv[0]) as files, ThreadingHTTPServer(("127.0.0.1", 8030), Board) as server:
        server.archive = files
        server.notes = Notes(RequestError)
        print("Open http://127.0.0.1:8030/ in this device's browser. Press Ctrl+C to stop.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.notes.stop()
