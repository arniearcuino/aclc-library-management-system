/**
 * Reports Panel — Interactive Circulation Chart, Live Collection Status, and CSV Export
 */
(function (root) {
  'use strict';

  function renderChart(period = 'thisMonth') {
    const { state, animate } = root.ACLCLibrary;
    const s = state.get();
    const data = s.circulationDatasets[period] || s.circulationDatasets.thisMonth;

    const startX = 56;
    const endX = 424;
    const topY = 14;
    const baseY = 144;
    const peak = Math.max(0, ...data.map((d) => Number(d.value) || 0));
    const maxVal = Math.max(5, Math.ceil((peak * 1.25) / 5) * 5);
    const stepX = data.length > 1 ? (endX - startX) / (data.length - 1) : 0;

    const yAxisGroup = document.getElementById('circYAxisGroup');
    if (yAxisGroup) {
      const steps = 5;
      const lines = [];
      for (let i = 0; i <= steps; i++) {
        const val = Math.round((maxVal * (steps - i)) / steps);
        const y = topY + ((baseY - topY) * i) / steps;
        const label = val >= 1000 && val % 1000 === 0 ? `${val / 1000}K` : String(val);
        const stroke = i === steps ? '#DCE4DF' : '#EEF2EF';
        lines.push(`<text x="34" y="${(y + 4).toFixed(1)}">${label}</text><line x1="40" y1="${y.toFixed(1)}" x2="444" y2="${y.toFixed(1)}" stroke="${stroke}" stroke-width="1" />`);
      }
      yAxisGroup.innerHTML = lines.join('');
    }

    const pts = data.map((d, i) => ({
      x: startX + i * stepX,
      y: baseY - ((Number(d.value) || 0) / maxVal) * (baseY - topY),
      week: d.week,
      value: Number(d.value) || 0,
    }));

    const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const areaD = `${lineD} L ${endX} ${baseY} L ${startX} ${baseY} Z`;

    const linePath = document.getElementById('circLinePath');
    const areaPath = document.getElementById('circAreaPath');
    if (!linePath || !areaPath) return;

    linePath.setAttribute('d', lineD);
    areaPath.setAttribute('d', areaD);
    animate.animateLineDraw(linePath);

    const pointsGroup = document.getElementById('circPointsGroup');
    const labelsGroup = document.getElementById('circLabelsGroup');
    const tooltip = document.getElementById('circTooltip');
    const container = document.getElementById('circChartContainer');

    pointsGroup.innerHTML = '';
    labelsGroup.innerHTML = '';

    pts.forEach((p) => {
      const lbl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      lbl.setAttribute('x', p.x.toFixed(1));
      lbl.setAttribute('y', '166');
      lbl.textContent = p.week;
      labelsGroup.appendChild(lbl);

      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('cx', p.x.toFixed(1));
      dot.setAttribute('cy', p.y.toFixed(1));
      dot.setAttribute('r', '4');
      dot.setAttribute('fill', '#14532D');
      dot.setAttribute('stroke', '#FFFFFF');
      dot.setAttribute('stroke-width', '1.5');
      dot.style.cursor = 'pointer';

      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      hit.setAttribute('cx', p.x.toFixed(1));
      hit.setAttribute('cy', p.y.toFixed(1));
      hit.setAttribute('r', '16');
      hit.setAttribute('fill', 'transparent');
      hit.style.cursor = 'pointer';

      const showTip = () => {
        document.getElementById('ctWeek').textContent = p.week;
        document.getElementById('ctVal').textContent = p.value.toLocaleString();
        tooltip.classList.remove('hidden');
        const pctX = (p.x / 460) * 100;
        const pctY = (p.y / 176) * 100;
        tooltip.style.left = pctX > 72 ? `calc(${pctX}% - 115px)` : `calc(${pctX}% + 10px)`;
        tooltip.style.top = `${Math.max(2, pctY - 22)}%`;
      };

      hit.addEventListener('mouseenter', showTip);
      hit.addEventListener('click', showTip);

      pointsGroup.appendChild(dot);
      pointsGroup.appendChild(hit);
    });

    container.onmouseleave = () => tooltip.classList.add('hidden');
  }

  function exportLoansCsv() {
    const { state, ui } = root.ACLCLibrary;
    const s = state.get();
    const header = ['Title', 'Borrower', 'Borrowed', 'Due', 'Status'];
    const rows = s.borrowedBooks.map((b) =>
      [b.title, b.borrower, b.borrowed, b.due, b.status]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
        .join(',')
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aclc-library-circulation.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    ui.showToast('Exported circulation CSV');
  }

  function render(container) {
    const { state } = root.ACLCLibrary;
    const s = state.get();
    const uiState = state.getUi();
    const period = uiState.reportsPeriod || 'thisMonth';

    container.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_290px] gap-6">
        <div class="bg-white border border-[#E5ECE7] rounded-[12px] p-6 flex flex-col">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 class="text-[15px] font-semibold text-[#111827]">Circulation Overview</h2>
            <div class="flex items-center gap-2">
              <select id="circulationPeriod" class="border border-[#DCE4DF] rounded-[6px] px-2.5 py-1.5 text-[12.5px] font-medium text-[#374151] bg-white focus:outline-none focus:border-[#14532D] cursor-pointer">
                <option value="thisMonth" ${period === 'thisMonth' ? 'selected' : ''}>This Month</option>
                <option value="lastMonth" ${period === 'lastMonth' ? 'selected' : ''}>Last Month</option>
                <option value="thisSemester" ${period === 'thisSemester' ? 'selected' : ''}>This Semester</option>
              </select>
              <button type="button" id="exportCsvBtn" class="tactile-secondary px-3 py-1.5 rounded-[6px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
                Export CSV
              </button>
            </div>
          </div>
          <div id="circChartContainer" class="relative flex-1 min-h-[210px]">
            <svg id="circChart" viewBox="0 0 460 176" class="w-full h-full overflow-visible" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Circulation Overview Chart">
              <defs>
                <linearGradient id="circAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#14532D" stop-opacity="0.22" />
                  <stop offset="100%" stop-color="#14532D" stop-opacity="0.01" />
                </linearGradient>
              </defs>
              <g id="circYAxisGroup" font-size="12" fill="#6B7280" text-anchor="end" font-family="Inter, sans-serif"></g>
              <path id="circAreaPath" fill="url(#circAreaGrad)" />
              <path id="circLinePath" fill="none" stroke="#14532D" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
              <g id="circPointsGroup"></g>
              <g id="circLabelsGroup" font-size="12" fill="#6B7280" text-anchor="middle" font-family="Inter, sans-serif"></g>
            </svg>
            <div id="circTooltip" class="pointer-events-none hidden absolute z-30 bg-[#0A3B1E] text-white text-[12px] rounded-[6px] px-2.5 py-1.5 shadow-lg whitespace-nowrap">
              <div id="ctWeek" class="font-medium text-[#BBF7D0]"></div>
              <div class="mt-0.5 tabular-nums">Circulations: <span id="ctVal" class="font-bold text-white"></span></div>
            </div>
          </div>
        </div>

        <div class="bg-white border border-[#E5ECE7] rounded-[12px] p-6 flex flex-col">
          <h2 class="text-[15px] font-semibold text-[#111827] mb-4">Collection Status</h2>
          <div class="flex-1 flex flex-col justify-between divide-y divide-[#F1F5F2] text-[13px]">
            <div class="py-3 first:pt-0 flex items-center justify-between">
              <span class="flex items-center gap-2.5 text-[#374151]"><span class="w-2 h-2 rounded-full bg-[#166534]"></span>Available</span>
              <span class="text-[15px] font-semibold text-[#111827] tabular-nums">${s.kpis.availableCount.toLocaleString()}</span>
            </div>
            <div class="py-3 flex items-center justify-between">
              <span class="flex items-center gap-2.5 text-[#374151]"><span class="w-2 h-2 rounded-full bg-[#D97706]"></span>Borrowed</span>
              <span class="text-[15px] font-semibold text-[#B45309] tabular-nums">${s.kpis.booksBorrowedCount.toLocaleString()}</span>
            </div>
            <div class="py-3 flex items-center justify-between">
              <span class="flex items-center gap-2.5 text-[#374151]"><span class="w-2 h-2 rounded-full bg-[#2563EB]"></span>Reserved</span>
              <span class="text-[15px] font-semibold text-[#1D4ED8] tabular-nums">${(s.kpis.reservedCount || 0).toLocaleString()}</span>
            </div>
            <div class="py-3 last:pb-0 flex items-center justify-between">
              <span class="flex items-center gap-2.5 text-[#374151]"><span class="w-2 h-2 rounded-full bg-[#DC2626]"></span>Overdue</span>
              <span class="text-[15px] font-semibold text-[#B91C1C] tabular-nums">${s.kpis.overdueCount.toLocaleString()}</span>
            </div>
          </div>
        </div>
      </div>
    `;

    renderChart(period);
    document.getElementById('circulationPeriod').addEventListener('change', (e) => {
      state.setUi({ reportsPeriod: e.target.value });
      renderChart(e.target.value);
    });
    document.getElementById('exportCsvBtn').addEventListener('click', exportLoansCsv);
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.panels = root.ACLCLibrary.panels || {};
  root.ACLCLibrary.panels.reports = { render, renderChart };
})(typeof window !== 'undefined' ? window : globalThis);
