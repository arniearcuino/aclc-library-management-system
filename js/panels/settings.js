/**
 * Settings Panel — Editable Library Policy & Progressive-Disclosure Advanced Rules
 */
(function (root) {
  'use strict';

  function render(container) {
    const { state, ui, service } = root.ACLCLibrary;
    const { settings } = state.get();

    container.innerHTML = `
      <form id="settingsPolicyForm" class="bg-white border border-[#E5ECE7] rounded-[12px] p-6 max-w-[600px]">
        <div class="flex items-center justify-between gap-4 pb-4 border-b border-[#EEF2EF]">
          <h2 class="text-[16px] font-semibold text-[#111827]">Library Policy</h2>
          <button type="submit" class="tactile-btn min-h-[40px] px-4 rounded-[8px] bg-[#0E4623] text-white text-[13px] font-semibold">
            Save Policy
          </button>
        </div>

        <div class="divide-y divide-[#F1F5F2] text-[13px]">
          <div class="py-4 flex items-center justify-between gap-4">
            <div>
              <label for="settingLoanDays" class="font-medium text-[#111827] block">Standard Loan Period (days)</label>
              <div class="text-[12px] text-[#6B7280]">Default borrowing window for students</div>
            </div>
            <input id="settingLoanDays" type="number" min="1" max="90" value="${settings.loanPeriodDays}" class="w-24 h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-right font-semibold text-[#111827] tabular-nums focus:outline-none focus:border-[#14532D]" />
          </div>

          <div class="py-4 flex items-center justify-between gap-4">
            <div>
              <label for="settingFineRate" class="font-medium text-[#111827] block">Overdue Fine Rate (₱ / day)</label>
              <div class="text-[12px] text-[#6B7280]">Daily charge per overdue book</div>
            </div>
            <input id="settingFineRate" type="number" min="0" step="1" value="${settings.overdueFineRate}" class="w-24 h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-right font-semibold text-[#111827] tabular-nums focus:outline-none focus:border-[#14532D]" />
          </div>
        </div>

        <details class="mt-4 pt-4 border-t border-[#EEF2EF] text-[13px]">
          <summary class="cursor-pointer font-medium text-[#14532D] select-none">Advanced Circulation Rules</summary>
          <div class="mt-4 space-y-4">
            <div class="flex items-center justify-between gap-4">
              <label for="settingMaxLoans" class="text-[#374151]">Maximum concurrent loans per student</label>
              <input id="settingMaxLoans" type="number" min="1" max="20" value="${settings.maxConcurrentLoans}" class="w-24 h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-right font-medium text-[#111827] tabular-nums focus:outline-none focus:border-[#14532D]" />
            </div>
            <div class="flex items-center justify-between gap-4">
              <label for="settingFacultyDays" class="text-[#374151]">Faculty extended loan window (days)</label>
              <input id="settingFacultyDays" type="number" min="1" max="180" value="${settings.facultyLoanDays}" class="w-24 h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-right font-medium text-[#111827] tabular-nums focus:outline-none focus:border-[#14532D]" />
            </div>
            <div class="pt-3 border-t border-[#F1F5F2] flex items-center justify-between gap-4">
              <span class="text-[#6B7280]">Restore sample catalog and loan records</span>
              <button type="button" id="resetDemoDataBtn" class="tactile-secondary min-h-[38px] px-3.5 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#B91C1C] hover:bg-[#FEF5F5]">
                Reset Sample Data
              </button>
            </div>
          </div>
        </details>
      </form>
    `;

    document.getElementById('settingsPolicyForm').addEventListener('submit', (e) => {
      e.preventDefault();
      service.updateSettings({
        loanPeriodDays: document.getElementById('settingLoanDays').value,
        overdueFineRate: document.getElementById('settingFineRate').value,
        maxConcurrentLoans: document.getElementById('settingMaxLoans').value,
        facultyLoanDays: document.getElementById('settingFacultyDays').value,
      });
      ui.showToast('Library policy saved');
    });

    document.getElementById('resetDemoDataBtn').addEventListener('click', () => {
      state.reset();
      ui.syncKpis();
      root.ACLCLibrary.panels.dashboard.render();
      render(container);
      ui.showToast('Sample data restored');
    });
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.panels = root.ACLCLibrary.panels || {};
  root.ACLCLibrary.panels.settings = { render };
})(typeof window !== 'undefined' ? window : globalThis);
