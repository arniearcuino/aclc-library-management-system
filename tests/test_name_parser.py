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

    def test_supabase_auth_bearer_verification_and_login_proxy(self, tmp_path, monkeypatch):
        import urllib.error
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        from python.server import create_server

        user_calls = {"count": 0}
        revoked_tokens = set()

        class MockSupabaseHandler(BaseHTTPRequestHandler):
            def log_message(self, format, *args):
                pass

            def do_GET(self):
                if self.path == "/auth/v1/user":
                    user_calls["count"] += 1
                    apikey = self.headers.get("apikey")
                    auth = self.headers.get("Authorization") or ""
                    token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
                    if apikey == "test-anon-key" and token in ("supa-valid-jwt", "supa-proxied-jwt") and token not in revoked_tokens:
                        body = json.dumps({
                            "id": "usr-123",
                            "email": "librarian@aclc.edu.ph",
                            "role": "authenticated",
                        }).encode("utf-8")
                        self.send_response(200)
                        self.send_header("Content-Type", "application/json")
                        self.send_header("Content-Length", str(len(body)))
                        self.end_headers()
                        self.wfile.write(body)
                        return
                    body = json.dumps({"error": "invalid_jwt"}).encode("utf-8")
                    self.send_response(401)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return
                self.send_response(404)
                self.end_headers()

            def do_POST(self):
                if self.path.startswith("/auth/v1/token"):
                    length = int(self.headers.get("Content-Length") or 0)
                    payload = json.loads(self.rfile.read(length).decode("utf-8"))
                    apikey = self.headers.get("apikey")
                    if (
                        apikey == "test-anon-key"
                        and payload.get("email") == "librarian@aclc.edu.ph"
                        and payload.get("password") == "strong-supa-pass"
                    ):
                        body = json.dumps({
                            "access_token": "supa-proxied-jwt",
                            "token_type": "bearer",
                            "expires_in": 3600,
                            "user": {
                                "id": "usr-123",
                                "email": "librarian@aclc.edu.ph",
                                "role": "authenticated",
                            },
                        }).encode("utf-8")
                        self.send_response(200)
                        self.send_header("Content-Type", "application/json")
                        self.send_header("Content-Length", str(len(body)))
                        self.end_headers()
                        self.wfile.write(body)
                        return
                    body = json.dumps({"error": "invalid_grant", "error_description": "Invalid login credentials"}).encode("utf-8")
                    self.send_response(400)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return
                self.send_response(404)
                self.end_headers()

        supa_srv = ThreadingHTTPServer(("127.0.0.1", 0), MockSupabaseHandler)
        supa_port = supa_srv.server_address[1]
        supa_t = threading.Thread(target=supa_srv.serve_forever, daemon=True)
        supa_t.start()

        monkeypatch.setenv("SUPABASE_URL", f"http://127.0.0.1:{supa_port}")
        monkeypatch.setenv("SUPABASE_ANON_KEY", "test-anon-key")
        monkeypatch.setenv("SCANNER_AUTH_REQUIRED", "true")
        monkeypatch.setenv("DB_PATH", str(tmp_path / "supa_auth.db"))
        monkeypatch.delenv("ADMIN_EMAIL", raising=False)
        monkeypatch.delenv("ADMIN_PASSWORD", raising=False)

        srv = create_server(host="127.0.0.1", port=0)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        base = f"http://127.0.0.1:{port}"
        try:
            # 1. /env.js exposes SUPABASE_URL and SUPABASE_ANON_KEY
            with urllib.request.urlopen(f"{base}/env.js") as resp:
                env_js = resp.read().decode("utf-8")
                assert f"http://127.0.0.1:{supa_port}" in env_js
                assert "test-anon-key" in env_js

            # 2. Unauthenticated /api/auth/me and /api/scan/push -> 401
            with pytest.raises(urllib.error.HTTPError) as exc_me:
                urllib.request.urlopen(f"{base}/api/auth/me")
            assert exc_me.value.code == 401

            unauth_push = urllib.request.Request(
                f"{base}/api/scan/push",
                data=json.dumps({"code": "978-0-13-235088-4"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with pytest.raises(urllib.error.HTTPError) as exc_push:
                urllib.request.urlopen(unauth_push)
            assert exc_push.value.code == 401

            # 3. Invalid Bearer token -> 401
            bad_me = urllib.request.Request(
                f"{base}/api/auth/me",
                headers={"Authorization": "Bearer invalid-jwt"},
            )
            with pytest.raises(urllib.error.HTTPError) as exc_bad:
                urllib.request.urlopen(bad_me)
            assert exc_bad.value.code == 401

            # 4. Valid Supabase Bearer token on /api/auth/me -> 200
            good_me = urllib.request.Request(
                f"{base}/api/auth/me",
                headers={"Authorization": "Bearer supa-valid-jwt"},
            )
            with urllib.request.urlopen(good_me) as resp:
                me_data = json.loads(resp.read().decode("utf-8"))
            assert me_data["ok"] is True
            assert me_data["authenticated"] is True
            assert me_data["admin"]["email"] == "librarian@aclc.edu.ph"
            calls_after_me = user_calls["count"]

            # 5. Valid Supabase Bearer token on /api/scan/push -> 200 + cached (no extra /auth/v1/user call)
            good_push = urllib.request.Request(
                f"{base}/api/scan/push",
                data=json.dumps({"code": "978-0-13-235088-4", "target": "addBook"}).encode("utf-8"),
                headers={"Content-Type": "application/json", "Authorization": "Bearer supa-valid-jwt"},
                method="POST",
            )
            with urllib.request.urlopen(good_push) as resp:
                push_data = json.loads(resp.read().decode("utf-8"))
            assert push_data["ok"] is True
            assert push_data["event"]["code"] == "978-0-13-235088-4"
            assert user_calls["count"] == calls_after_me

            # 6. /api/auth/login proxies to Supabase /auth/v1/token
            bad_login = urllib.request.Request(
                f"{base}/api/auth/login",
                data=json.dumps({"email": "librarian@aclc.edu.ph", "password": "wrong"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with pytest.raises(urllib.error.HTTPError) as exc_login:
                urllib.request.urlopen(bad_login)
            assert exc_login.value.code == 401

            good_login = urllib.request.Request(
                f"{base}/api/auth/login",
                data=json.dumps({"email": "librarian@aclc.edu.ph", "password": "strong-supa-pass"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(good_login) as resp:
                login_data = json.loads(resp.read().decode("utf-8"))
                cookie_hdr = resp.headers.get("Set-Cookie") or ""
            assert login_data["ok"] is True
            assert login_data["token"] == "supa-proxied-jwt"
            assert login_data["admin"]["email"] == "librarian@aclc.edu.ph"
            assert "aclc_session=supa-proxied-jwt" in cookie_hdr

            # 7. /api/auth/logout evicts token cache
            revoked_tokens.add("supa-valid-jwt")
            logout_req = urllib.request.Request(
                f"{base}/api/auth/logout",
                headers={"Authorization": "Bearer supa-valid-jwt"},
                method="POST",
            )
            with urllib.request.urlopen(logout_req) as resp:
                assert json.loads(resp.read().decode("utf-8"))["ok"] is True

            with pytest.raises(urllib.error.HTTPError) as exc_after_logout:
                urllib.request.urlopen(good_me)
            assert exc_after_logout.value.code == 401
        finally:
            srv.shutdown()
            srv.server_close()
            srv.db.close()
            supa_srv.shutdown()
            supa_srv.server_close()

    def test_smart_barcode_lifecycle_and_overdue_payment(self, tmp_path):
        from pathlib import Path
        from python.db import LibraryDB

        db = LibraryDB(tmp_path / "smart_scan.db", schema_path=Path("db/schema.sql"))
        try:
            # 1. Unknown barcode -> new
            assert db.lookup_barcode("978-1-23-456789-0")["status"] == "new"

            # 2. Register book -> available
            book = db.register_book({"code": "978-1-23-456789-0", "title": "Smart Algorithms", "copies": 1})
            assert book["isbn"] == "978-1-23-456789-0"
            assert db.lookup_barcode("978-1-23-456789-0")["status"] == "available"

            # 3. Borrow -> borrowed
            borrow_res = db.borrow_by_barcode("978-1-23-456789-0", "Dela Cruz, Juan P.", student_id="2025-0142", dept="BSIT")
            assert borrow_res["ok"] is True
            assert db.lookup_barcode("978-1-23-456789-0")["status"] == "borrowed"

            # Force loan overdue in DB
            with db._lock:
                db._conn.execute("UPDATE loans SET status = 'Overdue', due_date = 'Jan 01, 2025' WHERE id = ?", (borrow_res["loan"]["id"],))
                db._conn.commit()

            # 4. Return without paying (no ID required) -> logs unpaid fine
            ret_unpaid = db.return_by_barcode("978-1-23-456789-0", pay_fine=False, fine_rate=10.0)
            assert ret_unpaid["ok"] is True
            assert ret_unpaid["was_overdue"] is True
            assert ret_unpaid["fine_paid"] is False

            # 5. Next borrow for same student is blocked until paid
            blocked = db.borrow_by_barcode("978-1-23-456789-0", "Dela Cruz, Juan P.", student_id="2025-0142")
            assert blocked["ok"] is False
            assert blocked["blocked"] is True
            total_due = blocked["clearance"]["total_due"]
            assert total_due > 0

            # 6. Pay fine with cash tendered -> calculates paid & change, unblocks borrow
            pay_res = db.pay_member_fines("2025-0142", tendered=total_due + 25.0)
            assert pay_res["ok"] is True
            assert pay_res["paid_amount"] == total_due
            assert pay_res["change"] == 25.0
            assert pay_res["total_collected"] == total_due

            unblocked = db.borrow_by_barcode("978-1-23-456789-0", "Dela Cruz, Juan P.", student_id="2025-0142")
            assert unblocked["ok"] is True

            # 7. Delete barcode
            deleted = db.delete_book("978-1-23-456789-0")
            assert deleted is not None
            assert db.lookup_barcode("978-1-23-456789-0")["status"] == "new"
        finally:
            db.close()


