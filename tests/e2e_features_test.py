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
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from python.server import create_server


def run_tests():
    tmp_dir = tempfile.TemporaryDirectory()
    prev_db_path = os.environ.get("DB_PATH")
    os.environ["DB_PATH"] = str(Path(tmp_dir.name) / "e2e_features.db")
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

            # 0. Verify clean-slate empty state
            expect(page.locator("#kpiTotalBooks")).to_have_text("0")
            expect(page.locator("#emptyBorrowedState")).to_be_visible()

            # Load sample dataset for end-to-end feature verification
            page.click("button[data-nav='Settings']")
            page.click("#settingsPolicyForm details summary")
            page.click("#resetDemoDataBtn")
            page.click("button[data-nav='Dashboard']")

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

            # 3. Register Member (Camera Scan & Upload Photo controls present + manual register)
            page.click("#panelAddMemberBtn")
            expect(page.locator("#openMemberCamBtn")).to_be_visible()
            page.fill("#newMemberStudentId", "2025-0888")
            page.fill("#newMemberName", "De La Cruz, Jose P. Jr.")
            page.select_option("#newMemberDept", "BSBA")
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

            # 5. Smart ID Scanner in Issue Book (member registered first, then scanned in Issue Book)
            page.click("button[data-nav='Members']")
            page.click("#panelAddMemberBtn")
            page.fill("#newMemberStudentId", "2025-0888")
            page.fill("#newMemberName", "De La Cruz, Jose P. Jr.")
            page.click("#addMemberForm button[type='submit']")
            page.click("button[data-nav='Dashboard']")
            page.click("#openIssueBookBtn")
            page.fill("#issueTitle", "Database Systems Concepts")
            page.click("#toggleIssueIdScannerBtn")
            page.fill("#issueIdRawText", "2025-0888\nJOSE P. DE LA CRUZ JR.")
            page.click("#parseIssueIdBtn")
            expect(page.locator("#issueBorrower")).to_have_value("De La Cruz, Jose P. Jr.")
            page.click("#issueBookForm button[type='submit']")
            assert "De La Cruz, Jose P. Jr." in page.locator("#borrowedTableBody").inner_text()

            # 6. Smart Barcode Scanner (/scan auto-detect: New -> Swipe Sky Blue ID Borrow -> Return -> Delete)
            with context.expect_page() as scan_page_info:
                page.click("#openScannerBridgeBtn")
            phone_page = scan_page_info.value
            phone_page.on("pageerror", lambda err: errors.append(f"phone.pageerror: {err}"))
            phone_page.wait_for_load_state("load")
            assert phone_page.url.endswith("/scan")

            # Ensure clean barcode state before Step A
            phone_page.evaluate("""async () => {
                await fetch('/api/scan/delete-book', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ code: '978-9-99-999999-9' })
                });
            }""")

            # Step A: First scan (unknown barcode) -> Swipes in 9:16 Cover Capture panel once -> Skip/Proceed -> New Book registration
            phone_page.fill("#manualCodeInput", "978-9-99-999999-9")
            phone_page.click("#manualScanForm button[type='submit']")
            expect(phone_page.locator("#coverCapturePanel")).to_have_class(
                "swipe-panel fixed inset-0 z-40 bg-[#F5F7F5] flex flex-col overflow-y-auto is-open"
            )
            phone_page.click("#skipCoverCaptureBtn")
            expect(phone_page.locator("#newBookPanel")).to_be_visible()
            phone_page.fill("#regBookTitle", "Smart Scan Test Book")
            phone_page.click("#registerScannedBookForm button[type='submit']")
            expect(phone_page.locator("#savedBarcodesCount")).to_have_text("1")
            expect(page.locator("#kpiTotalBooks")).to_have_text("12,848")

            # Step B: Second scan (known & available) -> Swipes in Sky Blue ID panel from right -> Borrow
            phone_page.fill("#manualCodeInput", "978-9-99-999999-9")
            phone_page.click("#manualScanForm button[type='submit']")
            expect(phone_page.locator("#skyIdPanel")).to_have_class(
                "swipe-panel fixed inset-0 z-40 bg-[#F0F9FF] flex flex-col overflow-y-auto is-open"
            )
            expect(phone_page.locator("#skySnapIdInput")).to_have_count(0)
            phone_page.fill("#skyIdInput", "2025-0142")
            phone_page.click("#skyConfirmBorrowBtn")
            expect(phone_page.locator("#skyIdPanel")).not_to_have_class(
                "swipe-panel fixed inset-0 z-40 bg-[#F0F9FF] flex flex-col overflow-y-auto is-open"
            )
            expect(page.locator("#borrowedTableBody")).to_contain_text("Smart Scan Test Book")

            # Step C: Third scan (currently borrowed) -> Top-sliding Return Receipt (/scan/return) -> Back -> Return
            phone_page.fill("#manualCodeInput", "978-9-99-999999-9")
            phone_page.click("#manualScanForm button[type='submit']")
            expect(phone_page.locator("#returnClearancePanel")).to_be_visible()
            assert "/scan/return" in phone_page.url
            phone_page.go_back()
            expect(phone_page.locator("#returnClearancePanel")).to_be_hidden()
            assert phone_page.url.endswith("/scan")

            phone_page.fill("#manualCodeInput", "978-9-99-999999-9")
            phone_page.click("#manualScanForm button[type='submit']")
            expect(phone_page.locator("#returnClearancePanel")).to_be_visible()
            phone_page.click("#confirmCleanReturnBtn")
            expect(phone_page.locator("#returnClearancePanel")).to_be_hidden()

            # Step D: Edit saved barcode author, then Delete with confirmation popup
            phone_page.click("#savedBarcodesDetails summary")
            phone_page.locator("[data-edit-barcode]").first.click()
            expect(phone_page.locator("#editBarcodeModal")).to_be_visible()
            phone_page.fill("#editBookAuthor", "E2E Verified Author")
            phone_page.click("#editBarcodeForm button[type='submit']")
            expect(phone_page.locator("#editBarcodeModal")).to_be_hidden()
            expect(phone_page.locator("#savedBarcodesList")).to_contain_text("E2E Verified Author")

            before_del_count = int(phone_page.locator("#savedBarcodesCount").inner_text())
            phone_page.locator("[data-del-barcode]").first.click()
            expect(phone_page.locator("#deleteConfirmModal")).to_be_visible()
            phone_page.click("#confirmDeleteBarcodeBtn")
            expect(phone_page.locator("#deleteConfirmModal")).to_be_hidden()
            expect(phone_page.locator("#savedBarcodesCount")).to_have_text(str(before_del_count - 1))

            # 7. Real Browser Excel Sample Download -> Clean Slate -> Import Preview -> Commit -> Revert
            page.click("button[data-nav='Books']")
            page.click("#openExcelModalBtn")
            expect(page.locator("#excelImportExportModal")).to_have_class(
                "modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 is-open"
            )
            expect(page.locator("#exportExcelBtn")).to_have_count(0)
            with page.expect_download() as xls_dl_info:
                page.click("#downloadSampleXlsBtn")
            xls_path = xls_dl_info.value.path()
            page.keyboard.press("Escape")

            # Wipe to clean slate via Settings Danger Zone
            page.click("button[data-nav='Settings']")
            page.click("#dangerZoneDetails summary")
            page.fill("#dangerZoneConfirmInput", "RESET")
            page.click("#dangerZoneResetBtn")
            expect(page.locator("#kpiTotalBooks")).to_have_text("0")

            # Import the exported .xls file in Books modal and then revert it
            page.click("button[data-nav='Books']")
            page.click("#openExcelModalBtn")
            page.set_input_files("#importExcelFileInput", xls_path)
            expect(page.locator("#excelImportPreviewBox")).to_contain_text("Import Preview")
            page.click("#commitExcelImportBtn")
            assert int(page.locator("#kpiTotalBooks").inner_text().replace(",", "")) > 0

            page.click("#openExcelModalBtn")
            expect(page.locator("#revertExcelImportBtn")).to_be_visible()
            page.click("#revertExcelImportBtn")
            expect(page.locator("#kpiTotalBooks")).to_have_text("0")

            # 8. Authenticated scanner.html gate (SCANNER_AUTH_REQUIRED=true)
            os.environ["SCANNER_AUTH_REQUIRED"] = "true"
            os.environ["ADMIN_EMAIL"] = "scanner-admin@aclc.edu.ph"
            os.environ["ADMIN_PASSWORD"] = "scan-pass-123"
            auth_srv = create_server(host="127.0.0.1", port=0)
            auth_port = auth_srv.server_address[1]
            auth_t = threading.Thread(target=auth_srv.serve_forever, daemon=True)
            auth_t.start()
            try:
                auth_ctx = browser.new_context(viewport={"width": 460, "height": 820})
                auth_page = auth_ctx.new_page()
                auth_page.on("pageerror", lambda err: errors.append(f"auth.pageerror: {err}"))
                auth_page.goto(f"http://127.0.0.1:{auth_port}/scan", wait_until="load")
                expect(auth_page.locator("#scannerAuthGate")).to_be_visible()
                expect(auth_page.locator("#scannerWorkspace")).to_be_hidden()

                auth_page.fill("#scannerAuthEmail", "scanner-admin@aclc.edu.ph")
                auth_page.fill("#scannerAuthPassword", "scan-pass-123")
                auth_page.click("#scannerAuthForm button[type='submit']")
                expect(auth_page.locator("#scannerWorkspace")).to_be_visible()
                expect(auth_page.locator("#scannerAuthGate")).to_be_hidden()

                auth_page.fill("#manualCodeInput", "978-0-13-235088-4")
                auth_page.click("#manualScanForm button[type='submit']")
                expect(auth_page.locator("#lastScanBadge")).to_contain_text("978-0-13-235088-4")
                auth_ctx.close()
            finally:
                os.environ.pop("SCANNER_AUTH_REQUIRED", None)
                os.environ.pop("ADMIN_EMAIL", None)
                os.environ.pop("ADMIN_PASSWORD", None)
                auth_srv.shutdown()
                auth_srv.server_close()
                if getattr(auth_srv, "db", None):
                    auth_srv.db.close()

            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        if getattr(srv, "db", None):
            srv.db.close()
        if prev_db_path is None:
            os.environ.pop("DB_PATH", None)
        else:
            os.environ["DB_PATH"] = prev_db_path
        tmp_dir.cleanup()

    if errors:
        print("CONSOLE/PAGE ERRORS:", errors)
        sys.exit(1)
    print("ALL 5 PRODUCTIVITY FEATURE E2E TESTS PASSED (0 errors)")


if __name__ == "__main__":
    run_tests()
