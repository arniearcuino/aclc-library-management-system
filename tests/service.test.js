const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// Load modules in browser-like global order
globalThis.ACLCLibrary = {};
require(path.resolve(__dirname, '../config/env.js'));
require(path.resolve(__dirname, '../db/seed.js'));
require(path.resolve(__dirname, '../db/client.js'));
require(path.resolve(__dirname, '../js/core/state.js'));
require(path.resolve(__dirname, '../js/core/ui.js'));
const service = require(path.resolve(__dirname, '../js/services/libraryService.js'));
const excel = require(path.resolve(__dirname, '../js/services/excelService.js'));
const documents = require(path.resolve(__dirname, '../js/services/documents.js'));
const stateApi = globalThis.ACLCLibrary.state;
const dbApi = globalThis.ACLCLibrary.db;

test.beforeEach(() => {
  stateApi.reset();
});

test('config has no hardcoded secrets or endpoints', () => {
  const cfg = globalThis.ACLCLibrary.config;
  assert.equal(cfg.apiBaseUrl, '');
  assert.equal(cfg.apiKey, '');
  assert.equal(cfg.dbUrl, '');
});

test('Books CRUD: add, update, delete, and edge cases', () => {
  const bad = service.addBook({ title: '   ', copies: 2 });
  assert.equal(bad.ok, false);

  const initialTotal = stateApi.get().kpis.totalBooks;
  const added = service.addBook({
    title: 'Clean Architecture',
    author: 'Robert C. Martin',
    isbn: '978-0-13-449416-6',
    category: 'Software Engineering',
    copies: 5,
  });
  assert.equal(added.ok, true);
  assert.equal(stateApi.get().kpis.totalBooks, initialTotal + 5);

  const updated = service.updateBook(added.data.id, {
    title: 'Clean Architecture (2nd Ed)',
    copies: 3,
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.data.copies, 3);
  assert.equal(stateApi.get().kpis.totalBooks, initialTotal + 3);

  const deleted = service.deleteBook(added.data.id);
  assert.equal(deleted.ok, true);
  assert.equal(stateApi.get().kpis.totalBooks, initialTotal);

  const missing = service.deleteBook('nonexistent-id');
  assert.equal(missing.ok, false);
});

test('Members CRUD: add, update, delete, and validation', () => {
  const bad = service.addMember({ name: '' });
  assert.equal(bad.ok, false);

  const initialMembers = stateApi.get().kpis.registeredMembers;
  const added = service.addMember({ studentId: '2025-0999', name: 'Santos, Elena', dept: 'BSIT' });
  assert.equal(added.ok, true);
  assert.equal(stateApi.get().kpis.registeredMembers, initialMembers + 1);

  const updated = service.updateMember(added.data.id, { name: 'Santos, Elena M.', dept: 'BSBA', status: 'Inactive' });
  assert.equal(updated.ok, true);
  assert.equal(updated.data.dept, 'BSBA');
  assert.equal(updated.data.status, 'Inactive');

  const removed = service.deleteMember(added.data.id);
  assert.equal(removed.ok, true);
  assert.equal(stateApi.get().kpis.registeredMembers, initialMembers);
});

test('Circulation CRUD: issue, prevent 0-copy issue, renew, toggle overdue, return', () => {
  const singleCopy = service.addBook({ title: 'Single Copy Book', copies: 1 });
  assert.equal(singleCopy.ok, true);

  const issued = service.issueBook({ title: 'Single Copy Book', borrower: 'Dela Cruz, Maria Angelica', due: 'Jun 15, 2025' });
  assert.equal(issued.ok, true);
  assert.equal(singleCopy.data.available, 0);

  // Edge case: issuing when 0 copies available
  const secondIssue = service.issueBook({ title: 'Single Copy Book', borrower: 'Reyes, Shane L.' });
  assert.equal(secondIssue.ok, false);

  // Toggle overdue & renew
  const overdueBefore = stateApi.get().kpis.overdueCount;
  service.toggleLoanStatus(0);
  assert.equal(stateApi.get().borrowedBooks[0].status, 'Overdue');
  assert.equal(stateApi.get().kpis.overdueCount, overdueBefore + 1);

  service.renewLoan(0, 7);
  assert.equal(stateApi.get().borrowedBooks[0].status, 'Borrowed');
  assert.equal(stateApi.get().kpis.overdueCount, overdueBefore);

  // Return book
  const returned = service.returnBook(0);
  assert.equal(returned.ok, true);
  assert.equal(singleCopy.data.available, 1);
});

test('Reservations CRUD: add, fulfill into loan, cancel', () => {
  const initialResCount = stateApi.get().kpis.reservedCount;
  const res1 = service.addReservation({ title: 'Database Systems Concepts', requester: 'Navarro, Joy', dept: 'BSIT' });
  assert.equal(res1.ok, true);
  assert.equal(stateApi.get().kpis.reservedCount, initialResCount + 1);

  const fulfilled = service.fulfillReservation(res1.data.id);
  assert.equal(fulfilled.ok, true);
  assert.equal(stateApi.get().kpis.reservedCount, initialResCount);
  assert.equal(stateApi.get().borrowedBooks[0].borrower, 'Navarro, Joy');

  const res2 = service.addReservation({ title: 'Principles of Marketing', requester: 'Lim, Carlo', dept: 'BSBA' });
  assert.equal(res2.ok, true);
  const cancelled = service.cancelReservation(res2.data.id);
  assert.equal(cancelled.ok, true);
  assert.equal(stateApi.get().kpis.reservedCount, initialResCount);
});

test('Settings & Notifications updates', () => {
  service.updateSettings({ loanPeriodDays: 21, overdueFineRate: 15, maxConcurrentLoans: 5, facultyLoanDays: 45 });
  const settings = stateApi.get().settings;
  assert.equal(settings.loanPeriodDays, 21);
  assert.equal(settings.overdueFineRate, 15);

  service.markAllNotificationsRead();
  assert.equal(stateApi.get().notifications.every((n) => n.read === true), true);
});

test('Regression: updateBook availableCount, inactive member guard, and fulfillReservation on 0 copies', () => {
  // 1. updateBook reducing copies below borrowed count must not drift availableCount
  const book = service.addBook({ title: 'Limited Copy Book', copies: 3 }).data;
  service.issueBook({ title: 'Limited Copy Book', borrower: 'Dela Cruz, Maria Angelica' });
  service.issueBook({ title: 'Limited Copy Book', borrower: 'Villanueva, John Paolo' });
  // Now copies=3, available=1 (2 borrowed)
  const availBeforeUpdate = stateApi.get().kpis.availableCount;
  service.updateBook(book.id, { title: 'Limited Copy Book', copies: 2 });
  // available should drop from 1 to 0 (delta -1, NOT -1 from copies=3->2? Wait: copies 3->1 drops available by 1)
  assert.equal(book.available, 0);
  assert.equal(stateApi.get().kpis.availableCount, availBeforeUpdate - 1);

  // 2. Inactive member (no book usage in >7 days) reactivates to Active when borrowing again
  const inactiveMem = service.addMember({ name: 'Inactive Student', dept: 'BSIT' }).data;
  inactiveMem.lastBookActivityAt = new Date(Date.now() - 10 * 86400000).toISOString();
  service.syncMemberActivityStatuses();
  assert.equal(inactiveMem.status, 'Inactive');
  const reactivatedBorrow = service.issueBook({ title: 'Database Systems Concepts', borrower: 'Inactive Student' });
  assert.equal(reactivatedBorrow.ok, true);
  assert.equal(inactiveMem.status, 'Active');

  // 3. Fulfilling reservation when 0 copies available must preserve the reservation
  const res = service.addReservation({ title: 'Limited Copy Book', requester: 'Reyes, Shane L.' }).data;
  const resCountBefore = stateApi.get().kpis.reservedCount;
  const failedFulfill = service.fulfillReservation(res.id);
  assert.equal(failedFulfill.ok, false);
  assert.equal(stateApi.get().kpis.reservedCount, resCountBefore);
  assert.equal(stateApi.get().reservations.some((r) => r.id === res.id), true);
});

test('Semester Clearance Check: Cleared vs Blocked and fine calculation', () => {
  const empty = service.checkClearance('   ');
  assert.equal(empty.ok, false);

  // Maria Angelica Dela Cruz (2022-0104) has a Borrowed (not Overdue) loan -> Cleared
  const cleared = service.checkClearance('2022-0104');
  assert.equal(cleared.ok, true);
  assert.equal(cleared.data.status, 'Cleared');
  assert.equal(cleared.data.displayName, 'Dela Cruz, Maria Angelica');
  assert.equal(cleared.data.overdueCount, 0);
  assert.equal(cleared.data.totalFine, 0);

  // Shane L. Reyes has an Overdue loan (due Jun 01, 2025) -> Blocked
  const blocked = service.checkClearance('Reyes, Shane L.', '2025-06-06T00:00:00Z');
  assert.equal(blocked.ok, true);
  assert.equal(blocked.data.status, 'Blocked');
  assert.equal(blocked.data.overdueCount, 1);
  assert.equal(blocked.data.fineRate, 10);
  assert.equal(blocked.data.totalFine, 50);
});

test('ISBN Auto-Fill: local catalog, offline cache, and invalid ISBN', async () => {
  const localHit = await service.lookupIsbn('978-0-07-802215-9');
  assert.equal(localHit.ok, true);
  assert.equal(localHit.data.title, 'Database Systems Concepts');
  assert.equal(localHit.data.source, 'local-catalog');

  const offlineHit = await service.lookupIsbn('978-0-13-235088-4');
  assert.equal(offlineHit.ok, true);
  assert.match(offlineHit.data.title, /Clean Code/);
  assert.equal(offlineHit.data.author, 'Robert C. Martin');

  const invalid = await service.lookupIsbn('123');
  assert.equal(invalid.ok, false);
});

test('Overdue Notice Export: generates text and CSV for overdue loans', () => {
  const notices = service.generateOverdueNotices('2025-06-06T00:00:00Z');
  assert.equal(notices.ok, true);
  assert.equal(notices.count, 2);
  assert.match(notices.text, /Reyes, Shane L\./);
  assert.match(notices.text, /Torres, Patricia Mae/);
  assert.match(notices.csv, /^Student ID,Borrower,Book Title,Borrowed,Due Date,Days Overdue,Fine \(PHP\)/);
});

test('Smart ID Parser JS fallback: Philippine multi-word surnames & departments', () => {
  const idParser = require(path.resolve(__dirname, '../js/services/idParser.js'));
  const parsed = idParser.parseIdLocal('2025-0142\nMARIA ANGELICA D. DELA CRUZ\nBSIT');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.student_id, '2025-0142');
  assert.equal(parsed.full_name, 'Dela Cruz, Maria Angelica D.');
  assert.equal(parsed.department, 'BSIT');

  const suffixParsed = idParser.parseIdLocal('JOSE P. SAN JUAN JR.\nBSBA');
  assert.equal(suffixParsed.ok, true);
  assert.equal(suffixParsed.full_name, 'San Juan, Jose P. Jr.');
  assert.equal(suffixParsed.department, 'BSBA');
});

