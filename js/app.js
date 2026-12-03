/**
 * Application Bootstrapper — Wires Navigation, Search, Popovers, Modals, and Panels
 */
(function (root) {
  'use strict';

  function renderNotificationsPopover() {
    const { state, ui } = root.ACLCLibrary;
    const s = state.get();
    const listEl = document.getElementById('notifList');
    const dotEl = document.getElementById('notifDot');
    if (!listEl || !dotEl) return;

    const unreadCount = s.notifications.filter((n) => !n.read).length;
    dotEl.classList.toggle('hidden', unreadCount === 0);

    listEl.innerHTML = s.notifications
      .map(
        (n) => `
      <div class="px-4 py-3 hover:bg-[#F9FBFA] ${n.read ? 'opacity-60' : ''}">
        <p class="font-medium text-[#111827]">${ui.escapeHtml(n.title)}</p>
        <p class="text-[12px] text-[#6B7280] mt-0.5">${ui.escapeHtml(n.detail)}</p>
      </div>
    `
      )
      .join('');
  }

  function refreshDatalists() {
    const { state, ui } = root.ACLCLibrary;
    const s = state.get();
    const bookList = document.getElementById('catalogTitleSuggestions');
    const memberList = document.getElementById('memberNameSuggestions');
    if (bookList) {
      bookList.innerHTML = s.catalogTitles
        .map((b) => `<option value="${ui.escapeHtml(b.title)}"></option>`)
        .join('');
    }
    if (memberList) {
      memberList.innerHTML = s.memberList
        .map((m) => `<option value="${ui.escapeHtml(m.name)}"></option>`)
        .join('');
    }
  }

  function renderActivePanel() {
    const { state, panels } = root.ACLCLibrary;
    const { activeView } = state.getUi();
    const secContainer = document.getElementById('secondaryContent');

    if (activeView === 'Dashboard') {
      panels.dashboard.render();
      return;
    }

    const map = {
      Books: panels.books,
      Members: panels.members,
      Circulation: panels.circulation,
      Reservations: panels.reservations,
      Reports: panels.reports,
      Settings: panels.settings,
    };

    if (map[activeView] && secContainer) {
      map[activeView].render(secContainer);
    }
  }

  function switchNav(navName) {
    const { state, animate } = root.ACLCLibrary;
    state.setUi({ activeView: navName });

    document.querySelectorAll('.nav-item').forEach((b) => {
      const isTarget = b.getAttribute('data-nav') === navName;
      b.classList.toggle('bg-[#3B612E]', isTarget);
      b.classList.toggle('text-white', isTarget);
      b.classList.toggle('text-[#D1E3D6]', !isTarget);
      b.classList.toggle('hover:bg-white/[0.08]', !isTarget);
      b.classList.toggle('hover:text-white', !isTarget);
    });

    document.getElementById('pageTitle').textContent = navName;

    const dashView = document.getElementById('view-Dashboard');
    const secView = document.getElementById('view-Secondary');
    const topHeader = document.getElementById('topHeader');
    const topUtilityRow = document.getElementById('topUtilityRow');
    const searchWrap = document.getElementById('searchWrap');
    const mainWorkspace = document.getElementById('mainWorkspace');
    const headerActions = document.getElementById('headerActions');

    if (headerActions) {
      headerActions.classList.toggle('hidden', navName !== 'Dashboard');
    }

    if (navName === 'Dashboard') {
      topHeader.className =
        'relative z-20 w-full min-h-[188px] sm:min-h-[212px] bg-[#DCEBD4] bg-no-repeat bg-cover bg-left-bottom shrink-0';
      topHeader.style.backgroundImage = "url('./topbar-banner.webp')";
      topUtilityRow.className = 'relative z-20 px-5 sm:px-8 pt-3.5 flex items-center justify-between gap-4';
      searchWrap.className = 'flex-1 flex justify-end lg:justify-center lg:pl-[220px]';
      mainWorkspace.className =
        'relative z-10 -mt-3 flex-1 px-5 sm:px-8 pt-6 pb-8 max-w-[1380px] w-full mx-auto';
      dashView.classList.remove('hidden');
      secView.classList.add('hidden');
      renderActivePanel();
      animate.animateViewEnter(dashView);
    } else {
      topHeader.className =
        'relative z-20 h-[64px] px-5 sm:px-8 border-b border-[#E5ECE7] bg-white flex items-center justify-between gap-4 shrink-0';
      topHeader.style.backgroundImage = '';
      topUtilityRow.className = 'w-full flex items-center justify-between gap-4';
      searchWrap.className = 'flex-1 flex justify-start';
      mainWorkspace.className = 'relative z-10 flex-1 px-5 sm:px-8 py-6 max-w-[1380px] w-full mx-auto';
      dashView.classList.add('hidden');
      secView.classList.remove('hidden');
      renderActivePanel();
      animate.animateViewEnter(secView);
    }
  }

  function init() {
    const { state, ui, service, panels, animate } = root.ACLCLibrary;
    state.init();
    ui.syncKpis();
    panels.dashboard.render();
    renderNotificationsPopover();
    refreshDatalists();

    const searchInput = document.getElementById('globalSearch');
    const clearSearchBtn = document.getElementById('clearSearchBtn');

    searchInput.addEventListener('input', (e) => {
      const val = e.target.value;
      clearSearchBtn.classList.toggle('hidden', val.length === 0);
      state.setUi({ searchQuery: val });
      if (state.getUi().activeView !== 'Dashboard') switchNav('Dashboard');
      else panels.dashboard.render();
    });

    clearSearchBtn.addEventListener('click', () => {
      searchInput.value = '';
      clearSearchBtn.classList.add('hidden');
      state.setUi({ searchQuery: '' });
      panels.dashboard.render();
      searchInput.focus();
    });

    const resetDashboardFilters = () => {
      searchInput.value = '';
      clearSearchBtn.classList.add('hidden');
      state.setUi({ showOverdueOnly: false, searchQuery: '' });
      panels.dashboard.render();
    };

    document.getElementById('tabAllLoans').addEventListener('click', () => {
      state.setUi({ showOverdueOnly: false });
      panels.dashboard.render();
    });

    document.getElementById('tabOverdueLoans').addEventListener('click', () => {
      state.setUi({ showOverdueOnly: true });
      panels.dashboard.render();
    });

    document.getElementById('kpiOverdueBtn').addEventListener('click', () => {
      state.setUi({ showOverdueOnly: true });
      panels.dashboard.render();
    });

    document.querySelectorAll('[data-kpi-nav]').forEach((btn) => {
      btn.addEventListener('click', () => switchNav(btn.getAttribute('data-kpi-nav')));
    });

    document.getElementById('viewAllBorrowedBtn').addEventListener('click', resetDashboardFilters);
    document.getElementById('emptyClearFilterBtn').addEventListener('click', resetDashboardFilters);

    // Drawer Return Action
    document.getElementById('drawerReturnBtn').addEventListener('click', () => {
      const idx = state.getUi().selectedLoanIdx;
      if (idx === null || idx === undefined) return;
      const res = service.returnBook(idx);
      if (res.ok) {
        ui.syncKpis();
        renderActivePanel();
        panels.dashboard.render();
        ui.showToast(`Returned "${res.data.title}"`);
      }
      state.setUi({ selectedLoanIdx: null });
      ui.closeModal('loanDetailDrawer');
    });

    // Sidebar Navigation & Mobile Drawer
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('mobileBackdrop');
    const closeMobileSidebar = () => {
      sidebar.classList.add('-translate-x-full');
      backdrop.classList.add('hidden');
    };

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchNav(btn.getAttribute('data-nav'));
        closeMobileSidebar();
      });
    });

    document.getElementById('mobileMenuBtn').addEventListener('click', () => {
      sidebar.classList.remove('-translate-x-full');
      backdrop.classList.remove('hidden');
    });
    backdrop.addEventListener('click', closeMobileSidebar);

    // Popovers (Notifications & Profile)
    const notifBtn = document.getElementById('notifBtn');
    const notifDropdown = document.getElementById('notifDropdown');
    const profileBtn = document.getElementById('profileBtn');
    const profileDropdown = document.getElementById('profileDropdown');

    notifBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      profileDropdown.classList.add('hidden');
      const willOpen = notifDropdown.classList.contains('hidden');
      notifDropdown.classList.toggle('hidden');
      if (willOpen) animate.animatePopover(notifDropdown);
    });

    profileBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      notifDropdown.classList.add('hidden');
      const willOpen = profileDropdown.classList.contains('hidden');
      profileDropdown.classList.toggle('hidden');
      if (willOpen) animate.animatePopover(profileDropdown);
    });

    document.getElementById('markReadBtn').addEventListener('click', () => {
      service.markAllNotificationsRead();
      renderNotificationsPopover();
      notifDropdown.classList.add('hidden');
      ui.showToast('Notifications marked as read');
    });

    document.querySelectorAll('[data-jump-nav]').forEach((el) => {
      el.addEventListener('click', () => {
        profileDropdown.classList.add('hidden');
        switchNav(el.getAttribute('data-jump-nav'));
      });
    });

    document.getElementById('openCalendarFromProfile').addEventListener('click', () => {
      profileDropdown.classList.add('hidden');
      ui.openModal('calendarDrawer');
    });

    document.addEventListener('click', () => {
      notifDropdown.classList.add('hidden');
      profileDropdown.classList.add('hidden');
    });

    // Global Modals & Drawers Triggers
    document.getElementById('openIssueBookBtn').addEventListener('click', () => {
      const s = state.get();
      const dueInput = document.getElementById('issueDue');
      if (dueInput && !dueInput.value) {
        dueInput.value = ui.addDaysFormatted(s.settings.loanPeriodDays);
      }
      refreshDatalists();
      ui.openModal('issueBookModal');
    });

    document.getElementById('openCalendarBtn').addEventListener('click', () => ui.openModal('calendarDrawer'));

    document.getElementById('openReturnBookBtn').addEventListener('click', () => {
      const s = state.get();
      const select = document.getElementById('returnSelect');
      if (s.borrowedBooks.length === 0) {
        ui.showToast('No active borrowed books to return');
        return;
      }
      select.innerHTML = s.borrowedBooks
        .map((b, idx) => `<option value="${idx}">${ui.escapeHtml(b.title)} — ${ui.escapeHtml(b.borrower)}</option>`)
        .join('');
      ui.openModal('returnBookModal');
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => ui.closeModal(btn.getAttribute('data-close-modal')));
    });

    document.querySelectorAll('.modal-backdrop').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) ui.closeModal(overlay.id);
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        ui.closeAllModals();
        notifDropdown.classList.add('hidden');
        profileDropdown.classList.add('hidden');
      }
    });

    // ==================== FORM SUBMISSIONS (ALL CRUD) ====================
    // 1. Issue Book
    document.getElementById('issueBookForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const res = service.issueBook({
        title: document.getElementById('issueTitle').value,
        borrower: document.getElementById('issueBorrower').value,
        due: document.getElementById('issueDue').value,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      ui.syncKpis();
      renderActivePanel();
      panels.dashboard.render();
      refreshDatalists();
      e.target.reset();
      document.getElementById('issueDue').value = ui.addDaysFormatted(state.get().settings.loanPeriodDays);
      ui.closeModal('issueBookModal');
      ui.showToast(`Issued "${res.data.title}" to ${res.data.borrower}`);
    });

    // 2. Return Book
    document.getElementById('returnBookForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const idx = Number(document.getElementById('returnSelect').value);
      const res = service.returnBook(idx);
      if (res.ok) {
        ui.syncKpis();
        renderActivePanel();
        panels.dashboard.render();
        ui.showToast(`Returned "${res.data.title}"`);
      }
      ui.closeModal('returnBookModal');
    });

    // 3. Add Book
    document.getElementById('addBookForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const res = service.addBook({
        title: document.getElementById('newBookTitle').value,
        author: document.getElementById('newBookAuthor').value,
        isbn: document.getElementById('newBookIsbn').value,
        category: document.getElementById('newBookCategory').value,
        copies: document.getElementById('newBookCopies').value,
        coverIndex: pendingCoverIndex,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      pendingCoverIndex = null;
      const coverRow = document.getElementById('newBookCoverRow');
      if (coverRow) coverRow.classList.add('hidden');
      ui.syncKpis();
      renderActivePanel();
      refreshDatalists();
      e.target.reset();
      ui.closeModal('addBookModal');
      ui.showToast(`Added ${res.data.copies} ${res.data.copies === 1 ? 'copy' : 'copies'} of "${res.data.title}"`);
    });

    // 4. Edit Book
    document.getElementById('editBookForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = state.getUi().editingBookId;
      const res = service.updateBook(id, {
        title: document.getElementById('editBookTitle').value,
        author: document.getElementById('editBookAuthor').value,
        isbn: document.getElementById('editBookIsbn').value,
        category: document.getElementById('editBookCategory').value,
        copies: document.getElementById('editBookCopies').value,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      ui.syncKpis();
      renderActivePanel();
      refreshDatalists();
      ui.closeModal('editBookModal');
      ui.showToast(`Updated "${res.data.title}"`);
    });

    // 5. Add Member
    document.getElementById('addMemberForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const res = service.addMember({
        studentId: document.getElementById('newMemberStudentId').value,
        name: document.getElementById('newMemberName').value,
        dept: document.getElementById('newMemberDept').value,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      ui.syncKpis();
      renderActivePanel();
      refreshDatalists();
      e.target.reset();
      ui.closeModal('addMemberModal');
      ui.showToast(`Registered ${res.data.name}`);
    });

    // 6. Edit Member
    document.getElementById('editMemberForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = state.getUi().editingMemberId;
      const res = service.updateMember(id, {
        studentId: document.getElementById('editMemberStudentId').value,
        name: document.getElementById('editMemberName').value,
        dept: document.getElementById('editMemberDept').value,
        status: document.getElementById('editMemberStatus').value,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      renderActivePanel();
      refreshDatalists();
      ui.closeModal('editMemberModal');
      ui.showToast(`Updated ${res.data.name}`);
    });

    // 7. Add Reservation
    document.getElementById('addReservationForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const res = service.addReservation({
        title: document.getElementById('newResTitle').value,
        requester: document.getElementById('newResRequester').value,
        dept: document.getElementById('newResDept').value,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      ui.syncKpis();
      renderActivePanel();
      e.target.reset();
      ui.closeModal('addReservationModal');
      ui.showToast(`Reserved "${res.data.title}"`);
    });

    // 8. Confirm Delete (Book or Member)
    document.getElementById('confirmDeleteBtn').addEventListener('click', () => {
      const target = state.getUi().deletingTarget;
      if (!target) return;

      let res = { ok: false };
      if (target.type === 'book') {
        res = service.deleteBook(target.id);
      } else if (target.type === 'member') {
        res = service.deleteMember(target.id);
      }

      if (res.ok) {
        ui.syncKpis();
        renderActivePanel();
        refreshDatalists();
        ui.showToast(`Removed "${target.label}"`);
      }
      state.setUi({ deletingTarget: null });
      ui.closeModal('confirmDeleteModal');
    });

    // ==================== 5 PRODUCTIVITY FEATURES ====================
    // A. ISBN Auto-Fill (Add Book)
    let pendingCoverIndex = null;
    async function handleIsbnAutofill(rawIsbn) {
      const isbnVal = (rawIsbn ?? document.getElementById('newBookIsbn').value).trim();
      if (!isbnVal) {
        ui.showToast('Enter an ISBN first');
        return;
      }
      const btn = document.getElementById('lookupIsbnBtn');
      const prevText = btn ? btn.textContent : 'Auto-Fill';
      if (btn) btn.textContent = 'Looking up...';
      const res = await service.lookupIsbn(isbnVal);
      if (btn) btn.textContent = prevText;

      const coverRow = document.getElementById('newBookCoverRow');
      const coverImg = document.getElementById('newBookCoverPreview');
      const sourceEl = document.getElementById('newBookLookupSource');

      if (!res.ok) {
        if (coverRow) coverRow.classList.add('hidden');
        ui.showToast(res.error);
        return;
      }

      const d = res.data;
      if (d.title) document.getElementById('newBookTitle').value = d.title;
      if (d.author) document.getElementById('newBookAuthor').value = d.author;
      if (d.category) document.getElementById('newBookCategory').value = d.category;
      pendingCoverIndex = d.coverIndex || null;

      if (coverRow && coverImg && sourceEl) {
        const fallbackCover = `./covers/cover-${(((Number(d.coverIndex) || 1) - 1) % 10) + 1}.webp`;
        coverImg.src = d.coverUrl || fallbackCover;
        sourceEl.textContent = `Auto-filled (${d.source})`;
        coverRow.classList.remove('hidden');
      }
      ui.showToast(`Loaded "${d.title}"`);
    }

    const lookupIsbnBtn = document.getElementById('lookupIsbnBtn');
    if (lookupIsbnBtn) {
      lookupIsbnBtn.addEventListener('click', () => handleIsbnAutofill());
    }
    const newBookIsbnInput = document.getElementById('newBookIsbn');
    if (newBookIsbnInput) {
      newBookIsbnInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleIsbnAutofill();
        }
      });
    }

    // B. Smart ID Scanner (Register Member & Issue Book)
    const parseMemberIdBtn = document.getElementById('parseMemberIdBtn');
    if (parseMemberIdBtn && root.ACLCLibrary.idParser) {
      parseMemberIdBtn.addEventListener('click', async () => {
        const raw = document.getElementById('memberIdRawText').value;
        const res = await root.ACLCLibrary.idParser.parseId({ text: raw });
        if (!res.ok) {
          ui.showToast(res.error || 'Could not parse ID text');
          return;
        }
        if (res.student_id) document.getElementById('newMemberStudentId').value = res.student_id;
        if (res.full_name) document.getElementById('newMemberName').value = res.full_name;
        if (res.department) document.getElementById('newMemberDept').value = res.department;
        ui.showToast(`Parsed ID${res.full_name ? `: ${res.full_name}` : ''}`);
      });
    }

    const memberIdImageInput = document.getElementById('memberIdImageInput');
    if (memberIdImageInput && root.ACLCLibrary.idParser) {
      memberIdImageInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          const res = await root.ACLCLibrary.idParser.parseId({ imageBase64: String(reader.result || '') });
          if (!res.ok) {
            ui.showToast(res.error || 'OCR unavailable');
            return;
          }
          if (res.student_id) document.getElementById('newMemberStudentId').value = res.student_id;
          if (res.full_name) document.getElementById('newMemberName').value = res.full_name;
          if (res.department) document.getElementById('newMemberDept').value = res.department;
          ui.showToast(`Scanned ID: ${res.full_name || res.student_id}`);
        };
        reader.readAsDataURL(file);
        e.target.value = '';
      });
    }

    const toggleIssueIdBtn = document.getElementById('toggleIssueIdScannerBtn');
    const issueIdBox = document.getElementById('issueIdScannerBox');
    if (toggleIssueIdBtn && issueIdBox) {
      toggleIssueIdBtn.addEventListener('click', () => {
        issueIdBox.classList.toggle('hidden');
        if (!issueIdBox.classList.contains('hidden')) {
          document.getElementById('issueIdRawText').focus();
        }
      });
    }

    const parseIssueIdBtn = document.getElementById('parseIssueIdBtn');
    if (parseIssueIdBtn && root.ACLCLibrary.idParser) {
      parseIssueIdBtn.addEventListener('click', async () => {
        const raw = document.getElementById('issueIdRawText').value;
        const res = await root.ACLCLibrary.idParser.parseId({ text: raw });
        if (!res.ok) {
          ui.showToast(res.error || 'Could not parse ID text');
          return;
        }
        const s = state.get();
        let matchedMember = null;
        if (res.student_id) {
          matchedMember = s.memberList.find(
            (m) => String(m.studentId || '').toLowerCase() === res.student_id.toLowerCase()
          );
        }
        const borrowerName = matchedMember ? matchedMember.name : res.full_name || res.student_id;
        if (borrowerName) {
          document.getElementById('issueBorrower').value = borrowerName;
          issueIdBox.classList.add('hidden');
          ui.showToast(`Borrower set to ${borrowerName}`);
        }
      });
    }

    // C. 1-Click Semester Clearance Check
    function renderClearanceResult(query) {
      const resultEl = document.getElementById('clearanceResultBody');
      if (!resultEl) return;
      if (!String(query || '').trim()) {
        resultEl.innerHTML = `<p class="text-[12.5px] text-[#6B7280]">Enter a Student ID or Member name to verify semester clearance.</p>`;
        return;
      }
      const res = service.checkClearance(query);
      if (!res.ok) {
        resultEl.innerHTML = `<p class="text-[12.5px] text-[#B91C1C]">${ui.escapeHtml(res.error)}</p>`;
        return;
      }
      const d = res.data;
      const badgeClass = d.cleared ? 'bg-[#E6F4EA] text-[#166534]' : 'bg-[#FDE8E8] text-[#B91C1C]';
      const loansHtml = d.overdueLoans.length
        ? `<div class="mt-3 pt-3 border-t border-[#EEF2EF] space-y-2">
             ${d.overdueLoans
               .map(
                 (l) => `
               <div class="flex items-center justify-between gap-3 text-[12.5px]">
                 <span class="text-[#111827] truncate">${ui.escapeHtml(l.title)}</span>
                 <span class="text-[#B91C1C] font-medium tabular-nums shrink-0">${l.daysOverdue}d · ₱${l.fine.toLocaleString()}</span>
               </div>`
               )
               .join('')}
           </div>`
        : '';

      resultEl.innerHTML = `
        <div class="border border-[#E5ECE7] rounded-[10px] p-4 bg-[#FAFBF9]">
          <div class="flex items-center justify-between gap-3">
            <div>
              <div class="font-semibold text-[#111827]">${ui.escapeHtml(d.displayName)}</div>
              <div class="text-[12px] text-[#6B7280] tabular-nums">${ui.escapeHtml([d.studentId, d.dept].filter(Boolean).join(' · ') || 'Library Record')}</div>
            </div>
            <span id="clearanceStatusBadge" class="rounded-full px-3 py-1 text-[12px] font-semibold ${badgeClass}">${ui.escapeHtml(d.status)}</span>
          </div>
          <div class="mt-3 pt-3 border-t border-[#EEF2EF] grid grid-cols-3 gap-2 text-center tabular-nums">
            <div>
              <div class="text-[11.5px] text-[#6B7280]">Active Loans</div>
              <div class="font-semibold text-[#111827]">${d.activeLoansCount}</div>
            </div>
            <div>
              <div class="text-[11.5px] text-[#6B7280]">Overdue</div>
              <div id="clearanceOverdueCount" class="font-semibold ${d.overdueCount > 0 ? 'text-[#B91C1C]' : 'text-[#166534]'}">${d.overdueCount}</div>
            </div>
            <div>
              <div class="text-[11.5px] text-[#6B7280]">Fine (₱${d.fineRate}/d)</div>
              <div id="clearanceTotalFine" class="font-semibold ${d.totalFine > 0 ? 'text-[#B91C1C]' : 'text-[#166534]'}">₱${d.totalFine.toLocaleString()}</div>
            </div>
          </div>
          ${loansHtml}
        </div>
      `;
    }

    function openClearanceModal(initialQuery = '') {
      refreshDatalists();
      const input = document.getElementById('clearanceQueryInput');
      if (input) input.value = initialQuery;
      renderClearanceResult(initialQuery);
      ui.openModal('clearanceModal');
    }

    const clearanceForm = document.getElementById('clearanceCheckForm');
    if (clearanceForm) {
      clearanceForm.addEventListener('submit', (e) => {
        e.preventDefault();
        renderClearanceResult(document.getElementById('clearanceQueryInput').value);
      });
    }

    // D. One-Click Overdue Notice Export
    let lastOverdueExport = null;
    function openOverdueNoticesModal() {
      const res = service.generateOverdueNotices();
      lastOverdueExport = res;
      const preview = document.getElementById('overdueNoticesPreview');
      if (preview) {
        preview.value = res.count > 0 ? res.text : 'No overdue loans found.';
      }
      ui.openModal('overdueNoticesModal');
    }

    const dashExportBtn = document.getElementById('exportOverdueNoticesBtn');
    if (dashExportBtn) {
      dashExportBtn.addEventListener('click', openOverdueNoticesModal);
    }

    const copyOverdueBtn = document.getElementById('copyOverdueNoticesBtn');
    if (copyOverdueBtn) {
      copyOverdueBtn.addEventListener('click', async () => {
        const text = document.getElementById('overdueNoticesPreview').value;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          }
          ui.showToast('Overdue notices copied to clipboard');
        } catch (_) {
          document.getElementById('overdueNoticesPreview').select();
          document.execCommand('copy');
          ui.showToast('Overdue notices copied');
        }
      });
    }

    const downloadOverdueCsvBtn = document.getElementById('downloadOverdueCsvBtn');
    if (downloadOverdueCsvBtn) {
      downloadOverdueCsvBtn.addEventListener('click', () => {
        const exportData = lastOverdueExport || service.generateOverdueNotices();
        const blob = new Blob([exportData.csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'aclc-overdue-notices.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        ui.showToast('Exported aclc-overdue-notices.csv');
      });
    }

    // E. Phone-as-Wireless-Scanner Bridge
    function resolveTarget(explicitTarget) {
      if (explicitTarget && explicitTarget !== 'auto') return explicitTarget;
      if (document.getElementById('addBookModal')?.classList.contains('is-open')) return 'addBook';
      if (document.getElementById('addMemberModal')?.classList.contains('is-open')) return 'addMember';
      if (document.getElementById('issueBookModal')?.classList.contains('is-open')) return 'issueBook';
      if (document.getElementById('returnBookModal')?.classList.contains('is-open')) return 'returnBook';
      if (document.getElementById('clearanceModal')?.classList.contains('is-open')) return 'clearance';
      return 'search';
    }

    function routeIncomingScan(ev) {
      const code = String(ev.code || '').trim();
      if (!code) return;

      const lastEl = document.getElementById('scannerLastReceived');
      if (lastEl) lastEl.textContent = `Last scan: ${code} (${ev.source || 'scanner'})`;

      const target = resolveTarget(ev.target);
      if (target === 'addBook') {
        ui.openModal('addBookModal');
        document.getElementById('newBookIsbn').value = code;
        handleIsbnAutofill(code);
        return;
      }

      if (target === 'addMember') {
        ui.openModal('addMemberModal');
        if (root.ACLCLibrary.idParser) {
          root.ACLCLibrary.idParser.parseId({ text: code }).then((res) => {
            if (res && res.ok) {
              if (res.student_id) document.getElementById('newMemberStudentId').value = res.student_id;
              if (res.full_name) document.getElementById('newMemberName').value = res.full_name;
              if (res.department) document.getElementById('newMemberDept').value = res.department;
            } else {
              document.getElementById('newMemberStudentId').value = code;
            }
          });
        } else {
          document.getElementById('newMemberStudentId').value = code;
        }
        ui.showToast(`Scanned ID: ${code}`);
        return;
      }

      if (target === 'issueBook') {
        ui.openModal('issueBookModal');
        const s = state.get();
        const cleanDigits = code.replace(/[^0-9Xx]/g, '');
        const bookMatch = s.catalogTitles.find(
          (b) => b.isbn.replace(/[^0-9Xx]/g, '') === cleanDigits || b.title.toLowerCase() === code.toLowerCase()
        );
        if (bookMatch || /^(978|979)\d{10}$/.test(cleanDigits)) {
          document.getElementById('issueTitle').value = bookMatch ? bookMatch.title : code;
          ui.showToast(`Scanned book: ${bookMatch ? bookMatch.title : code}`);
        } else {
          const memberMatch = s.memberList.find(
            (m) => String(m.studentId || '').toLowerCase() === code.toLowerCase() || m.name.toLowerCase() === code.toLowerCase()
          );
          document.getElementById('issueBorrower').value = memberMatch ? memberMatch.name : code;
          ui.showToast(`Scanned borrower: ${memberMatch ? memberMatch.name : code}`);
        }
        return;
      }

      if (target === 'returnBook') {
        const s = state.get();
        const cleanDigits = code.replace(/[^0-9Xx]/g, '');
        const bookByIsbn = cleanDigits
          ? s.catalogTitles.find((b) => b.isbn.replace(/[^0-9Xx]/g, '') === cleanDigits)
          : null;
        const memberById = s.memberList.find(
          (m) => String(m.studentId || '').toLowerCase() === code.toLowerCase()
        );
        const searchLower = code.toLowerCase();
        const idx = s.borrowedBooks.findIndex(
          (l) =>
            l.title.toLowerCase().includes(searchLower) ||
            l.borrower.toLowerCase().includes(searchLower) ||
            (bookByIsbn && l.title.toLowerCase() === bookByIsbn.title.toLowerCase()) ||
            (memberById && l.borrower.toLowerCase() === memberById.name.toLowerCase())
        );
        document.getElementById('openReturnBookBtn').click();
        if (idx >= 0) {
          document.getElementById('returnSelect').value = String(idx);
          ui.showToast(`Matched loan for "${s.borrowedBooks[idx].title}"`);
        } else {
          ui.showToast(`No active loan matched "${code}"`);
        }
        return;
      }

      if (target === 'clearance') {
        openClearanceModal(code);
        return;
      }

      // Default: Dashboard Search
      searchInput.value = code;
      clearSearchBtn.classList.remove('hidden');
      state.setUi({ searchQuery: code });
      if (state.getUi().activeView !== 'Dashboard') switchNav('Dashboard');
      else panels.dashboard.render();
      ui.showToast(`Filtered by scan: ${code}`);
    }

    if (root.ACLCLibrary.scannerBridge) {
      root.ACLCLibrary.scannerBridge.connect({
        onScan: routeIncomingScan,
        onStatus: (statusText) => {
          const badge = document.getElementById('scannerBridgeStatus');
          if (badge) badge.textContent = statusText;
        },
      });
    }

    const openScannerBtn = document.getElementById('openScannerBridgeBtn');
    if (openScannerBtn) {
      openScannerBtn.addEventListener('click', () => {
        const urlInput = document.getElementById('scannerUrlText');
        if (urlInput && root.ACLCLibrary.scannerBridge) {
          urlInput.value = root.ACLCLibrary.scannerBridge.getScannerPageUrl();
        }
        ui.openModal('scannerBridgeModal');
      });
    }

    const copyScannerUrlBtn = document.getElementById('copyScannerUrlBtn');
    if (copyScannerUrlBtn) {
      copyScannerUrlBtn.addEventListener('click', async () => {
        const val = document.getElementById('scannerUrlText').value;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(val);
          }
          ui.showToast('Scanner link copied');
        } catch (_) {
          document.getElementById('scannerUrlText').select();
          document.execCommand('copy');
          ui.showToast('Scanner link copied');
        }
      });
    }

    const simScanForm = document.getElementById('simulateScanForm');
    if (simScanForm && root.ACLCLibrary.scannerBridge) {
      simScanForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const code = document.getElementById('simScanCode').value;
        const target = document.getElementById('simScanTarget').value;
        ui.closeModal('scannerBridgeModal');
        root.ACLCLibrary.scannerBridge.simulateScan(code, target);
      });
    }

    document.querySelectorAll('[data-sim-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('simScanCode').value = btn.getAttribute('data-sim-preset');
        document.getElementById('simScanTarget').value = btn.getAttribute('data-sim-target');
      });
    });

    root.ACLCLibrary.openClearanceModal = openClearanceModal;
    root.ACLCLibrary.openOverdueNoticesModal = openOverdueNoticesModal;
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.switchNav = switchNav;
  root.ACLCLibrary.init = init;

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', init);
  }
})(typeof window !== 'undefined' ? window : globalThis);
