"""
End-to-End Playwright Verification for the 5 Librarian Productivity Features
Runs against the live Python server (python/server.py) to verify:
1. Phone-as-Wireless-Scanner (scanner.html -> SSE -> desktop UI + desktop Simulate Scan)
2. Smart ID Scanner + Python Name-Parser (/api/parse-id -> Register Member & Issue Book)
3. 1-Click Semester Clearance Check (Cleared vs Blocked + ₱10/day fine)
4. ISBN Auto-Fill in Add Book (auto-populates Title, Author, Category, Cover)
5. One-Click Overdue Notice Export (Dashboard Overdue tab & Circulation Overdue tab + CSV download)
"""

import os
import sys
import threading

from playwright.sync_api import expect, sync_playwright

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from python.server import create_server


def run_tests():
    srv = create_server(host="127.0.0.1", port=0)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()

    base_url = f"http://127.0.0.1:{port}"
    errors = []

    try:
        with sync_playwright() as p:
            browser = None
            for ch in ("msedge", "chrome", None):
                try:
                    kwargs = {"headless": True}
                    if ch:
                        kwargs["channel"] = ch
                    browser = p.chromium.launch(**kwargs)
                    break
                except Exception:
                    continue
            if browser is None:
                raise RuntimeError("No Chromium/Edge/Chrome browser available for Playwright")

            context = browser.new_context(viewport={"width": 1280, "height": 860})
            page = context.new_page()
            page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))
            page.on(
                "console",
                lambda msg: errors.append(f"console.{msg.type}: {msg.text}")
                if msg.type == "error"
                else None,
            )
            page.on(
                "response",
                lambda res: errors.append(f"http.{res.status}: {res.url}")
                if res.status >= 400
                else None,
            )

            page.goto(base_url, wait_until="networkidle")
            page.evaluate("localStorage.clear()")
            page.reload(wait_until="networkidle")

            # 1. One-Click Overdue Notice Export (Dashboard Overdue tab)
            page.click("#tabOverdueLoans")
            expect(page.locator("#exportOverdueNoticesBtn")).to_be_visible()
            page.click("#exportOverdueNoticesBtn")
            expect(page.locator("#overdueNoticesModal")).to_have_class(
                "modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 is-open"
            )
            notice_text = page.locator("#overdueNoticesPreview").input_value()
            assert "Reyes, Shane L." in notice_text
            assert "Torres, Patricia Mae" in notice_text
            with page.expect_download() as dl_info:
                page.click("#downloadOverdueCsvBtn")
            assert dl_info.value.suggested_filename == "aclc-overdue-notices.csv"
            page.keyboard.press("Escape")
            page.click("#tabAllLoans")

            # 2. 1-Click Semester Clearance Check (Members Panel + Modal)
            page.click("button[data-nav='Members']")
            page.locator("[data-clearance-member='2022-0104']").click()
            expect(page.locator("#clearanceStatusBadge")).to_have_text("Cleared")
            expect(page.locator("#clearanceTotalFine")).to_have_text("₱0")

            page.fill("#clearanceQueryInput", "Reyes, Shane L.")
            page.click("#runClearanceCheckBtn")
            expect(page.locator("#clearanceStatusBadge")).to_have_text("Blocked")
            expect(page.locator("#clearanceOverdueCount")).to_have_text("1")
            assert "₱" in page.locator("#clearanceTotalFine").inner_text()
            page.keyboard.press("Escape")

            # 3. Smart ID Scanner in Register Member (Python /api/parse-id)
            page.click("#panelAddMemberBtn")
            page.click("#memberIdScannerDetails summary")
            page.fill("#memberIdRawText", "2025-0888\nJOSE P. DE LA CRUZ JR.\nBSBA")
            page.click("#parseMemberIdBtn")
            expect(page.locator("#newMemberStudentId")).to_have_value("2025-0888")
            expect(page.locator("#newMemberName")).to_have_value("De La Cruz, Jose P. Jr.")
            expect(page.locator("#newMemberDept")).to_have_value("BSBA")
            page.click("#addMemberForm button[type='submit']")
            assert "De La Cruz, Jose P. Jr." in page.locator("#membersTableBody").inner_text()

            # 4. ISBN Auto-Fill in Add Book
            page.click("button[data-nav='Books']")
            page.click("#panelAddBookBtn")
            page.fill("#newBookIsbn", "978-0-13-235088-4")
            page.click("#lookupIsbnBtn")
            expect(page.locator("#newBookTitle")).to_have_value(
                "Clean Code: A Handbook of Agile Software Craftsmanship"
            )
            expect(page.locator("#newBookAuthor")).to_have_value("Robert C. Martin")
            expect(page.locator("#newBookCategory")).to_have_value("Software Engineering")
            page.click("#addBookForm button[type='submit']")
            assert "Clean Code" in page.locator("#booksTableBody").inner_text()

            # 5. Smart ID Scanner in Issue Book
            page.click("button[data-nav='Dashboard']")
            page.click("#openIssueBookBtn")
            page.fill("#issueTitle", "Database Systems Concepts")
            page.click("#toggleIssueIdScannerBtn")
            page.fill("#issueIdRawText", "2025-0888\nJOSE P. DE LA CRUZ JR.")
            page.click("#parseIssueIdBtn")
            expect(page.locator("#issueBorrower")).to_have_value("De La Cruz, Jose P. Jr.")
            page.click("#issueBookForm button[type='submit']")
            assert "De La Cruz, Jose P. Jr." in page.locator("#borrowedTableBody").inner_text()

            # 6. Phone-as-Wireless-Scanner (Desktop Simulate Scan + Mobile scanner.html -> SSE -> Desktop)
            page.click("#openScannerBridgeBtn")
            expect(page.locator("#scannerUrlText")).to_have_value(f"{base_url}/scan")
            page.fill("#simScanCode", "2022-0104")
            page.select_option("#simScanTarget", "clearance")
            page.click("#simulateScanForm button[type='submit']")
            expect(page.locator("#clearanceStatusBadge")).to_have_text("Cleared")
            page.keyboard.press("Escape")

            # Open mobile scanner.html in a second tab and push a real scan over HTTP -> SSE
            phone_page = context.new_page()
            phone_page.on("pageerror", lambda err: errors.append(f"phone.pageerror: {err}"))
            phone_page.goto(f"{base_url}/scan", wait_until="networkidle")
            phone_page.click("[data-target='search']")
            phone_page.fill("#manualCodeInput", "Database Systems Concepts")
            phone_page.click("#manualScanForm button[type='submit']")
            expect(phone_page.locator("#lastScanBadge")).to_contain_text("Database Systems Concepts")

            # Verify desktop received the scan via SSE and filtered #globalSearch
            expect(page.locator("#globalSearch")).to_have_value("Database Systems Concepts")
            assert page.locator("#borrowedTableBody tr").count() >= 1

            # Verify returnBook scan routing resolves an ISBN to its active loan
            page.click("#openScannerBridgeBtn")
            page.fill("#simScanCode", "978-0-357-11241-0")
            page.select_option("#simScanTarget", "returnBook")
            page.click("#simulateScanForm button[type='submit']")
            expect(page.locator("#returnBookModal")).to_have_class(
                "modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 is-open"
            )
            selected_text = page.locator("#returnSelect option:checked").inner_text()
            assert "Fundamentals of Information Systems" in selected_text
            page.keyboard.press("Escape")

            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()

    if errors:
        print("CONSOLE/PAGE ERRORS:", errors)
        sys.exit(1)
    print("ALL 5 PRODUCTIVITY FEATURE E2E TESTS PASSED (0 errors)")


if __name__ == "__main__":
    run_tests()
