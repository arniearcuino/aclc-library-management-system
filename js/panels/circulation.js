/**
 * Circulation Panel — Active Loans Filter, Inspect, Renew, and Return
 */
(function (root) {
  'use strict';

  function render(container) {
    const { state, ui, service, animate } = root.ACLCLibrary;
    const s = state.get();
    const uiState = state.getUi();
    const filter = uiState.circulationFilter || 'All';

    const items = s.borrowedBooks
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => filter === 'All' || item.status === filter);

    container.innerHTML = `
      <div class="bg-white border border-[#E5ECE7] rounded-[12px] overflow-hidden">
        <div class="px-6 py-4 border-b border-[#EEF2EF] flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-4">
            <h2 class="text-[16px] font-semibold text-[#111827]">Active Circulation (${s.borrowedBooks.length})</h2>
            <div class="inline-flex gap-1 bg-[#F5F7F5] p-1 rounded-[8px]" role="tablist" aria-label="Circulation filter">
              ${['All', 'Borrowed', 'Overdue']
                .map((tab) => {
                  const active = filter === tab;
                  return `<button type="button" data-circ-tab="${tab}" class="px-3 py-1 rounded-[6px] text-[12.5px] font-medium transition-colors ${
                    active ? 'bg-white text-[#111827] shadow-sm' : 'text-[#6B7280] hover:text-[#111827]'
                  }">${tab}</button>`;
                })
                .join('')}
            </div>
          </div>
          <div class="flex items-center gap-2.5">
            ${
              filter === 'Overdue'
                ? `<button type="button" id="circExportOverdueBtn" class="tactile-secondary min-h-[42px] px-3.5 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#B91C1C] hover:bg-[#FEF5F5]">Export Overdue Notices</button>`
                : ''
            }
            <button type="button" id="circIssueBtn" class="tactile-btn min-h-[42px] px-4 rounded-[8px] bg-[#0E4623] text-white text-[13px] font-semibold">
              Issue Book
            </button>
          </div>
        </div>

        ${
          items.length === 0
            ? `<div class="py-12 px-6 text-center">
                 <p class="text-[14px] font-medium text-[#111827]">No ${filter.toLowerCase()} loans</p>
                 <p class="text-[13px] text-[#6B7280] mt-1">Issue a book or switch filter to view other loans.</p>
                 <button type="button" id="circResetBtn" class="tactile-secondary mt-4 min-h-[40px] px-4 rounded-[8px] border border-[#DCE4DF] text-[13px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
                   View all loans
                 </button>
               </div>`
            : `<div id="circListBody" class="divide-y divide-[#F1F5F2] text-[13px]">
                 ${items
                   .map(({ item, idx }) => {
                     const pillClass =
                       item.status === 'Overdue'
                         ? 'bg-[#FDE8E8] text-[#B91C1C]'
                         : 'bg-[#E6F4EA] text-[#166534]';
                     return `
                       <div class="stagger-target px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-[#F9FBFA] transition-colors">
                         <div class="flex items-center gap-3 min-w-0">
                           ${ui.createBookCover(item.coverIndex)}
                           <div class="min-w-0">
                             <div class="font-medium text-[#111827] truncate">${ui.escapeHtml(item.title)}</div>
                             <div class="text-[12px] text-[#6B7280] tabular-nums">${ui.escapeHtml(item.borrower)} · Due ${ui.escapeHtml(item.due)}</div>
                           </div>
                         </div>
                         <div class="flex items-center gap-3 shrink-0">
                           <span class="inline-block rounded-full px-2.5 py-1 text-[12px] font-medium leading-none ${pillClass}">${ui.escapeHtml(item.status)}</span>
                           <button type="button" data-circ-inspect="${idx}" class="text-[12.5px] font-medium text-[#374151] hover:underline">Inspect</button>
                           <button type="button" data-circ-renew="${idx}" class="text-[12.5px] font-medium text-[#14532D] hover:underline">Renew</button>
                           <button type="button" data-circ-return="${idx}" class="text-[12.5px] font-medium text-[#B91C1C] hover:underline">Return</button>
                         </div>
                       </div>
                     `;
                   })
                   .join('')}
               </div>`
        }
      </div>
    `;

    document.getElementById('circIssueBtn').addEventListener('click', () => ui.openModal('issueBookModal'));

    const exportOverdueBtn = document.getElementById('circExportOverdueBtn');
    if (exportOverdueBtn && root.ACLCLibrary.openOverdueNoticesModal) {
      exportOverdueBtn.addEventListener('click', () => root.ACLCLibrary.openOverdueNoticesModal());
    }

    const resetBtn = document.getElementById('circResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.setUi({ circulationFilter: 'All' });
        render(container);
      });
    }

    container.querySelectorAll('[data-circ-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.setUi({ circulationFilter: btn.getAttribute('data-circ-tab') });
        render(container);
      });
    });

    container.querySelectorAll('[data-circ-inspect]').forEach((btn) => {
      btn.addEventListener('click', () => {
        root.ACLCLibrary.panels.dashboard.openLoanDetail(Number(btn.getAttribute('data-circ-inspect')));
      });
    });

    container.querySelectorAll('[data-circ-renew]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = service.renewLoan(Number(btn.getAttribute('data-circ-renew')), 7);
        if (res.ok) {
          ui.syncKpis();
          root.ACLCLibrary.panels.dashboard.render();
          render(container);
          ui.showToast(`Extended due date to ${res.data.due}`);
        }
      });
    });

    container.querySelectorAll('[data-circ-return]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = service.returnBook(Number(btn.getAttribute('data-circ-return')));
        if (res.ok) {
          ui.syncKpis();
          root.ACLCLibrary.panels.dashboard.render();
          render(container);
          ui.showToast(`Returned "${res.data.title}"`);
        }
      });
    });

    animate.animateStagger(container.querySelector('#circListBody'), '.stagger-target');
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.panels = root.ACLCLibrary.panels || {};
  root.ACLCLibrary.panels.circulation = { render };
})(typeof window !== 'undefined' ? window : globalThis);