test('Clean slate wipe and default config flag', () => {
  const cfg = globalThis.ACLCLibrary.config;
  assert.equal(cfg.startCleanSlate, true);
  const wiped = stateApi.wipeClean();
  assert.equal(wiped.kpis.totalBooks, 0);
  assert.equal(wiped.catalogTitles.length, 0);
  assert.equal(wiped.memberList.length, 0);
  assert.equal(wiped.borrowedBooks.length, 0);
  assert.equal(wiped.academicCalendar.length, 5);
});

test('Excel round-trip: sparse ss:Index cells, Calendar sheet deduplication, sequence counters, and Revert Import', () => {
  const xml = excel.exportWorkbookXml();
  assert.match(xml, /<Worksheet ss:Name="Books">/);
  assert.match(xml, /<Worksheet ss:Name="Calendar">/);
  assert.match(xml, /Start of Enrollment/);

  // Re-importing exported workbook yields 0 new and skips all as duplicates
  const dupPreview = excel.previewImport(xml);
  assert.equal(dupPreview.ok, true);
  assert.equal(dupPreview.totalNew, 0);
  assert.ok(dupPreview.totalDuplicates >= 15);
  assert.equal(dupPreview.summary.calendar.newCount, 0);
  assert.equal(dupPreview.summary.calendar.duplicateCount, 5);

  // Sparse ss:Index XML import with new Book, Member (high ID 2025-0950), Loan, and Calendar event
  const sparseXml = `<?xml version="1.0"?>
  <Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
    <Worksheet ss:Name="Books"><Table>
      <Row><Cell><Data ss:Type="String">Title</Data></Cell><Cell><Data ss:Type="String">Author</Data></Cell><Cell><Data ss:Type="String">ISBN</Data></Cell><Cell><Data ss:Type="String">Category</Data></Cell><Cell><Data ss:Type="String">Copies</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Refactoring</Data></Cell><Cell ss:Index="3"><Data ss:Type="String">978-0-13-475759-9</Data></Cell><Cell ss:Index="5"><Data ss:Type="Number">4</Data></Cell></Row>
    </Table></Worksheet>
    <Worksheet ss:Name="Members"><Table>
      <Row><Cell><Data ss:Type="String">Student ID</Data></Cell><Cell><Data ss:Type="String">Name</Data></Cell><Cell><Data ss:Type="String">Department</Data></Cell><Cell><Data ss:Type="String">Status</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">2025-0950</Data></Cell><Cell><Data ss:Type="String">Garcia, Ana</Data></Cell><Cell><Data ss:Type="String">BSIT</Data></Cell><Cell><Data ss:Type="String">inactive</Data></Cell></Row>
    </Table></Worksheet>
    <Worksheet ss:Name="Calendar"><Table>
      <Row><Cell><Data ss:Type="String">Title</Data></Cell><Cell><Data ss:Type="String">Detail</Data></Cell><Cell><Data ss:Type="String">Date Range</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Start of Enrollment</Data></Cell><Cell><Data ss:Type="String">1st Semester</Data></Cell><Cell><Data ss:Type="String">May 26 – Jun 20</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Foundation Day</Data></Cell><Cell><Data ss:Type="String">Library closed</Data></Cell><Cell><Data ss:Type="String">Sep 12, 2025</Data></Cell></Row>
    </Table></Worksheet>
  </Workbook>`;

  const prev = excel.previewImport(sparseXml);
  assert.equal(prev.ok, true);
  assert.equal(prev.summary.books.newCount, 1);
  assert.equal(prev.summary.books.newItems[0].copies, 4);
  assert.equal(prev.summary.members.newCount, 1);
  assert.equal(prev.summary.members.newItems[0].status, 'Inactive');
  assert.equal(prev.summary.calendar.newCount, 1);
  assert.equal(prev.summary.calendar.duplicateCount, 1);

  const booksBefore = stateApi.get().catalogTitles.length;
  const committed = excel.commitImport(sparseXml);
  assert.equal(committed.ok, true);
  assert.equal(committed.imported, 3);
  assert.equal(stateApi.get().catalogTitles.length, booksBefore + 1);
  assert.ok(stateApi.get().nextMemberSeq >= 951);

  // Monotonic sequence counter generates >= 0951
  const nextMem = service.addMember({ name: 'Auto Seq Member', dept: 'BSIT' });
  assert.equal(nextMem.ok, true);
  assert.match(nextMem.data.studentId, /0951$/);
  assert.ok(nextMem.data.updated_at);

  // Revert Import restores pre-import snapshot
  assert.equal(excel.canRevertImport(), true);
  const reverted = excel.revertLastImport();
  assert.equal(reverted.ok, true);
  assert.equal(stateApi.get().catalogTitles.length, booksBefore);
});

