"""
Local Library Productivity Server (Stdlib ThreadingHTTPServer)
Provides:
- Static serving for the Library Management System & Mobile Scanner (/scan)
- Wireless Scanner SSE + Polling Bridge (/api/scan/push, /api/scan/stream, /api/scan/poll)
- Smart ID Parser API (/api/parse-id)
- Optional ISBN lookup proxy (/api/isbn)
"""

from __future__ import annotations

import argparse
import json
import os
import threading
import time
import urllib.error
import urllib.request
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List
from urllib.parse import parse_qs, urlparse

from .name_parser import extract_text_from_image_base64, is_ocr_available, parse_id_text

ROOT_DIR = Path(__file__).resolve().parent.parent


def load_dotenv(env_path: Path) -> Dict[str, str]:
    values: Dict[str, str] = {}
    if not env_path.exists():
        return values
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        key = k.strip()
        val = v.strip().strip('"').strip("'")
        if key and val:
            values[key] = val
    return values


class ScanBroker:
    """Thread-safe in-memory scan event queue with condition variable for SSE."""

    def __init__(self, max_events: int = 100) -> None:
        self._lock = threading.Lock()
        self._cond = threading.Condition(self._lock)
        self._seq = 0
        self._events: List[Dict[str, Any]] = []
        self._max_events = max_events

    def push(self, code: str, target: str = "auto", source: str = "phone") -> Dict[str, Any]:
        with self._cond:
            self._seq += 1
            event = {
                "seq": self._seq,
                "code": str(code).strip(),
                "target": str(target or "auto").strip() or "auto",
                "source": str(source or "phone").strip() or "phone",
                "ts": time.time(),
            }
            self._events.append(event)
            if len(self._events) > self._max_events:
                self._events = self._events[-self._max_events :]
            self._cond.notify_all()
            return event

    def since(self, seq: int) -> Dict[str, Any]:
        with self._lock:
            events = [e for e in self._events if e["seq"] > seq]
            return {"seq": self._seq, "events": events}

    def wait_for_next(self, last_seq: int, timeout: float = 15.0) -> List[Dict[str, Any]]:
        with self._cond:
            events = [e for e in self._events if e["seq"] > last_seq]
            if events:
                return events
            self._cond.wait(timeout=timeout)
            return [e for e in self._events if e["seq"] > last_seq]


