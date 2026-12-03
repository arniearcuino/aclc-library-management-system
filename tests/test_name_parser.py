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