test('Documents & Barcode SVG generation + coverUrl persistence', () => {
  const customCover = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const added = service.addBook({
    title: 'Cover Photo Book',
    isbn: '978-0-13-235088-4',
    copies: 2,
    coverUrl: customCover,
  });
  assert.equal(added.ok, true);
  assert.equal(added.data.coverUrl, customCover);
  const resolved = service.resolveBookCover(stateApi.get(), 'Cover Photo Book', 1, '');
  assert.equal(resolved.coverUrl, customCover);

  const svg = documents.generateCode128Svg('978-0-13-235088-4');
  assert.match(svg, /^<svg[^>]+role="img"/);
  assert.match(svg, /<rect /);

  const labelHtml = documents.generateBarcodeLabelHtml(added.data);
  assert.match(labelHtml, /Cover Photo Book/);
  assert.match(labelHtml, /978-0-13-235088-4/);

  const clearance = service.checkClearance('Reyes, Shane L.', '2025-06-06T00:00:00Z');
  const slipHtml = documents.generateClearanceSlipHtml(clearance.data);
  assert.match(slipHtml, /Library Clearance Slip/);
  assert.match(slipHtml, /Midterm/);

  const loan = stateApi.get().borrowedBooks[0];
  const receiptHtml = documents.generateBorrowingReceiptHtml(loan);
  assert.match(receiptHtml, /Borrowing Receipt/);

  const statementHtml = documents.generateOverdueStatementHtml(service.generateOverdueNotices('2025-06-06T00:00:00Z'));
  assert.match(statementHtml, /Overdue Fine Statement/);
});

