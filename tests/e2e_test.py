import http.server
import socketserver
import threading
import os
import sys
from playwright.sync_api import sync_playwright, expect

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)
    def log_message(self, format, *args):
        pass

def start_server():
    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port

def run_tests():
    httpd, port = start_server()
    url = f"http://127.0.0.1:{port}/aclc_college_ormoc_city_library_management_system.html"
    errors = []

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
        page = browser.new_page(viewport={"width": 1280, "height": 860})
        page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))
        page.on("console", lambda msg: errors.append(f"console.{msg.type}: {msg.text}") if msg.type == "error" else None)
        page.on("response", lambda res: errors.append(f"http.{res.status}: {res.url}") if res.status >= 400 else None)

        page.goto(url, wait_until="networkidle")
        page.evaluate("localStorage.clear()")
        page.reload(wait_until="networkidle")

        # 0. Zero-Population Clean Slate Check
        expect(page.locator("#kpiTotalBooks")).to_have_text("0")
        expect(page.locator("#borrowedTableBody tr")).to_have_count(0)
        assert page.locator("#emptyBorrowedState").is_visible()
        assert "Sorry, nothing added yet" in page.locator("#emptyBorrowedTitle").inner_text()

        # Populate sample data via Settings -> Reset Sample Data for full CRUD & workflow verification
        page.click("button[data-nav='Settings']")
        page.click("#settingsPolicyForm details summary")
        page.click("#resetDemoDataBtn")
        page.click("button[data-nav='Dashboard']")

        # 1. Dashboard KPIs & Table
        expect(page.locator("#kpiTotalBooks")).to_have_text("12,846")
        expect(page.locator("#borrowedTableBody tr")).to_have_count(5)

        # 2. Segmented Tabs (All / Overdue) + Empty State
        page.click("#tabOverdueLoans")
        assert page.locator("#borrowedTableBody tr").count() == 2
        page.click("#tabAllLoans")
        assert page.locator("#borrowedTableBody tr").count() == 5

        # Cross-panel global search dropdown + Escape + Clear
        page.fill("#globalSearch", "Database Systems")
        assert page.locator("#globalSearchDropdown").is_visible()
        page.keyboard.press("Escape")
        assert not page.locator("#globalSearchDropdown").is_visible()
        page.fill("#globalSearch", "NON_EXISTENT_BOOK_XYZ")
        assert page.locator("#emptyBorrowedState").is_visible()
        page.click("#emptyClearFilterBtn")
        assert page.locator("#borrowedTableBody tr").count() == 5

        # 3. Loan Detail Drawer (Adjust Loan toggle -> Renew, Toggle Overdue, Return)
        page.locator("#borrowedTableBody tr").first.click()
        assert page.locator("#loanDetailDrawer").evaluate("el => el.classList.contains('is-open')")
        page.click("#drawerAdjustLoanDetails summary")
        page.click("#drawerRenewBtn")
        page.click("#drawerAdjustLoanDetails summary")
        page.click("#drawerToggleOverdueBtn")
        page.click("#drawerReturnBtn")
        assert page.locator("#borrowedTableBody tr").count() == 4
        assert page.locator("#kpiBorrowed").inner_text() == "755"

        # 4. Issue Book Modal & Return Book Modal
        page.click("#openIssueBookBtn")
        page.fill("#issueTitle", "Database Systems Concepts")
        page.fill("#issueBorrower", "Dela Cruz, Maria Angelica")
        page.click("#issueBookForm button[type='submit']")
        assert page.locator("#borrowedTableBody tr").count() == 5
        assert page.locator("#kpiBorrowed").inner_text() == "756"

        page.click("#openReturnBookBtn")
        page.click("#returnBookForm button[type='submit']")
        assert page.locator("#borrowedTableBody tr").count() == 4

        # 5. Topbar Popovers & Calendar Drawer
        page.click("#openCalendarBtn")
        assert page.locator("#calendarDrawer").evaluate("el => el.classList.contains('is-open')")
        assert "Start of Enrollment" in page.locator("#calendarDrawerBody").inner_text()
        page.keyboard.press("Escape")
        assert not page.locator("#calendarDrawer").evaluate("el => el.classList.contains('is-open')")

        page.click("#notifBtn")
        assert page.locator("#notifDropdown").is_visible()
        page.click("#markReadBtn")
        assert page.locator("#notifDot").is_hidden()

        page.click("#profileBtn")
        assert page.locator("#profileDropdown").is_visible()
        assert page.locator("#logoutBtn").is_visible()
        page.click("#openCalendarBtn")
        assert page.locator("#calendarDrawer").evaluate("el => el.classList.contains('is-open')")
        page.keyboard.press("Escape")

        # 6. Books Panel CRUD (Add, 3-state sort, Edit with dirty-save & custom coverUrl, Delete)
        page.click("button[data-nav='Books']")
        assert page.locator("#pageTitle").inner_text() == "Books"
        page.click("#panelAddBookBtn")
        page.fill("#newBookTitle", "Clean Code")
        page.fill("#newBookAuthor", "Robert C. Martin")
        page.fill("#newBookIsbn", "978-0-13-235088-4")
        page.fill("#newBookCopies", "4")
        page.fill("#newBookCategory", "Software Engineering")
        page.click("#addBookForm button[type='submit']")
        assert page.locator("#booksTableBody tr").count() == 6
        assert page.locator("#kpiTotalBooks").inner_text() == "12,850"

        # 3-state column sorting (Asc -> Desc -> Reset)
        page.click("[data-books-sort='title']")
        assert "↑" in page.locator("[data-books-sort='title']").inner_text()
        page.click("[data-books-sort='title']")
        assert "↓" in page.locator("[data-books-sort='title']").inner_text()
        page.click("[data-books-sort='title']")

        # Edit Book (verify dirty-save disabled initially, enabled on edit, and custom coverUrl renders in thumbnail)
        page.locator("[data-edit-book]").first.click()
        assert page.locator("#saveEditBookBtn").is_disabled()
        custom_cover = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
        page.fill("#editBookCoverUrl", custom_cover)
        page.fill("#editBookTitle", "Clean Code (Updated)")
        page.fill("#editBookCopies", "6")
        assert not page.locator("#saveEditBookBtn").is_disabled()
        page.click("#editBookForm button[type='submit']")
        assert "Clean Code (Updated)" in page.locator("#booksTableBody").inner_text()
        assert page.locator("#kpiTotalBooks").inner_text() == "12,852"
        first_img_src = page.locator("#booksTableBody tr").first.locator("img").get_attribute("src")
        assert first_img_src == custom_cover

        # Delete Book
        page.locator("[data-delete-book]").first.click()
        page.click("#confirmDeleteBtn")
        assert page.locator("#booksTableBody tr").count() == 5
        assert page.locator("#kpiTotalBooks").inner_text() == "12,846"

        # 7. Members Panel CRUD (Add, Edit with dirty-save, Delete)
        page.click("button[data-nav='Members']")
        assert page.locator("#pageTitle").inner_text() == "Members"
        page.click("#panelAddMemberBtn")
        page.fill("#newMemberStudentId", "2025-0777")
        page.fill("#newMemberName", "Bautista, Mark Lester")
        page.select_option("#newMemberDept", "BSIT")
        page.click("#addMemberForm button[type='submit']")
        assert page.locator("#membersTableBody tr").count() == 6

        page.locator("[data-edit-member]").first.click()
        assert page.locator("#saveEditMemberBtn").is_disabled()
        page.fill("#editMemberName", "Bautista, Mark L.")
        assert not page.locator("#saveEditMemberBtn").is_disabled()
        page.click("#editMemberForm button[type='submit']")
        assert "Bautista, Mark L." in page.locator("#membersTableBody").inner_text()

        page.locator("[data-delete-member]").first.click()
        page.click("#confirmDeleteBtn")
        assert page.locator("#membersTableBody tr").count() == 5

        # 8. Circulation Panel
        page.click("button[data-nav='Circulation']")
        assert page.locator("#pageTitle").inner_text() == "Circulation"
        page.click("[data-circ-tab='Overdue']")
        page.click("[data-circ-tab='All']")
        page.locator("[data-circ-renew]").first.click()

        # 9. Reservations Panel (Add, Fulfill, Cancel)
        page.click("button[data-nav='Reservations']")
        assert page.locator("#pageTitle").inner_text() == "Reservations"
        page.click("#panelAddReservationBtn")
        page.fill("#newResTitle", "Principles of Marketing")
        page.fill("#newResRequester", "Navarro, Joy")
        page.click("#addReservationForm button[type='submit']")
        page.locator("[data-fulfill-res]").first.click()
        expect(page.locator("#reservationsListBody > div")).to_have_count(2)
        page.locator("[data-cancel-res]").first.click()
        expect(page.locator("#reservationsListBody > div")).to_have_count(1)

        # 10. Reports Panel (Chart period switch + CSV Export)
        page.click("button[data-nav='Reports']")
        assert page.locator("#pageTitle").inner_text() == "Reports"
        page.select_option("#circulationPeriod", "lastMonth")
        page.select_option("#circulationPeriod", "thisSemester")
        assert page.locator("#circLinePath").get_attribute("d") is not None
        with page.expect_download() as download_info:
            page.click("#exportWordBtn")
        download = download_info.value
        assert download.suggested_filename == "aclc-library-report.doc"

        # 11. Settings Panel (Dirty Save Policy + Reset Sample Data + Danger Zone)
        page.click("button[data-nav='Settings']")
        assert page.locator("#pageTitle").inner_text() == "Settings"
        assert page.locator("#saveSettingsBtn").is_disabled()
        page.fill("#settingLoanDays", "21")
        assert not page.locator("#saveSettingsBtn").is_disabled()
        page.click("#settingsPolicyForm button[type='submit']")
        page.click("#settingsPolicyForm details summary")
        page.click("#resetDemoDataBtn")
        expect(page.locator("#kpiTotalBooks")).to_have_text("12,846")

        # 12. Quick Issue from Books Panel (ensures #issueDue auto-populates)
        page.click("button[data-nav='Books']")
        page.locator("[data-issue-book]").first.click()
        assert page.locator("#issueDue").input_value() != ""
        page.fill("#issueBorrower", "Dela Cruz, Maria Angelica")
        page.click("#issueBookForm button[type='submit']")
        expect(page.locator("#kpiBorrowed")).to_have_text("757")

        # 13. Mobile Viewport Sidebar Toggle
        page.set_viewport_size({"width": 390, "height": 844})
        page.click("#mobileMenuBtn")
        assert not page.locator("#sidebar").evaluate("el => el.classList.contains('-translate-x-full')")
        page.click("#mobileBackdrop", position={"x": 340, "y": 400})
        assert page.locator("#sidebar").evaluate("el => el.classList.contains('-translate-x-full')")

        # 14. file:// Direct Open Check (starts in clean-slate empty state)
        file_url = "file:///" + os.path.join(ROOT_DIR, "aclc_college_ormoc_city_library_management_system.html").replace("\\", "/")
        page.set_viewport_size({"width": 1280, "height": 860})
        page.goto(file_url, wait_until="networkidle")
        expect(page.locator("#borrowedTableBody tr")).to_have_count(0)
        expect(page.locator("#emptyBorrowedState")).to_be_visible()

        browser.close()

    httpd.shutdown()
    if errors:
        print("CONSOLE/PAGE ERRORS:", errors)
        sys.exit(1)
    print("ALL E2E PLAYWRIGHT TESTS PASSED (0 errors)")

if __name__ == "__main__":
    run_tests()
