import json
import threading
import urllib.error
import urllib.request

import pytest

from python.name_parser import extract_text_from_image_base64, parse_id_text
from python.server import create_server


class TestNameParser:
    def test_first_middle_surname(self):
        res = parse_id_text("MARIA ANGELICA D. DELA CRUZ")
        assert res["ok"] is True
        assert res["first_name"] == "Maria Angelica"
        assert res["middle_name"] == "D."
        assert res["last_name"] == "Dela Cruz"
        assert res["full_name"] == "Dela Cruz, Maria Angelica D."

    def test_surname_comma_first_middle(self):
        res = parse_id_text("DELOS SANTOS, JUANITO M.")
        assert res["ok"] is True
        assert res["last_name"] == "Delos Santos"
        assert res["first_name"] == "Juanito"
        assert res["middle_name"] == "M."
        assert res["full_name"] == "Delos Santos, Juanito M."

    def test_multi_word_surnames_and_suffixes(self):
        cases = [
            ("JOSE P. DE LA CRUZ JR.", "De La Cruz, Jose P. Jr."),
            ("CARLO SAN JUAN III", "San Juan, Carlo III"),
            ("SAN JOSE, ANA L. SR.", "San Jose, Ana L. Sr."),
            ("ELENA R. STA. MARIA", "Sta. Maria, Elena R."),
            ("MARK LESTER BAUTISTA II", "Bautista, Mark Lester II"),
            ("DE LOS REYES, KYLE ANDREI", "De Los Reyes, Kyle Andrei"),
        ]
        for raw, expected in cases:
            res = parse_id_text(raw)
            assert res["ok"] is True, f"Failed for {raw}"
            assert res["full_name"] == expected, f"{raw} -> {res['full_name']} != {expected}"

    def test_multiline_academic_id_card_ocr_text(self):
        raw = """
        ACLC COLLEGE ORMOC CITY
        STUDENT IDENTIFICATION CARD
        ID NO: 2025-0142
        NAME: DELA CRUZ, MARIA ANGELICA D.
        BSIT
        VALID UNTIL SY 2025-2026
        """
        res = parse_id_text(raw)
        assert res["ok"] is True
        assert res["student_id"] == "2025-0142"
        assert res["department"] == "BSIT"
        assert res["full_name"] == "Dela Cruz, Maria Angelica D."

    def test_department_aliases(self):
        assert parse_id_text("2024-1001\nJuan Santos\nBachelor of Secondary Education")["department"] == "BSED"
        assert parse_id_text("2024-1002\nAna Reyes\nBS Business Administration")["department"] == "BSBA"
        assert parse_id_text("FAC-019\nDr. Roberto Lim\nFaculty")["department"] == "Faculty"
        assert parse_id_text("2025-0011\nKyle Manlangit\nBS Information Technology")["department"] == "BSIT"
        bachelor_res = parse_id_text("2025-0777\nProgram: Bachelor of Science in Information Technology\nMARIA CLARA DE LOS SANTOS")
        assert bachelor_res["department"] == "BSIT"
        assert bachelor_res["full_name"] == "De Los Santos, Maria Clara"

    def test_empty_and_edge_cases(self):
        empty = parse_id_text("   ")
        assert empty["ok"] is False
        assert empty["full_name"] == ""

        id_only = parse_id_text("2025-0999")
        assert id_only["ok"] is True
        assert id_only["student_id"] == "2025-0999"
        assert id_only["full_name"] == ""

    def test_ocr_graceful_fallback_without_pytesseract(self):
        res = extract_text_from_image_base64("data:image/png;base64,iVBORw0KGgo=")
        # Either pytesseract is installed or it gracefully reports ocr_available=False
        assert "ocr_available" in res
        if not res["ocr_available"]:
            assert res["ok"] is False
            assert "pytesseract" in res["error"].lower()


@pytest.fixture(scope="module")
def api_server():
    srv = create_server(host="127.0.0.1", port=0)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{port}"
    srv.shutdown()
    srv.server_close()