def create_handler(root_dir: Path, broker: ScanBroker, open_library_url: str):
    class LibraryRequestHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(root_dir), **kwargs)

        def handle(self):
            try:
                super().handle()
            except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                pass

        def log_message(self, format, *args):
            # Keep test output clean
            pass

        def _send_json(self, payload: Dict[str, Any], status: int = 200) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _read_json_body(self) -> Dict[str, Any]:
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0:
                return {}
            raw = self.rfile.read(length)
            return json.loads(raw.decode("utf-8"))

        def do_OPTIONS(self) -> None:
            self.send_response(HTTPStatus.NO_CONTENT)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()

        def end_headers(self) -> None:
            if getattr(self, "_set_bridge_cookie", False):
                self.send_header("Set-Cookie", "aclc_bridge=1; Path=/; SameSite=Lax")
                self._set_bridge_cookie = False
            super().end_headers()

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            if path in ("/", "/aclc_college_ormoc_city_library_management_system.html"):
                self._set_bridge_cookie = True
                if path == "/":
                    self.path = "/aclc_college_ormoc_city_library_management_system.html"
                return super().do_GET()

            if path in ("/scan", "/scanner.html"):
                self._set_bridge_cookie = True
                self.path = "/scanner.html"
                return super().do_GET()

            if path == "/api/health":
                return self._send_json({"ok": True, "ocr_available": is_ocr_available()})

            if path == "/api/scan/poll":
                qs = parse_qs(parsed.query)
                try:
                    since = int(qs.get("since", ["0"])[0])
                except ValueError:
                    since = 0
                return self._send_json(broker.since(since))

            if path == "/api/scan/stream":
                qs = parse_qs(parsed.query)
                try:
                    last_seq = int(qs.get("since", ["0"])[0])
                except ValueError:
                    last_seq = 0

                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Connection", "keep-alive")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()

                try:
                    self.wfile.write(b": connected\n\n")
                    self.wfile.flush()
                    while True:
                        events = broker.wait_for_next(last_seq, timeout=12.0)
                        if events:
                            for ev in events:
                                last_seq = ev["seq"]
                                data = json.dumps(ev).encode("utf-8")
                                self.wfile.write(b"event: scan\ndata: " + data + b"\n\n")
                            self.wfile.flush()
                        else:
                            self.wfile.write(b": keepalive\n\n")
                            self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, OSError):
                    return

            if path == "/api/isbn":
                qs = parse_qs(parsed.query)
                code = "".join(ch for ch in (qs.get("code", [""])[0]) if ch.isalnum())
                if not code:
                    return self._send_json({"ok": False, "error": "ISBN is required."}, status=400)
                try:
                    api_url = f"{open_library_url}?bibkeys=ISBN:{code}&format=json&jscmd=data"
                    req = urllib.request.Request(api_url, headers={"User-Agent": "ACLCLibrary/1.0"})
                    with urllib.request.urlopen(req, timeout=4.0) as resp:
                        raw = json.loads(resp.read().decode("utf-8"))
                    entry = raw.get(f"ISBN:{code}")
                    if not entry:
                        return self._send_json({"ok": False, "error": "ISBN not found on Open Library."}, status=404)
                    authors = ", ".join(a.get("name", "") for a in entry.get("authors", []) if a.get("name"))
                    subjects = [s.get("name", "") for s in entry.get("subjects", []) if s.get("name")]
                    cover = entry.get("cover", {}).get("medium") or entry.get("cover", {}).get("small") or ""
                    return self._send_json({
                        "ok": True,
                        "data": {
                            "isbn": code,
                            "title": entry.get("title", ""),
                            "author": authors,
                            "category": subjects[0] if subjects else "General",
                            "coverUrl": cover,
                            "source": "openlibrary",
                        },
                    })
                except (urllib.error.URLError, TimeoutError, ValueError) as exc:
                    return self._send_json({"ok": False, "error": f"Lookup unavailable: {exc}"}, status=502)

            return super().do_GET()

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            if path == "/api/parse-id":
                try:
                    body = self._read_json_body()
                except ValueError:
                    return self._send_json({"ok": False, "error": "Invalid JSON body."}, status=400)

                if body.get("image_base64"):
                    result = extract_text_from_image_base64(str(body["image_base64"]))
                    status = 200 if result.get("ok") else 422
                    return self._send_json(result, status=status)

                result = parse_id_text(str(body.get("text", "")))
                result["ocr_available"] = is_ocr_available()
                status = 200 if result.get("ok") else 400
                return self._send_json(result, status=status)

            if path == "/api/scan/push":
                try:
                    body = self._read_json_body()
                except ValueError:
                    return self._send_json({"ok": False, "error": "Invalid JSON body."}, status=400)

                code = str(body.get("code", "")).strip()
                if not code:
                    return self._send_json({"ok": False, "error": "Scanned code is required."}, status=400)

                event = broker.push(
                    code=code,
                    target=str(body.get("target", "auto")),
                    source=str(body.get("source", "phone")),
                )
                return self._send_json({"ok": True, "event": event})

            return self._send_json({"ok": False, "error": "Not found"}, status=404)

    return LibraryRequestHandler


class LibraryHTTPServer(ThreadingHTTPServer):
    request_queue_size = 128
    allow_reuse_address = True


def create_server(host: str = "0.0.0.0", port: int = 8765, root_dir: Path = ROOT_DIR) -> ThreadingHTTPServer:
    env_vals = load_dotenv(root_dir / ".env")
    open_lib = os.environ.get("OPEN_LIBRARY_API_URL") or env_vals.get(
        "OPEN_LIBRARY_API_URL", "https://openlibrary.org/api/books"
    )
    broker = ScanBroker()
    handler_cls = create_handler(root_dir, broker, open_lib)
    server = LibraryHTTPServer((host, port), handler_cls)
    server.daemon_threads = True
    return server


def main() -> None:
    env_vals = load_dotenv(ROOT_DIR / ".env")
    default_host = os.environ.get("SERVER_HOST") or env_vals.get("SERVER_HOST", "0.0.0.0")
    default_port = int(os.environ.get("SERVER_PORT") or env_vals.get("SERVER_PORT", "8765"))

    parser = argparse.ArgumentParser(description="ACLC Library Productivity Server")
    parser.add_argument("--host", default=default_host)
    parser.add_argument("--port", type=int, default=default_port)
    args = parser.parse_args()

    srv = create_server(host=args.host, port=args.port)
    actual_port = srv.server_address[1]
    print(f"ACLC Library Server running at http://127.0.0.1:{actual_port}")
    print(f"Mobile Scanner URL: http://127.0.0.1:{actual_port}/scan")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
