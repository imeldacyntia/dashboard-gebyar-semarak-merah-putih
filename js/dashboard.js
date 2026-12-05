(function () {
  'use strict';

  const STORAGE_KEY_URL = 'gebyar_dashboard_apps_script_url';
  const STORAGE_KEY_AUTO = 'gebyar_dashboard_auto_refresh';
  const EVENT_DATES_DEC = [
    '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05',
    '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'
  ];

  const state = {
    raw: null,
    sourceMode: 'fallback',
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbz5Qn9VFeNqgjKBu6V9aWZSZTwMi4_qR9wDlgDdw8G06eWkRFIkFLo4cMoRYd45Gsqxow/exec',
    autoRefresh: true,
    autoTimer: null,
    dateFilter: 'ALL',
    chartDates: {
      usahaHarian: 'ALL',
      jenisUsaha: 'ALL',
      produkLokal: 'ALL',
      kepuasanPg: 'ALL',
      demografiPg: 'ALL',
      lamaKunjungan: 'ALL',
      tujuanPg: 'ALL',
      domisiliPg: 'ALL'
    },
    viewMode: 'dashboard',
    charts: {}
  };

  function safeStorageGet(key, fallback) {
    try {
      const v = window.localStorage.getItem(key);
      return v !== null ? v : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function safeStorageSet(key, val) {
    try {
      window.localStorage.setItem(key, val);
    } catch (_) {}
  }

  function parseRp(val) {
    if (val === null || val === undefined || val === '') return 0;
    if (typeof val === 'number' && !Number.isNaN(val)) return Math.round(val);
    const digits = String(val).replace(/[^\d]/g, '');
    return digits ? parseInt(digits, 10) : 0;
  }

  function parseNum(val) {
    if (val === null || val === undefined || val === '') return 0;
    if (typeof val === 'number' && !Number.isNaN(val)) return val;
    const cleaned = String(val).replace(/[^\d.,-]/g, '').replace(',', '.');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  }

  function formatRp(num) {
    const n = Math.round(Number(num) || 0);
    const sign = n < 0 ? '-' : '';
    return sign + 'Rp ' + Math.abs(n).toLocaleString('id-ID');
  }

  function formatCompactRp(num) {
    const n = Number(num) || 0;
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 1e9) return sign + 'Rp ' + (abs / 1e9).toFixed(2).replace('.', ',') + ' M';
    if (abs >= 1e6) return sign + 'Rp ' + (abs / 1e6).toFixed(2).replace('.', ',') + ' Jt';
    if (abs >= 1e3) return sign + 'Rp ' + (abs / 1e3).toFixed(0) + ' Rb';
    return formatRp(n);
  }

  function formatIndoDate(iso) {
    const parts = String(iso || '').split('-');
    if (parts.length !== 3) return iso;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const mIdx = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    return `${day} ${months[mIdx] || parts[1]} ${parts[0]}`;
  }

  function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  function showToast(msg, type) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl text-sm font-medium shadow-lg border transition-all ' +
      (type === 'error'
        ? 'bg-red-50 text-red-800 border-red-200'
        : 'bg-slate-900 text-white border-slate-700');
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  function getCleanData(overrideDate) {
    const targetDate = overrideDate !== undefined ? overrideDate : state.dateFilter;
    const sheets = (state.raw && state.raw.sheets) ? state.raw.sheets : { Identitas_Usaha: [], Karakteristik_Usaha: [], Pengunjung: [] };
    const idAll = sheets.Identitas_Usaha || [];
    const krAll = sheets.Karakteristik_Usaha || [];
    const pgAll = sheets.Pengunjung || [];

    const idValidAll = idAll.filter(r => !r._is_test);
    const krValidAll = krAll.filter(r => !r._is_test);
    const pgValidAll = pgAll.filter(r => !r._is_test);

    const testFilteredCount =
      (idAll.length - idValidAll.length) +
      (krAll.length - krValidAll.length) +
      (pgAll.length - pgValidAll.length);

    const matchDate = (r) => targetDate === 'ALL' || String(r.tanggal || '') === targetDate;

    const identitas = idValidAll.filter(matchDate);
    const karakteristik = krValidAll.filter(matchDate).map(r => ({
      ...r,
      _pendapatan: parseRp(r.pendapatan_harian),
      _pengeluaran: parseRp(r.pengeluaran_harian),
      _trx: parseNum(r.jumlah_transaksi)
    }));

    const pengunjung = pgValidAll.filter(matchDate).map(r => {
      const jam = parseNum(r.lama_jam);
      const menit = parseNum(r.lama_menit);
      return {
        ...r,
        _umur: parseNum(r.umur),
        _durasi_menit: (jam * 60) + menit,
        _nilai_lokal: parseRp(r.nilai_produk_lokal)
      };
    });

    const allDates = Array.from(new Set([
      ...EVENT_DATES_DEC,
      ...idValidAll.map(r => String(r.tanggal || '')).filter(Boolean),
      ...krValidAll.map(r => String(r.tanggal || '')).filter(Boolean),
      ...pgValidAll.map(r => String(r.tanggal || '')).filter(Boolean)
    ])).sort();

    return { identitas, karakteristik, pengunjung, testFilteredCount, allDates };
  }

  function getDataForChart(chartKey) {
    const effDate = state.chartDates[chartKey] || state.dateFilter;
    return getCleanData(effDate);
  }

  function populateAllDateControls(allDates) {
    const mainSel = document.getElementById('dateFilter');
    if (mainSel) {
      mainSel.innerHTML = '<option value="ALL">Semua Tanggal</option>';
      allDates.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = formatIndoDate(d);
        mainSel.appendChild(opt);
      });
      mainSel.value = allDates.includes(state.dateFilter) ? state.dateFilter : 'ALL';
    }

    const quickBar = document.getElementById('quickDateBar');
    if (quickBar) {
      const items = [{ value: 'ALL', label: 'Semua' }, ...EVENT_DATES_DEC.map(d => ({ value: d, label: formatIndoDate(d).replace(' 2026', '') }))];
      quickBar.innerHTML = items.map(it => {
        const active = state.dateFilter === it.value;
        return `<button type="button" data-quick-date="${it.value}" class="px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
          active ? 'bg-[#D90429] text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
        }">${it.label}</button>`;
      }).join('');
      quickBar.querySelectorAll('[data-quick-date]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.dateFilter = btn.getAttribute('data-quick-date');
          Object.keys(state.chartDates).forEach(k => { state.chartDates[k] = state.dateFilter; });
          renderAll();
        });
      });
    }

    const infoSel = document.getElementById('infoDateSelect');
    if (infoSel) {
      infoSel.innerHTML = '<option value="ALL">Semua Tanggal</option>';
      EVENT_DATES_DEC.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = formatIndoDate(d);
        infoSel.appendChild(opt);
      });
      infoSel.value = (state.dateFilter === 'ALL' || EVENT_DATES_DEC.includes(state.dateFilter)) ? state.dateFilter : 'ALL';
    }

    document.querySelectorAll('[data-chart-date]').forEach(sel => {
      const key = sel.getAttribute('data-chart-date');
      const cur = state.chartDates[key] || 'ALL';
      sel.innerHTML = '<option value="ALL">Semua Tanggal</option>';
      EVENT_DATES_DEC.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = formatIndoDate(d);
        sel.appendChild(opt);
      });
      sel.value = (cur === 'ALL' || EVENT_DATES_DEC.includes(cur)) ? cur : 'ALL';
    });
  }

  function renderKPIs(d) {
    const totalPendapatan = d.karakteristik.reduce((s, r) => s + r._pendapatan, 0);
    const totalPengeluaran = d.karakteristik.reduce((s, r) => s + r._pengeluaran, 0);
    const totalTrx = d.karakteristik.reduce((s, r) => s + r._trx, 0);
    const avgPend = d.karakteristik.length ? totalPendapatan / d.karakteristik.length : 0;
    const avgPeng = d.karakteristik.length ? totalPengeluaran / d.karakteristik.length : 0;
    const avgTrx = d.karakteristik.length ? Math.round(totalTrx / d.karakteristik.length) : 0;

    const totalLokal = d.pengunjung.reduce((s, r) => s + r._nilai_lokal, 0);
    const beliLokalCount = d.pengunjung.filter(r => String(r.beli_produk_lokal).toLowerCase() === 'ya').length;
    const avgDurasi = d.pengunjung.length
      ? Math.round(d.pengunjung.reduce((s, r) => s + r._durasi_menit, 0) / d.pengunjung.length)
      : 0;
    const durJam = Math.floor(avgDurasi / 60);
    const durMin = avgDurasi % 60;

    setText('kpiPendapatan', formatCompactRp(totalPendapatan));
    setText('kpiPendapatanSub', `Rata-rata: ${formatCompactRp(avgPend)}/laporan · ${d.karakteristik.length} laporan`);

    setText('kpiPengeluaran', formatCompactRp(totalPengeluaran));
    setText('kpiPengeluaranSub', `Rata-rata: ${formatCompactRp(avgPeng)}/laporan · ${d.identitas.length} UMKM`);

    setText('kpiTransaksi', totalTrx.toLocaleString('id-ID'));
    setText('kpiTransaksiSub', `Rata-rata ${avgTrx.toLocaleString('id-ID')} transaksi/laporan`);

    setText('kpiPengunjung', `${d.pengunjung.length.toLocaleString('id-ID')} Orang`);
    setText('kpiPengunjungSub', `${beliLokalCount} beli lokal (${formatCompactRp(totalLokal)}) · Durasi ${durJam}j ${durMin}m`);

  }

  function destroyChart(key) {
    if (state.charts[key]) {
      state.charts[key].destroy();
      delete state.charts[key];
    }
  }

  function renderChartUsahaHarian() {
    if (typeof Chart === 'undefined') return;
    const effDate = state.chartDates.usahaHarian || state.dateFilter;
    const d = getCleanData('ALL');
    destroyChart('usahaHarian');

    const datesToShow = effDate === 'ALL' ? EVENT_DATES_DEC : [effDate];
    const pendArr = datesToShow.map(dt => d.karakteristik.filter(r => r.tanggal === dt).reduce((s, r) => s + r._pendapatan, 0));
    const pengArr = datesToShow.map(dt => d.karakteristik.filter(r => r.tanggal === dt).reduce((s, r) => s + r._pengeluaran, 0));
    const trxArr = datesToShow.map(dt => d.karakteristik.filter(r => r.tanggal === dt).reduce((s, r) => s + r._trx, 0));

    const ctx = document.getElementById('chartUsahaHarian');
    if (!ctx) return;
    state.charts.usahaHarian = new Chart(ctx, {
      data: {
        labels: datesToShow.map(dt => formatIndoDate(dt).replace(' 2026', '')),
        datasets: [
          { type: 'bar', label: 'Pendapatan Harian (Rp)', data: pendArr, backgroundColor: '#D90429', borderRadius: 6, yAxisID: 'y' },
          { type: 'bar', label: 'Pengeluaran Harian (Rp)', data: pengArr, backgroundColor: '#94A3B8', borderRadius: 6, yAxisID: 'y' },
          { type: 'bar', label: 'Jumlah Transaksi', data: trxArr, backgroundColor: '#0093DD', borderRadius: 4, yAxisID: 'y1' }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12 } },
          tooltip: {
            callbacks: {
              label: c => c.dataset.yAxisID === 'y'
                ? `${c.dataset.label}: ${formatRp(c.raw)}`
                : `${c.dataset.label}: ${Number(c.raw).toLocaleString('id-ID')}`
            }
          }
        },
        scales: {
          y: { position: 'left', min: 0, ticks: { callback: v => formatCompactRp(v) }, grid: { color: '#F1F5F9' } },
          y1: { position: 'right', min: 0, grid: { display: false }, ticks: { precision: 0 } },
          x: { grid: { display: false } }
        }
      }
    });
  }

  function renderChartJenisUsaha() {
    if (typeof Chart === 'undefined') return;
    const d = getDataForChart('jenisUsaha');
    destroyChart('jenisUsaha');
    const map = {};
    d.identitas.forEach(r => {
      String(r.jenis_usaha_rinci || r.jenis_usaha || 'Lainnya').split(';').map(s => s.trim()).filter(Boolean).forEach(j => {
        map[j] = (map[j] || 0) + 1;
      });
    });
    const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
    const ctx = document.getElementById('chartJenisUsaha');
    if (!ctx) return;
    state.charts.jenisUsaha = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: entries.map(e => e[0]),
        datasets: [{ data: entries.map(e => e[1]), backgroundColor: ['#D90429', '#0093DD', '#F7941D', '#7BC142', '#1E293B'], borderWidth: 2, borderColor: '#FFFFFF' }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '60%',
        plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 12 } } }
      }
    });
  }

  function renderChartProdukLokal() {
    if (typeof Chart === 'undefined') return;
    const effDate = state.chartDates.produkLokal || state.dateFilter;
    const d = getCleanData('ALL');
    destroyChart('produkLokal');

    const datesToShow = effDate === 'ALL' ? EVENT_DATES_DEC : [effDate];
    const nilaiArr = datesToShow.map(dt => d.pengunjung.filter(r => r.tanggal === dt).reduce((s, r) => s + r._nilai_lokal, 0));
    const yaArr = datesToShow.map(dt => d.pengunjung.filter(r => r.tanggal === dt && String(r.beli_produk_lokal).toLowerCase() === 'ya').length);

    const ctx = document.getElementById('chartProdukLokal');
    if (!ctx) return;
    state.charts.produkLokal = new Chart(ctx, {
      data: {
        labels: datesToShow.map(dt => formatIndoDate(dt).replace(' 2026', '')),
        datasets: [
          { type: 'bar', label: 'Nilai Produk Lokal (Rp)', data: nilaiArr, backgroundColor: '#7BC142', borderRadius: 6, yAxisID: 'y' },
          { type: 'bar', label: 'Pembeli Produk Lokal (Orang)', data: yaArr, backgroundColor: '#D90429', borderRadius: 4, yAxisID: 'y1' }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12 } },
          tooltip: {
            callbacks: {
              label: c => c.dataset.yAxisID === 'y'
                ? `${c.dataset.label}: ${formatRp(c.raw)}`
                : `${c.dataset.label}: ${c.raw} orang`
            }
          }
        },
        scales: {
          y: { position: 'left', min: 0, ticks: { callback: v => formatCompactRp(v) }, grid: { color: '#F1F5F9' } },
          y1: { position: 'right', min: 0, grid: { display: false }, ticks: { precision: 0 } },
          x: { grid: { display: false } }
        }
      }
    });
  }

  function renderChartKepuasanPg() {
    if (typeof Chart === 'undefined') return;
    const d = getDataForChart('kepuasanPg');
    destroyChart('kepuasanPg');
    const ikpOrder = ['Sangat puas', 'Puas', 'Kurang puas', 'Tidak puas'];
    const ctx = document.getElementById('chartKepuasanPg');
    if (!ctx) return;
    state.charts.kepuasanPg = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: ikpOrder,
        datasets: [{
          data: ikpOrder.map(k => d.pengunjung.filter(r => String(r.kepuasan).toLowerCase() === k.toLowerCase()).length),
          backgroundColor: ['#7BC142', '#0093DD', '#F7941D', '#D90429'],
          borderWidth: 2,
          borderColor: '#FFFFFF'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 14 } } }
      }
    });
  }

  function renderChartDemografiPg() {
    if (typeof Chart === 'undefined') return;
    const d = getDataForChart('demografiPg');
    destroyChart('demografiPg');
    const buckets = [
      { label: '< 20 th', fn: u => u > 0 && u < 20 },
      { label: '20–29 th', fn: u => u >= 20 && u <= 29 },
      { label: '30–39 th', fn: u => u >= 30 && u <= 39 },
      { label: '40–49 th', fn: u => u >= 40 && u <= 49 },
      { label: '50+ th', fn: u => u >= 50 }
    ];
    const lk = buckets.map(b => d.pengunjung.filter(r => String(r.jenis_kelamin).toLowerCase() === 'laki-laki' && b.fn(r._umur)).length);
    const pr = buckets.map(b => d.pengunjung.filter(r => String(r.jenis_kelamin).toLowerCase() === 'perempuan' && b.fn(r._umur)).length);
    const ctx = document.getElementById('chartDemografiPg');
    if (!ctx) return;
    state.charts.demografiPg = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: buckets.map(b => b.label),
        datasets: [
          { label: 'Laki-laki', data: lk, backgroundColor: '#0093DD', borderRadius: 6 },
          { label: 'Perempuan', data: pr, backgroundColor: '#D90429', borderRadius: 6 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#F1F5F9' } }, x: { grid: { display: false } } }
      }
    });
  }

  function renderChartLamaKunjungan() {
    if (typeof Chart === 'undefined') return;
    const d = getDataForChart('lamaKunjungan');
    destroyChart('lamaKunjungan');
    const durBuckets = [
      { label: '< 1 jam', min: 1, max: 59 },
      { label: '1–2 jam', min: 60, max: 119 },
      { label: '2–4 jam', min: 120, max: 240 },
      { label: '> 4 jam', min: 241, max: 99999 }
    ];
    const ctx = document.getElementById('chartLamaKunjungan');
    if (!ctx) return;
    state.charts.lamaKunjungan = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: durBuckets.map(b => b.label),
        datasets: [{
          label: 'Jumlah Pengunjung',
          data: durBuckets.map(b => d.pengunjung.filter(r => r._durasi_menit >= b.min && r._durasi_menit <= b.max).length),
          backgroundColor: ['#F7941D', '#0093DD', '#7BC142', '#1E293B'],
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#F1F5F9' } }, x: { grid: { display: false } } }
      }
    });
  }

  function renderChartTujuanPg() {
    if (typeof Chart === 'undefined') return;
    const d = getDataForChart('tujuanPg');
    destroyChart('tujuanPg');
    const tujuanMap = {};
    d.pengunjung.forEach(r => {
      String(r.tujuan || '').split(';').map(s => s.trim()).filter(Boolean).forEach(t => {
        tujuanMap[t] = (tujuanMap[t] || 0) + 1;
      });
    });
    const tujuanEntries = Object.entries(tujuanMap).sort((a, b) => b[1] - a[1]);
    const ctx = document.getElementById('chartTujuanPg');
    if (!ctx) return;
    state.charts.tujuanPg = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: tujuanEntries.map(e => e[0].length > 26 ? e[0].slice(0, 24) + '…' : e[0]),
        datasets: [{ label: 'Jumlah Pengunjung', data: tujuanEntries.map(e => e[1]), backgroundColor: '#0093DD', borderRadius: 6 }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { left: 8, right: 8 } },
        plugins: { legend: { display: false } },
        scales: { x: { grid: { color: '#F1F5F9' }, ticks: { precision: 0 } }, y: { grid: { display: false }, ticks: { autoSkip: false } } }
      }
    });
  }

  function normalizeDomisili(val) {
    const raw = String(val || '').trim();
    if (!raw) return 'Tidak diisi';
    const clean = raw
      .toLowerCase()
      .replace(/[().,_/]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return 'Tidak diisi';
    if (/\btenga+h?\b/.test(clean) || /\bbenteng\b/.test(clean)) return 'Bengkulu Tengah';
    if (clean === 'bengkulu' || clean === 'kota bengkulu' || clean === 'bengkulu kota') return 'Kota Bengkulu';
    if (/\bbengkulu utara\b/.test(clean)) return 'Bengkulu Utara';
    if (/\bbengkulu selatan\b/.test(clean)) return 'Bengkulu Selatan';
    if (/\bseluma\b/.test(clean)) return 'Seluma';
    if (/\bkaur\b/.test(clean)) return 'Kaur';
    if (/\bkepahiang\b/.test(clean)) return 'Kepahiang';
    if (/\brejang lebong\b/.test(clean)) return 'Rejang Lebong';
    if (/\blebong\b/.test(clean)) return 'Lebong';
    if (/\bmukomuko\b/.test(clean)) return 'Mukomuko';
    return 'Luar Provinsi Bengkulu';
  }

  function renderChartDomisiliPg() {
    if (typeof Chart === 'undefined') return;
    const d = getDataForChart('domisiliPg');
    destroyChart('domisiliPg');
    const domMap = {};
    d.pengunjung.forEach(r => {
      const kab = normalizeDomisili(r.dom_kabupaten);
      domMap[kab] = (domMap[kab] || 0) + 1;
    });
    const domEntries = Object.entries(domMap).sort((a, b) => b[1] - a[1]).slice(0, 7);
    const ctx = document.getElementById('chartDomisiliPg');
    if (!ctx) return;
    state.charts.domisiliPg = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: domEntries.map(e => e[0]),
        datasets: [{ label: 'Pengunjung', data: domEntries.map(e => e[1]), backgroundColor: '#7BC142', borderRadius: 6 }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { left: 8, right: 8 } },
        plugins: { legend: { display: false } },
        scales: { x: { beginAtZero: true, grid: { color: '#F1F5F9' }, ticks: { precision: 0, stepSize: 10 } }, y: { grid: { display: false }, ticks: { autoSkip: false } } }
      }
    });
  }

  function shadeHex(hex, amt) {
    if (!hex || typeof hex !== 'string' || !hex.startsWith('#')) return '#475569';
    let num = parseInt(hex.slice(1), 16);
    if (Number.isNaN(num)) return '#475569';
    let r = Math.min(255, Math.max(0, (num >> 16) + amt));
    let g = Math.min(255, Math.max(0, ((num >> 8) & 0x00FF) + amt));
    let b = Math.min(255, Math.max(0, (num & 0x0000FF) + amt));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  const chart3dPlugin = {
    id: 'chart3dDepth',
    afterDatasetsDraw(chart) {
      const ctx = chart.ctx;
      const isHoriz = chart.options.indexAxis === 'y';
      const dx = 6, dy = -5;

      chart.data.datasets.forEach((ds, dsIdx) => {
        const meta = chart.getDatasetMeta(dsIdx);
        if (!meta || meta.hidden) return;

        if (meta.type === 'bar') {
          meta.data.forEach((bar, i) => {
            const rawColor = Array.isArray(ds.backgroundColor) ? ds.backgroundColor[i % ds.backgroundColor.length] : ds.backgroundColor;
            if (!rawColor || typeof rawColor !== 'string') return;
            const topColor = shadeHex(rawColor, 34);
            const sideColor = shadeHex(rawColor, -36);
            const p = bar.getProps(['x', 'y', 'base', 'width', 'height'], true);

            ctx.save();
            if (!isHoriz) {
              const x = p.x - p.width / 2;
              const y = Math.min(p.y, p.base);
              const h = Math.abs(p.base - p.y);
              if (h < 2) { ctx.restore(); return; }
              // Top 3D face
              ctx.fillStyle = topColor;
              ctx.beginPath();
              ctx.moveTo(x, y);
              ctx.lineTo(x + dx, y + dy);
              ctx.lineTo(x + p.width + dx, y + dy);
              ctx.lineTo(x + p.width, y);
              ctx.closePath();
              ctx.fill();
              // Right 3D face
              ctx.fillStyle = sideColor;
              ctx.beginPath();
              ctx.moveTo(x + p.width, y);
              ctx.lineTo(x + p.width + dx, y + dy);
              ctx.lineTo(x + p.width + dx, y + h + dy);
              ctx.lineTo(x + p.width, y + h);
              ctx.closePath();
              ctx.fill();
            } else {
              const x0 = Math.min(p.x, p.base);
              const w = Math.abs(p.x - p.base);
              const y = p.y - p.height / 2;
              if (w < 2) { ctx.restore(); return; }
              // Top 3D face
              ctx.fillStyle = topColor;
              ctx.beginPath();
              ctx.moveTo(x0, y);
              ctx.lineTo(x0 + dx, y + dy);
              ctx.lineTo(x0 + w + dx, y + dy);
              ctx.lineTo(x0 + w, y);
              ctx.closePath();
              ctx.fill();
              // Right 3D cap
              ctx.fillStyle = sideColor;
              ctx.beginPath();
              ctx.moveTo(x0 + w, y);
              ctx.lineTo(x0 + w + dx, y + dy);
              ctx.lineTo(x0 + w + dx, y + p.height + dy);
              ctx.lineTo(x0 + w, y + p.height);
              ctx.closePath();
              ctx.fill();
            }
            ctx.restore();
          });
        } else if (meta.type === 'doughnut' || meta.type === 'pie') {
          const depth = 10;
          meta.data.forEach((arc, i) => {
            const rawColor = Array.isArray(ds.backgroundColor) ? ds.backgroundColor[i % ds.backgroundColor.length] : ds.backgroundColor;
            const sideColor = shadeHex(rawColor, -42);
            const p = arc.getProps(['x', 'y', 'startAngle', 'endAngle', 'outerRadius', 'innerRadius'], true);
            if (p.endAngle - p.startAngle <= 0.001) return;
            ctx.save();
            ctx.globalCompositeOperation = 'destination-over';
            ctx.fillStyle = sideColor;
            for (let step = depth; step >= 1; step -= 2) {
              ctx.beginPath();
              ctx.arc(p.x, p.y + step, p.outerRadius, p.startAngle, p.endAngle);
              ctx.arc(p.x, p.y + step, p.innerRadius, p.endAngle, p.startAngle, true);
              ctx.closePath();
              ctx.fill();
            }
            ctx.restore();
          });
        }
      });
    }
  };

  function renderCharts() {
    if (typeof Chart === 'undefined') return;
    Chart.defaults.font.family = "'Inter', sans-serif";
    Chart.defaults.color = '#475569';
    if (!Chart.registry.plugins.get('chart3dDepth')) {
      Chart.register(chart3dPlugin);
    }
    renderChartUsahaHarian();
    renderChartJenisUsaha();
    renderChartProdukLokal();
    renderChartKepuasanPg();
    renderChartDemografiPg();
    renderChartLamaKunjungan();
    renderChartTujuanPg();
    renderChartDomisiliPg();
  }

  function svg3DBarChart(items, isCurrency) {
    if (!items.length) return '<p class="text-xs text-slate-400 py-8 text-center">Belum ada data pada tanggal ini.</p>';
    const maxVal = Math.max(1, ...items.map(i => i.value));
    const W = 340, H = 148, baseY = 124, maxH = 92;
    const step = W / items.length;
    const bw = Math.min(46, step * 0.56);
    const dx = 10, dy = 6;
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="w-full h-36" xmlns="http://www.w3.org/2000/svg">`;
    svg += `<line x1="8" y1="${baseY}" x2="${W - 8}" y2="${baseY}" stroke="#CBD5E1" stroke-width="1.5"/>`;
    items.forEach((it, idx) => {
      const h = Math.max(6, Math.round((it.value / maxVal) * maxH));
      const x = Math.round(idx * step + (step - bw - dx) / 2);
      const y = baseY - h;
      const valTxt = isCurrency ? formatCompactRp(it.value).replace('Rp ', '') : String(it.value);
      const lbl = it.label.length > 9 ? it.label.slice(0, 8) + '…' : it.label;
      svg += `<polygon points="${x+4},${baseY+3} ${x+bw+4},${baseY+3} ${x+bw+dx+4},${baseY-dy+3} ${x+dx+4},${baseY-dy+3}" fill="rgba(15,23,42,0.12)"/>`;
      svg += `<rect x="${x}" y="${y}" width="${bw}" height="${h}" fill="${it.front}" rx="2"/>`;
      svg += `<polygon points="${x+bw},${y} ${x+bw+dx},${y-dy} ${x+bw+dx},${baseY-dy} ${x+bw},${baseY}" fill="${it.side}"/>`;
      svg += `<polygon points="${x},${y} ${x+dx},${y-dy} ${x+bw+dx},${y-dy} ${x+bw},${y}" fill="${it.top}"/>`;
      svg += `<text x="${x + bw/2 + 3}" y="${y - dy - 4}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#0F172A">${valTxt}</text>`;
      svg += `<text x="${x + bw/2}" y="${baseY + 15}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#475569">${lbl}</text>`;
    });
    svg += '</svg>';
    return svg;
  }

  function svg3DPieChart(slices) {
    const total = slices.reduce((s, x) => s + x.value, 0);
    if (!total) return '<p class="text-xs text-slate-400 py-8 text-center">Belum ada data pada tanggal ini.</p>';
    const cx = 86, cy = 62, rx = 62, ry = 34, depth = 15;
    let svg = '<div class="flex items-center gap-3">';
    svg += '<svg viewBox="0 0 176 144" class="w-40 h-32 shrink-0" xmlns="http://www.w3.org/2000/svg">';
    svg += `<ellipse cx="${cx}" cy="${cy + depth + 4}" rx="${rx + 3}" ry="${ry + 3}" fill="rgba(15,23,42,0.14)"/>`;

    let startAngle = -Math.PI / 2;
    const computed = slices.filter(s => s.value > 0).map(s => {
      const ang = (s.value / total) * Math.PI * 2;
      const endAngle = startAngle + ang;
      const item = { ...s, a0: startAngle, a1: endAngle };
      startAngle = endAngle;
      return item;
    });

    computed.forEach(s => {
      const x0 = cx + rx * Math.cos(s.a0), y0 = cy + ry * Math.sin(s.a0);
      const x1 = cx + rx * Math.cos(s.a1), y1 = cy + ry * Math.sin(s.a1);
      const large = (s.a1 - s.a0) > Math.PI ? 1 : 0;
      const sidePath = `M ${x0} ${y0} A ${rx} ${ry} 0 ${large} 1 ${x1} ${y1} L ${x1} ${y1 + depth} A ${rx} ${ry} 0 ${large} 0 ${x0} ${y0 + depth} Z`;
      svg += `<path d="${sidePath}" fill="${s.side}"/>`;
    });

    computed.forEach(s => {
      const x0 = cx + rx * Math.cos(s.a0), y0 = cy + ry * Math.sin(s.a0);
      const x1 = cx + rx * Math.cos(s.a1), y1 = cy + ry * Math.sin(s.a1);
      const large = (s.a1 - s.a0) > Math.PI ? 1 : 0;
      const topPath = (computed.length === 1)
        ? `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx - rx} ${cy} Z`
        : `M ${cx} ${cy} L ${x0} ${y0} A ${rx} ${ry} 0 ${large} 1 ${x1} ${y1} Z`;
      svg += `<path d="${topPath}" fill="${s.top}" stroke="#FFFFFF" stroke-width="1.2"/>`;
    });
    svg += '</svg>';

    svg += '<div class="space-y-1.5 text-[11px] flex-1 min-w-0">';
    slices.forEach(s => {
      const pct = Math.round((s.value / total) * 100);
      svg += `<div class="flex items-center justify-between gap-1.5">
        <span class="flex items-center gap-1.5 truncate"><span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${s.top}"></span><span class="truncate text-slate-700 font-medium">${s.label}</span></span>
        <span class="font-bold text-slate-900 tabular-nums shrink-0">${pct}%</span>
      </div>`;
    });
    svg += '</div></div>';
    return svg;
  }

  function renderInfografis(d) {
    const periodeText = state.dateFilter === 'ALL'
      ? 'Periode Data: Semua Hari Kegiatan (1–10 Desember 2026)'
      : `Periode Data: ${formatIndoDate(state.dateFilter)}`;
    setText('infoPeriodeLabel', periodeText);

    const totalPendapatan = d.karakteristik.reduce((s, r) => s + r._pendapatan, 0);
    const totalPengeluaran = d.karakteristik.reduce((s, r) => s + r._pengeluaran, 0);
    const totalTrx = d.karakteristik.reduce((s, r) => s + r._trx, 0);
    const avgPend = d.karakteristik.length ? totalPendapatan / d.karakteristik.length : 0;

    const totalLokal = d.pengunjung.reduce((s, r) => s + r._nilai_lokal, 0);
    const beliLokalCount = d.pengunjung.filter(r => String(r.beli_produk_lokal).toLowerCase() === 'ya').length;
    const lokalPct = d.pengunjung.length ? Math.round((beliLokalCount / d.pengunjung.length) * 100) : 0;
    const puasCount = d.pengunjung.filter(r => ['sangat puas', 'puas'].includes(String(r.kepuasan).toLowerCase())).length;
    const ikpPct = d.pengunjung.length ? Math.round((puasCount / d.pengunjung.length) * 100) : 0;

    setText('infoPendapatan', formatCompactRp(totalPendapatan));
    setText('infoPendapatanSub', `Rata-rata ${formatCompactRp(avgPend)}/laporan`);
    setText('infoPengeluaran', formatCompactRp(totalPengeluaran));
    setText('infoTransaksiSub', `${totalTrx.toLocaleString('id-ID')} transaksi tercatat`);
    setText('infoNilaiLokal', formatCompactRp(totalLokal));
    setText('infoBeliLokal', `${lokalPct}% (${beliLokalCount} orang) beli lokal`);
    setText('infoIkp', `${ikpPct}% Puas`);
    setText('infoIkpDetail', `${d.pengunjung.length} pengunjung · ${puasCount} puas`);

    const setHtml = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
    const palette3d = [
      { front: '#D90429', top: '#FF4D6D', side: '#9E0B23' },
      { front: '#0093DD', top: '#38BDF8', side: '#0369A1' },
      { front: '#F7941D', top: '#FBBF24', side: '#B45309' },
      { front: '#7BC142', top: '#A3E635', side: '#4D7C0F' },
      { front: '#1E293B', top: '#475569', side: '#0F172A' }
    ];

    // 1. Menara Pendapatan per Hari
    const allClean = getCleanData('ALL');
    const datesToShow = state.dateFilter === 'ALL' ? EVENT_DATES_DEC.slice(0, 6) : [state.dateFilter];
    const pendItems = datesToShow.map((dt, i) => ({
      label: formatIndoDate(dt).replace(' 2026', ''),
      value: allClean.karakteristik.filter(r => r.tanggal === dt).reduce((s, r) => s + r._pendapatan, 0),
      ...palette3d[i % palette3d.length]
    })).filter(x => x.value > 0);
    const el1 = document.getElementById('infoDimPendapatan');
    if (el1) el1.innerHTML = svg3DBarChart(pendItems, true);
    if (pendItems.length) {
      const topPend = [...pendItems].sort((a, b) => b.value - a.value)[0];
      setHtml('infoInsightPendapatan', `Puncak pendapatan harian tercatat pada <strong>${topPend.label} (${formatCompactRp(topPend.value)})</strong> dari ${d.karakteristik.length} laporan usaha.`);
    } else {
      setHtml('infoInsightPendapatan', 'Belum ada catatan pendapatan harian pada tanggal terpilih.');
    }

    // 2. Silinder Jenis Usaha
    const juMap = {};
    d.identitas.forEach(r => {
      String(r.jenis_usaha_rinci || r.jenis_usaha || 'Lainnya').split(';').map(s => s.trim()).filter(Boolean).forEach(j => {
        juMap[j] = (juMap[j] || 0) + 1;
      });
    });
    const juEnt = Object.entries(juMap).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const el2 = document.getElementById('infoDimJenisUsaha');
    if (el2) el2.innerHTML = svg3DPieChart(juEnt.map((e, i) => ({ label: e[0], value: e[1], top: palette3d[i].top, side: palette3d[i].side })));
    if (juEnt.length) {
      const juTotal = juEnt.reduce((s, e) => s + e[1], 0);
      const topJuPct = Math.round((juEnt[0][1] / Math.max(1, juTotal)) * 100);
      setHtml('infoInsightJenisUsaha', `Kategori paling dominan adalah <strong>${juEnt[0][0]} (${topJuPct}%)</strong> dari total ${d.identitas.length} pelaku UMKM terdaftar.`);
    } else {
      setHtml('infoInsightJenisUsaha', 'Belum ada data kategori usaha pada tanggal terpilih.');
    }

    // 3. Silinder Kepuasan
    const ikpMap = { 'Sangat puas': 0, 'Puas': 0, 'Kurang puas': 0, 'Tidak puas': 0 };
    d.pengunjung.forEach(r => {
      const k = String(r.kepuasan || '').toLowerCase();
      if (k === 'sangat puas') ikpMap['Sangat puas']++;
      else if (k === 'puas') ikpMap['Puas']++;
      else if (k === 'kurang puas') ikpMap['Kurang puas']++;
      else if (k === 'tidak puas') ikpMap['Tidak puas']++;
    });
    const el3 = document.getElementById('infoDimKepuasan');
    if (el3) el3.innerHTML = svg3DPieChart([
      { label: 'Sangat puas', value: ikpMap['Sangat puas'], top: '#7BC142', side: '#4D7C0F' },
      { label: 'Puas', value: ikpMap['Puas'], top: '#0093DD', side: '#0369A1' },
      { label: 'Kurang puas', value: ikpMap['Kurang puas'], top: '#F7941D', side: '#B45309' },
      { label: 'Tidak puas', value: ikpMap['Tidak puas'], top: '#D90429', side: '#9E0B23' }
    ]);
    const sangatPct = d.pengunjung.length ? Math.round((ikpMap['Sangat puas'] / d.pengunjung.length) * 100) : 0;
    setHtml('infoInsightKepuasan', d.pengunjung.length
      ? `<strong>${ikpPct}%</strong> pengunjung puas terhadap bazar (${sangatPct}% menyatakan Sangat Puas).`
      : 'Belum ada penilaian kepuasan pengunjung pada tanggal terpilih.');

    // 4. Pilar Kelompok Umur
    const ageBuckets = [
      { label: '<20 th', fn: u => u > 0 && u < 20 },
      { label: '20-29', fn: u => u >= 20 && u <= 29 },
      { label: '30-39', fn: u => u >= 30 && u <= 39 },
      { label: '40-49', fn: u => u >= 40 && u <= 49 },
      { label: '50+ th', fn: u => u >= 50 }
    ];
    const ageItems = ageBuckets.map((b, i) => ({
      label: b.label,
      value: d.pengunjung.filter(r => b.fn(r._umur)).length,
      ...palette3d[i % palette3d.length]
    }));
    const el4 = document.getElementById('infoDimUmur');
    if (el4) el4.innerHTML = svg3DBarChart(ageItems, false);
    const topAge = [...ageItems].sort((a, b) => b.value - a.value)[0];
    setHtml('infoInsightUmur', d.pengunjung.length && topAge
      ? `Pengunjung terbanyak berada pada kelompok usia produktif <strong>${topAge.label} tahun (${topAge.value} orang)</strong>.`
      : 'Belum ada data demografi umur pada tanggal terpilih.');

    // 5. Pilar Lama Kunjungan
    const durBuckets = [
      { label: '<1 jam', min: 1, max: 59 },
      { label: '1-2 jam', min: 60, max: 119 },
      { label: '2-4 jam', min: 120, max: 240 },
      { label: '>4 jam', min: 241, max: 99999 }
    ];
    const durItems = durBuckets.map((b, i) => ({
      label: b.label,
      value: d.pengunjung.filter(r => r._durasi_menit >= b.min && r._durasi_menit <= b.max).length,
      ...palette3d[(i + 1) % palette3d.length]
    }));
    const el5 = document.getElementById('infoDimDurasi');
    if (el5) el5.innerHTML = svg3DBarChart(durItems, false);
    const durValid = d.pengunjung.filter(r => r._durasi_menit > 0);
    const avgDur = durValid.length ? Math.round(durValid.reduce((s, r) => s + r._durasi_menit, 0) / durValid.length) : 0;
    const topDur = [...durItems].sort((a, b) => b.value - a.value)[0];
    setHtml('infoInsightDurasi', durValid.length && topDur
      ? `Rata-rata lama kunjungan <strong>${Math.floor(avgDur / 60)}j ${avgDur % 60}m</strong>; mayoritas bertahan <strong>${topDur.label}</strong>.`
      : 'Belum ada data lama kunjungan pada tanggal terpilih.');

    // 6. Domisili & Tujuan
    const topEntries = (arr, fn, n) => {
      const m = {};
      arr.forEach(x => { const k = fn(x); if (k) m[k] = (m[k] || 0) + 1; });
      return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);
    };
    const topDom = topEntries(d.pengunjung, r => String(r.dom_kabupaten || '').trim(), 2);
    const tMap = {};
    d.pengunjung.forEach(r => String(r.tujuan || '').split(';').map(s => s.trim()).filter(Boolean).forEach(t => { tMap[t] = (tMap[t] || 0) + 1; }));
    const topTujuan = Object.entries(tMap).sort((a, b) => b[1] - a[1]).slice(0, 2);
    const maxV = Math.max(1, d.pengunjung.length);
    const renderBar = (prefix, pair, grad) => pair.map(([lbl, cnt]) => {
      const pct = Math.round((cnt / maxV) * 100);
      return `<div>
        <div class="flex justify-between font-semibold text-slate-800 mb-0.5">
          <span class="truncate pr-2">${prefix}: ${lbl}</span>
          <span class="tabular-nums text-slate-900">${cnt} (${pct}%)</span>
        </div>
        <div class="bar-3d-track"><div class="bar-3d-fill" style="width:${pct}%;background:${grad}"></div></div>
      </div>`;
    }).join('');

    const el6 = document.getElementById('infoDimDomTujuan');
    if (el6) {
      el6.innerHTML = d.pengunjung.length
        ? renderBar('Domisili', topDom, 'linear-gradient(90deg,#4D7C0F,#7BC142)') +
          renderBar('Tujuan', topTujuan, 'linear-gradient(90deg,#0369A1,#0093DD)')
        : '<p class="text-xs text-slate-400 py-8 text-center">Belum ada data pengunjung pada tanggal ini.</p>';
    }
    if (topDom.length && topTujuan.length) {
      const domPct = Math.round((topDom[0][1] / maxV) * 100);
      setHtml('infoInsightDomTujuan', `<strong>${domPct}%</strong> pengunjung dari <strong>${topDom[0][0]}</strong>; tujuan utama <strong>${topTujuan[0][0]}</strong>.`);
    } else {
      setHtml('infoInsightDomTujuan', 'Belum ada data domisili & tujuan pada tanggal terpilih.');
    }
  }

  function renderAll() {
    const d = getCleanData();
    populateAllDateControls(d.allDates);
    renderKPIs(d);
    renderCharts();
    renderInfografis(d);

    const statusDot = document.getElementById('syncStatusDot');
    const statusText = document.getElementById('syncStatusText');
    if (state.sourceMode === 'live') {
      if (statusDot) statusDot.className = 'pulse-dot bg-emerald-500';
      if (statusText) statusText.textContent = 'Live Apps Script';
    } else {
      if (statusDot) statusDot.className = 'pulse-dot bg-amber-500';
      if (statusText) statusText.textContent = 'Data Snapshot Lokal';
    }
  }

  async function fetchLiveData(silent) {
    const url = (state.appsScriptUrl || '').trim();
    if (!url || !url.startsWith('https://')) {
      if (!silent) showToast('Masukkan URL Apps Script (https://...) di Pengaturan Live terlebih dahulu.', 'error');
      return;
    }
    try {
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(`${url}${sep}action=dashboard&t=${Date.now()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!json || !json.sheets) throw new Error('Format JSON tidak valid (pastikan Kode.gs terbaru aktif)');
      state.raw = json;
      state.sourceMode = 'live';
      renderAll();
      if (!silent) showToast('Data berhasil disinkronkan dari Google Spreadsheet.');
    } catch (err) {
      if (!silent) showToast('Gagal memuat data live: ' + err.message, 'error');
    }
  }

  function setupAutoRefresh() {
    if (state.autoTimer) {
      clearInterval(state.autoTimer);
      state.autoTimer = null;
    }
    if (state.autoRefresh && state.appsScriptUrl) {
      state.autoTimer = setInterval(() => fetchLiveData(true), 60000);
    }
  }

  function init() {
    state.raw = window.FALLBACK_SURVEY_DATA || { sheets: { Identitas_Usaha: [], Karakteristik_Usaha: [], Pengunjung: [] } };
    state.appsScriptUrl = safeStorageGet(STORAGE_KEY_URL, (window.CONFIG && window.CONFIG.APPS_SCRIPT_URL) || 'https://script.google.com/macros/s/AKfycbz5Qn9VFeNqgjKBu6V9aWZSZTwMi4_qR9wDlgDdw8G06eWkRFIkFLo4cMoRYd45Gsqxow/exec') || 'https://script.google.com/macros/s/AKfycbz5Qn9VFeNqgjKBu6V9aWZSZTwMi4_qR9wDlgDdw8G06eWkRFIkFLo4cMoRYd45Gsqxow/exec';
    state.autoRefresh = safeStorageGet(STORAGE_KEY_AUTO, 'true') === 'true';

    document.getElementById('infoDateSelect')?.addEventListener('change', e => {
      state.dateFilter = e.target.value;
      Object.keys(state.chartDates).forEach(k => { state.chartDates[k] = state.dateFilter; });
      renderAll();
    });

    document.getElementById('dateFilter')?.addEventListener('change', e => {
      state.dateFilter = e.target.value;
      Object.keys(state.chartDates).forEach(k => { state.chartDates[k] = state.dateFilter; });
      renderAll();
    });

    document.querySelectorAll('[data-chart-date]').forEach(sel => {
      sel.addEventListener('change', e => {
        const key = sel.getAttribute('data-chart-date');
        state.chartDates[key] = e.target.value;
        const mapFn = {
          usahaHarian: renderChartUsahaHarian,
          jenisUsaha: renderChartJenisUsaha,
          produkLokal: renderChartProdukLokal,
          kepuasanPg: renderChartKepuasanPg,
          demografiPg: renderChartDemografiPg,
          lamaKunjungan: renderChartLamaKunjungan,
          tujuanPg: renderChartTujuanPg,
          domisiliPg: renderChartDomisiliPg
        };
        if (mapFn[key]) mapFn[key]();
      });
    });

    document.getElementById('refreshBtn')?.addEventListener('click', () => fetchLiveData(false));

    document.querySelectorAll('[data-view-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.viewMode = btn.getAttribute('data-view-mode');
        document.querySelectorAll('[data-view-mode]').forEach(b => {
          const active = b.getAttribute('data-view-mode') === state.viewMode;
          b.className = active
            ? 'px-3 py-1 rounded-md bg-[#D90429] text-white shadow-sm transition'
            : 'px-3 py-1 rounded-md text-slate-700 hover:text-slate-900 transition';
        });
        const dv = document.getElementById('dashboardView');
        const iv = document.getElementById('infografisView');
        const pbtn = document.getElementById('printInfografisBtn');
        if (dv && iv) {
          dv.classList.toggle('hidden', state.viewMode !== 'dashboard');
          iv.classList.toggle('hidden', state.viewMode !== 'infografis');
        }
        if (pbtn) pbtn.classList.toggle('hidden', state.viewMode !== 'infografis');
        if (state.viewMode === 'dashboard') renderCharts();
        else renderInfografis(getCleanData());
      });
    });

    document.getElementById('printInfografisBtn')?.addEventListener('click', async () => {
      const target = document.querySelector('#infografisView .infografis-canvas');
      const dateTag = state.dateFilter === 'ALL' ? 'semua-hari' : state.dateFilter;
      if (target) {
        showToast('Menyiapkan unduhan Infografis A4...');
        const exportStyleCss = `
          .export-a4-root { width: 1122px !important; max-width: 1122px !important; height: 794px !important; max-height: 794px !important; border-radius: 0 !important; border: none !important; box-shadow: none !important; display: flex !important; flex-direction: column !important; justify-content: space-between !important; margin: 0 !important; overflow: hidden !important; background: linear-gradient(180deg, #DDEEF7 0%, #C6E2D4 22%, #112A3E 48%, #0A1929 100%) !important; }
          .export-a4-root .no-print { display: none !important; }
          .export-a4-root > .h-3\.5 { height: 6px !important; flex-shrink: 0 !important; }
          .export-a4-root img.w-full { height: 122px !important; object-fit: cover !important; object-position: center !important; }
          .export-a4-root .sm\:p-6 { padding: 8px 16px !important; }
          .export-a4-root h2 { font-size: 19px !important; line-height: 1.15 !important; }
          .export-a4-root .info-narrative-wrap { padding-top: 4px !important; padding-bottom: 2px !important; }
          .export-a4-root .info-narrative-wrap > div { padding: 5px 10px !important; flex-direction: row !important; align-items: center !important; gap: 10px !important; }
          .export-a4-root .info-narrative-wrap p { font-size: 9px !important; line-height: 1.25 !important; }
          .export-a4-root .info-print-grid-5 { grid-template-columns: repeat(5, minmax(0, 1fr)) !important; gap: 6px !important; }
          .export-a4-root .info-print-grid-4 { grid-template-columns: repeat(4, minmax(0, 1fr)) !important; gap: 8px !important; }
          .export-a4-root .info-print-grid-3 { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 8px !important; }
          .export-a4-root .infografis-step { padding: 4px 7px !important; font-size: 8.5px !important; line-height: 1.2 !important; }
          .export-a4-root .kpi-3d-pedestal { padding: 5px 9px !important; transform: none !important; border-bottom-width: 3px !important; }
          .export-a4-root .kpi-3d-pedestal p { margin-top: 1px !important; font-size: 9px !important; }
          .export-a4-root .kpi-3d-pedestal .text-lg { font-size: 14px !important; line-height: 1.15 !important; }
          .export-a4-root .card-3d-panel { padding: 6px 9px !important; border-bottom-width: 3px !important; }
          .export-a4-root .card-3d-panel h3 { font-size: 10px !important; margin-bottom: 2px !important; }
          .export-a4-root .card-3d-panel svg.h-36 { height: 88px !important; }
          .export-a4-root .card-3d-panel svg.h-32 { height: 82px !important; }
          .export-a4-root .info-insight-note { font-size: 8.5px !important; padding: 3px 6px !important; margin-top: 3px !important; line-height: 1.2 !important; }
          .export-a4-root .info-grand-design > div { padding: 4px 8px !important; }
          .export-a4-root .info-grand-design p { font-size: 8.5px !important; line-height: 1.2 !important; }
          .export-a4-root .bar-3d-track { height: 10px !important; margin-top: 2px !important; }
          .export-a4-root .space-y-3 > :not([hidden]) ~ :not([hidden]) { margin-top: 5px !important; }
          .export-a4-root .px-5 { padding-left: 12px !important; padding-right: 12px !important; }
          .export-a4-root .py-2\.5, .export-a4-root .pt-2\.5, .export-a4-root .pb-1\.5, .export-a4-root .py-1\.5 { padding-top: 3px !important; padding-bottom: 3px !important; }
        `;
        let host = null;
        try {
          let dataUrl = '';
          if (window.htmlToImage && typeof window.htmlToImage.toPng === 'function') {
            host = document.createElement('div');
            host.style.cssText = 'position:fixed;left:-99999px;top:0;width:1122px;height:794px;overflow:hidden;z-index:-1;pointer-events:none;';
            const st = document.createElement('style');
            st.textContent = exportStyleCss;
            host.appendChild(st);
            const clone = target.cloneNode(true);
            clone.classList.add('export-a4-root');
            host.appendChild(clone);
            document.body.appendChild(host);
            await new Promise(r => setTimeout(r, 80));
            dataUrl = await window.htmlToImage.toPng(clone, {
              width: 1122,
              height: 794,
              pixelRatio: 2,
              backgroundColor: '#0A1929',
              skipFonts: true
            });
          }
          if (!dataUrl && typeof window.html2canvas === 'function') {
            const canvas = await window.html2canvas(target, {
              scale: 2,
              useCORS: true,
              backgroundColor: '#0A1929',
              width: 1122,
              height: 794,
              windowWidth: 1280,
              onclone: (clonedDoc) => {
                const style = clonedDoc.createElement('style');
                style.textContent = exportStyleCss + `
                  #infografisView { display: block !important; width: 1122px !important; height: 794px !important; margin: 0 !important; padding: 0 !important; }
                  #infografisView .infografis-canvas { width: 1122px !important; max-width: 1122px !important; height: 794px !important; border-radius: 0 !important; border: none !important; box-shadow: none !important; display: flex !important; flex-direction: column !important; justify-content: space-between !important; margin: 0 !important; overflow: hidden !important; }
                  #infografisView .no-print { display: none !important; }
                  #infografisView .max-w-3xl { backdrop-filter: none !important; max-width: 100% !important; padding: 6px 12px !important; }
                  #infografisView .infografis-step span { display: inline-block !important; line-height: 1.1 !important; padding: 1px 6px 5px !important; }
                  #infografisView .truncate, #infografisView span, #infografisView p { overflow: visible !important; text-overflow: clip !important; }
                  #infografisView #infoDimDomTujuan > div { margin-bottom: 6px !important; }
                  #infografisView #infoDimDomTujuan .bar-3d-track { margin-top: 5px !important; }
                `;
                clonedDoc.head.appendChild(style);
                const heroImg = clonedDoc.querySelector('#infografisView img.w-full');
                if (heroImg && heroImg.parentElement) {
                  const bgDiv = clonedDoc.createElement('div');
                  bgDiv.style.cssText = `width:100%;height:122px;background-image:url("${heroImg.src}");background-size:cover;background-position:center center;`;
                  heroImg.parentElement.replaceChild(bgDiv, heroImg);
                }
              }
            });
            dataUrl = canvas.toDataURL('image/png');
          }
          if (dataUrl) {
            const link = document.createElement('a');
            link.download = `infografis-gebyar-${dateTag}.png`;
            link.href = dataUrl;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            showToast('Infografis A4 berhasil diunduh (PNG resolusi tinggi).');
          }
        } catch (err) {
          showToast('Mengalihkan ke cetak browser...', 'error');
        } finally {
          if (host && host.parentElement) host.parentElement.removeChild(host);
        }
      }
      try {
        let ps = document.getElementById('forceLandscapePageStyle');
        if (!ps) {
          ps = document.createElement('style');
          ps.id = 'forceLandscapePageStyle';
          ps.textContent = '@page { size: A4 landscape; margin: 0mm; }';
          document.head.appendChild(ps);
        }
        window.print();
      } catch (_) {}
    });

    const modal = document.getElementById('syncModal');
    const urlInput = document.getElementById('appsScriptInput');
    const autoCheck = document.getElementById('autoRefreshCheck');

    document.getElementById('openSyncModalBtn')?.addEventListener('click', () => {
      if (urlInput) urlInput.value = state.appsScriptUrl;
      if (autoCheck) autoCheck.checked = state.autoRefresh;
      modal?.classList.remove('hidden');
    });

    document.getElementById('closeSyncModalBtn')?.addEventListener('click', () => modal?.classList.add('hidden'));
    document.getElementById('saveSyncModalBtn')?.addEventListener('click', () => {
      state.appsScriptUrl = (urlInput?.value || '').trim();
      state.autoRefresh = Boolean(autoCheck?.checked);
      safeStorageSet(STORAGE_KEY_URL, state.appsScriptUrl);
      safeStorageSet(STORAGE_KEY_AUTO, String(state.autoRefresh));
      modal?.classList.add('hidden');
      setupAutoRefresh();
      if (state.appsScriptUrl) {
        fetchLiveData(false);
      } else {
        state.sourceMode = 'fallback';
        renderAll();
      }
    });

    renderAll();
    if (state.appsScriptUrl && state.appsScriptUrl.startsWith('https://')) {
      fetchLiveData(true);
      setupAutoRefresh();
    }
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  window.addEventListener('DOMContentLoaded', init);
})();
