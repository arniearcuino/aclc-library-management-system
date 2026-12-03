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
const stateApi = globalThis.ACLCLibrary.state;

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

  // 2. Inactive member cannot borrow
  const inactiveMem = service.addMember({ name: 'Inactive Student', dept: 'BSIT' }).data;
  service.updateMember(inactiveMem.id, { name: 'Inactive Student', status: 'Inactive' });
  const blocked = service.issueBook({ title: 'Database Systems Concepts', borrower: 'Inactive Student' });
  assert.equal(blocked.ok, false);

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

