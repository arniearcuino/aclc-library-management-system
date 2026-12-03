/**
 * Shared UI Helpers (XSS-safe escaping, Modals, Drawers, Toast, KPI sync)
 */
(function (root) {
  'use strict';

  let toastTimer = null;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function createBookCover(coverIndex) {
    const n = (((Number(coverIndex) || 1) - 1) % 10) + 1;
    return `<img src="./covers/cover-${n}.webp" alt="" width="24" height="32" class="w-6 h-8 rounded-[3px] object-cover shrink-0 border border-[#E5ECE7]" />`;
  }

  function formatDisplayDate(dateObj) {
    return dateObj.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
  }

  function addDaysFormatted(days) {
    const d = new Date();
    d.setDate(d.getDate() + (Number(days) || 14));
    return formatDisplayDate(d);
  }

  function syncKpis() {
    const stateApi = root.ACLCLibrary && root.ACLCLibrary.state;
    const anim = root.ACLCLibrary && root.ACLCLibrary.animate;
    if (!stateApi || typeof document === 'undefined') return;

    const { kpis } = stateApi.get();
    const mappings = [
      ['kpiTotalBooks', kpis.totalBooks],
      ['kpiMembers', kpis.registeredMembers],
      ['kpiBorrowed', kpis.booksBorrowedCount],
      ['kpiOverdue', kpis.overdueCount],
    ];

    mappings.forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (!el) return;
      const nextText = Number(val || 0).toLocaleString();
      if (el.textContent !== nextText) {
        el.textContent = nextText;
        if (anim) anim.bumpKpi(el);
      }
    });
  }

  function showToast(msg) {
    if (typeof document === 'undefined') return;
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-visible'), 2600);
  }

  function openModal(id) {
    if (typeof document === 'undefined') return;
    const m = document.getElementById(id);
    if (!m) return;
    m.classList.add('is-open');
    m.setAttribute('aria-hidden', 'false');
    if (!m.contains(document.activeElement)) {
      const inputs = Array.from(m.querySelectorAll('input:not([type="hidden"]), select'));
      const firstEmpty = inputs.find((el) => el.tagName === 'INPUT' && !String(el.value || '').trim());
      const focusTarget = firstEmpty || inputs[0];
      if (focusTarget) {
        focusTarget.focus({ preventScroll: true });
      }
    }
  }

  function closeModal(id) {
    if (typeof document === 'undefined') return;
    const m = document.getElementById(id);
    if (!m) return;
    if (m.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    m.classList.remove('is-open');
    m.setAttribute('aria-hidden', 'true');
  }

  function closeAllModals() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('.modal-backdrop.is-open').forEach((m) => closeModal(m.id));
  }

  const ui = {
    escapeHtml,
    createBookCover,
    formatDisplayDate,
    addDaysFormatted,
    syncKpis,
    showToast,
    openModal,
    closeModal,
    closeAllModals,
  };

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.ui = ui;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ui;
  }
})(typeof window !== 'undefined' ? window : globalThis);