class TestServerEndpoints:
    def test_health(self, api_server):
        with urllib.request.urlopen(f"{api_server}/api/health") as resp:
            data = json.loads(resp.read().decode("utf-8"))
        assert data["ok"] is True
        assert "ocr_available" in data

    def test_parse_id_endpoint(self, api_server):
        payload = json.dumps({"text": "2025-0555\nJUAN A. DELA CRUZ JR.\nBSIT"}).encode("utf-8")
        req = urllib.request.Request(
            f"{api_server}/api/parse-id",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        assert data["ok"] is True
        assert data["student_id"] == "2025-0555"
        assert data["full_name"] == "Dela Cruz, Juan A. Jr."
        assert data["department"] == "BSIT"

    def test_scan_push_and_poll(self, api_server):
        payload = json.dumps({"code": "978-0-13-235088-4", "target": "addBook", "source": "phone"}).encode("utf-8")
        req = urllib.request.Request(
            f"{api_server}/api/scan/push",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req) as resp:
            pushed = json.loads(resp.read().decode("utf-8"))
        assert pushed["ok"] is True
        seq = pushed["event"]["seq"]

        with urllib.request.urlopen(f"{api_server}/api/scan/poll?since={seq - 1}") as resp:
            polled = json.loads(resp.read().decode("utf-8"))
        assert len(polled["events"]) == 1
        assert polled["events"][0]["code"] == "978-0-13-235088-4"
        assert polled["events"][0]["target"] == "addBook"

    def test_security_path_blocking_and_env_js(self, api_server):
        import urllib.error

        for blocked in ["/.env", "/.git/config", "/config/env.local.js", "/python/server.py", "/tests/e2e_test.py", "/db/schema.sql"]:
            with pytest.raises(urllib.error.HTTPError) as exc_info:
                urllib.request.urlopen(f"{api_server}{blocked}")
            assert exc_info.value.code == 403, f"Expected 403 for {blocked}"

        for malformed in ["/%ZZ", "/..%2f.env"]:
            with pytest.raises(urllib.error.HTTPError) as exc_info:
                urllib.request.urlopen(f"{api_server}{malformed}")
            assert exc_info.value.code == 400, f"Expected 400 for {malformed}"

        with urllib.request.urlopen(f"{api_server}/env.js") as resp:
            assert resp.status == 200
            assert "no-store" in (resp.headers.get("Cache-Control") or "")
            body = resp.read().decode("utf-8")
            assert "DB_URL" not in body
            assert "API_KEY" not in body

    def test_admin_auth_gate_and_sqlite_persistence(self, tmp_path, monkeypatch):
        import urllib.error
        from python.server import create_server

        monkeypatch.setenv("SCANNER_AUTH_REQUIRED", "true")
        monkeypatch.setenv("ADMIN_EMAIL", "admin@aclc.edu.ph")
        monkeypatch.setenv("ADMIN_PASSWORD", "SecretPass123!")
        monkeypatch.setenv("DB_PATH", str(tmp_path / "test_auth.db"))

        srv = create_server(host="127.0.0.1", port=0)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        base = f"http://127.0.0.1:{port}"
        try:
            # Unauthenticated push -> 401
            req = urllib.request.Request(
                f"{base}/api/scan/push",
                data=json.dumps({"code": "978-0-13-235088-4"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with pytest.raises(urllib.error.HTTPError) as exc_info:
                urllib.request.urlopen(req)
            assert exc_info.value.code == 401

            # Login -> 200 + token
            login_req = urllib.request.Request(
                f"{base}/api/auth/login",
                data=json.dumps({"email": "admin@aclc.edu.ph", "password": "SecretPass123!"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(login_req) as resp:
                login_data = json.loads(resp.read().decode("utf-8"))
            assert login_data["ok"] is True
            token = login_data["token"]

            # Authenticated push -> 200 + persisted in SQLite
            auth_req = urllib.request.Request(
                f"{base}/api/scan/push",
                data=json.dumps({"code": "978-0-13-235088-4", "target": "addBook"}).encode("utf-8"),
                headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
                method="POST",
            )
            with urllib.request.urlopen(auth_req) as resp:
                push_data = json.loads(resp.read().decode("utf-8"))
            assert push_data["ok"] is True
            events = srv.db.recent_scan_events()
            assert len(events) == 1
            assert events[0]["code"] == "978-0-13-235088-4"
        finally:
            srv.shutdown()
            srv.server_close()
            srv.db.close()

    def test_lan_scan_only_restriction(self, tmp_path, monkeypatch):
        from python.server import ScanBroker, create_handler, ROOT_DIR
        from io import BytesIO

        broker = ScanBroker()
        handler_cls = create_handler(ROOT_DIR, broker, "https://openlibrary.org/api/books", lan_scan_only=True)

        class DummyHandler(handler_cls):
            def __init__(self, path, client_ip):
                self.path = path
                self.client_address = (client_ip, 50000)
                self.request_version = "HTTP/1.1"
                self.command = "GET"
                self.headers = {}
                self.wfile = BytesIO()
                self._headers_buffer = []
                self.status_code = None

            def send_response(self, code, message=None):
                self.status_code = code

            def send_header(self, keyword, value):
                pass

            def end_headers(self):
                pass

        # Non-loopback client blocked on / (403)
        h_root = DummyHandler("/", "192.168.1.50")
        h_root.do_GET()
        assert h_root.status_code == 403

        # Non-loopback client allowed on /scan (200)
        h_scan = DummyHandler("/scan", "192.168.1.50")
        h_scan.do_GET()
        assert h_scan.status_code == 200

    def test_https_self_signed_cert_and_server(self, tmp_path, monkeypatch):
        import shutil
        import ssl
        from python.server import create_server

        has_crypto = False
        try:
            import cryptography  # noqa: F401
            has_crypto = True
        except ImportError:
            pass
        if not has_crypto and not shutil.which("openssl"):
            pytest.skip("Neither cryptography nor openssl available")

        monkeypatch.setenv("SSL_CERT_FILE", str(tmp_path / "cert.pem"))
        monkeypatch.setenv("SSL_KEY_FILE", str(tmp_path / "key.pem"))
        monkeypatch.setenv("DB_PATH", str(tmp_path / "https.db"))
        monkeypatch.setenv("ADMIN_EMAIL", "admin@aclc.edu.ph")
        monkeypatch.setenv("ADMIN_PASSWORD", "https-secret")

        srv = create_server(host="127.0.0.1", port=0, https_enabled=True)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            ctx = ssl._create_unverified_context()
            with urllib.request.urlopen(f"https://127.0.0.1:{port}/api/health", context=ctx) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            assert data["ok"] is True

            req = urllib.request.Request(
                f"https://127.0.0.1:{port}/api/auth/login",
                data=json.dumps({"email": "admin@aclc.edu.ph", "password": "https-secret"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, context=ctx) as resp:
                cookie_hdr = resp.headers.get("Set-Cookie") or ""
                assert "aclc_session=" in cookie_hdr
                assert "; Secure" in cookie_hdr
        finally:
            srv.shutdown()
            srv.server_close()
            srv.db.close()