test('db auth token helpers and AbortController timeout', async () => {
  dbApi.setAuthToken('jwt-test-token');
  assert.equal(dbApi.getAuthToken(), 'jwt-test-token');
  dbApi.clearAuthToken();
  assert.equal(dbApi.getAuthToken(), '');

  const origFetch = globalThis.fetch;
  globalThis.fetch = (_url, opts) =>
    new Promise((_resolve, reject) => {
      opts.signal.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  try {
    await assert.rejects(
      () => dbApi.remoteRequest('/api/test', { timeoutMs: 25 }),
      /timed out/i
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('overdue fine payment, change calculation, payment slip, and exam-period notification', () => {
  stateApi.reset();
  const s = stateApi.get();
  service.addBook({ title: 'Clean Code', copies: 2 });
  service.addMember({ name: 'Dela Cruz, Juan', dept: 'BSIT' });
  // Create a loan and mark it overdue with a known past due date
  const issued = service.issueBook({ title: 'Clean Code', borrower: 'Dela Cruz, Juan', due: 'May 01, 2025' });
  assert.equal(issued.ok, true);
  service.toggleLoanStatus(0);

  const fineInfo = service.computeLoanFine(s.borrowedBooks[0], '2025-05-04T00:00:00Z');
  assert.equal(fineInfo.isOverdue, true);
  assert.equal(fineInfo.daysOverdue, 3);
  assert.equal(fineInfo.fineAmount, 30);

  const shortPay = service.returnBook(0, { tendered: 20, referenceDate: '2025-05-04T00:00:00Z' });
  assert.equal(shortPay.ok, false);
  assert.match(shortPay.error, /Insufficient cash/);

  const paid = service.returnBook(0, { tendered: 100, referenceDate: '2025-05-04T00:00:00Z' });
  assert.equal(paid.ok, true);
  assert.equal(paid.data.fineAmount, 30);
  assert.equal(paid.data.tendered, 100);
  assert.equal(paid.data.change, 70);
  assert.equal(stateApi.get().returnedHistory.length >= 1, true);
  assert.equal(stateApi.get().kpis.totalFineCollected, 30);

  const slipHtml = documents.generatePaymentReceiptHtml(paid.data);
  assert.match(slipHtml, /Fine Payment &amp; Return Receipt/);
  assert.match(slipHtml, /70\.00/);

  const prevNotifCount = stateApi.get().notifications.length;
  service.updateSettings({
    loanPeriodDays: 14,
    overdueFineRate: 15,
    maxConcurrentLoans: 3,
    facultyLoanDays: 30,
    activeExamPeriod: 'Final',
    syncIntervalSeconds: 300,
  });
  assert.equal(stateApi.get().settings.syncIntervalSeconds, 300);
  assert.equal(stateApi.get().notifications.length, prevNotifCount + 1);
  assert.equal(stateApi.get().notifications[0].read, false);
  assert.match(stateApi.get().notifications[0].title, /Final Clearance Active/);

  assert.equal(dbApi.getPendingSyncCount() >= 1, true);

  // Strict Issue Book guard: reject unregistered book or unregistered borrower
  const badBook = service.issueBook({ title: 'Nonexistent Book XYZ', borrower: 'Dela Cruz, Juan' });
  assert.equal(badBook.ok, false);
  const badBorrower = service.issueBook({ title: 'Clean Code', borrower: 'Unregistered Person XYZ' });
  assert.equal(badBorrower.ok, false);

  // Undo snapshot + auto-overdue by due date
  const issued2 = service.issueBook({ title: 'Clean Code', borrower: 'Dela Cruz, Juan', due: 'Jun 01, 2026' });
  assert.equal(issued2.ok, true);
  assert.equal(service.syncOverdueStatuses('2026-06-05T00:00:00Z'), 1);
  assert.equal(stateApi.get().borrowedBooks[0].status, 'Overdue');
  const snap = service.captureLoanSnapshot();
  const beforeLen = stateApi.get().borrowedBooks.length;
  const retRes = service.returnBook(0, { tendered: 100, referenceDate: '2026-06-05T00:00:00Z' });
  assert.equal(retRes.ok, true);
  assert.equal(stateApi.get().borrowedBooks.length, beforeLen - 1);
  service.restoreLoanSnapshot(snap);
  assert.equal(stateApi.get().borrowedBooks.length, beforeLen);
});



