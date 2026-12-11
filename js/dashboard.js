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

  function getTodayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getActiveEventDates(rawDates) {
    const today = getTodayIso();
    const fromEvent = EVENT_DATES_DEC.filter(dt => dt <= today);
    const fromData = (rawDates || []).filter(dt => /^\d{4}-\d{2}-\d{2}$/.test(dt) && dt <= today);
    const merged = Array.from(new Set([...fromEvent, ...fromData])).sort();
    return merged.length ? merged : [EVENT_DATES_DEC[0]];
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

    const todayIso = getTodayIso();
    const matchDate = (r) => {
      const t = String(r.tanggal || '');
      return targetDate === 'ALL' ? (!t || t <= todayIso) : t === targetDate;
    };

    const identitas = idValidAll.filter(matchDate);
    const karakteristik = krValidAll.filter(matchDate).map(r => ({
      ...r,
      _pendapatan: parseRp(r.pendapatan_harian),
      _pengeluaran: parseRp(r.pengeluaran_harian),
      _omzet: parseRp(r.omzet_harian) || (parseRp(r.pendapatan_harian) + parseRp(r.pengeluaran_harian)),
      _trx: parseNum(r.jumlah_transaksi)
    }));

    const pengunjung = pgValidAll.filter(matchDate).map(r => {
      const jam = parseNum(r.lama_jam);
      const menit = parseNum(r.lama_menit);
      return {
        ...r,
        _umur: parseNum(r.umur),
        _durasi_menit: (jam * 60) + menit,
        _nilai_lokal: parseRp(r.nilai_produk_lokal),
        _pg_total: parseRp(r.pg_total) || (parseRp(r.pg_makan_minum) + parseRp(r.pg_belanja) + parseRp(r.pg_transport) + parseRp(r.pg_parkir) + parseRp(r.pg_lainnya)) || parseRp(r.nilai_produk_lokal)
      };
    });

    // estimasi seluruh bazar (laporan + taksiran tim); pendapatan = omzet − pengeluaran, boleh negatif
    const esAll = sheets.Karakteristik_Usaha_Estimasi || [];
    const estimasi = esAll.filter(matchDate).map(r => {
      const o = parseRp(r.omzet_harian), e = parseRp(r.pengeluaran_harian);
      return { ...r, _omzet: o, _pengeluaran: e, _pendapatan: o - e, _trx: parseNum(r.jumlah_transaksi),
        _aktual: String(r.status_data || '').trim().toLowerCase().indexOf('aktual') === 0, _aktif: Number(r.aktif) === 1 };
    });
    const esTgl = Array.from(new Set(esAll.map(r => String(r.tanggal || '')).filter(Boolean))).sort();

    const allDates = getActiveEventDates([
      ...idValidAll.map(r => String(r.tanggal || '')).filter(Boolean),
      ...krValidAll.map(r => String(r.tanggal || '')).filter(Boolean),
      ...pgValidAll.map(r => String(r.tanggal || '')).filter(Boolean)
    ]);

    return { identitas, karakteristik, pengunjung, testFilteredCount, allDates, identitasSemua: idValidAll.length, identitasAll: idValidAll, targetDate, estimasi, esTgl };
  }

  function getDataForChart(chartKey) {
    const effDate = state.chartDates[chartKey] || state.dateFilter;
    return getCleanData(effDate);
  }

  function populateAllDateControls(allDates) {
    const activeDates = getActiveEventDates(allDates);
    const lastDateLabel = activeDates.length ? formatIndoDate(activeDates[activeDates.length - 1]) : '';
    const allLabel = 'Semua Tanggal';

    const mainSel = document.getElementById('dateFilter');
    if (mainSel) {
      mainSel.innerHTML = `<option value="ALL">${allLabel}</option>`;
      activeDates.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = formatIndoDate(d);
        mainSel.appendChild(opt);
      });
      mainSel.value = activeDates.includes(state.dateFilter) ? state.dateFilter : 'ALL';
    }


    const infoSel = document.getElementById('infoDateSelect');
    if (infoSel) {
      infoSel.innerHTML = `<option value="ALL">${allLabel}</option>`;
      activeDates.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = formatIndoDate(d);
        infoSel.appendChild(opt);
      });
      infoSel.value = (state.dateFilter === 'ALL' || activeDates.includes(state.dateFilter)) ? state.dateFilter : 'ALL';
    }

    document.querySelectorAll('[data-chart-date]').forEach(sel => {
      const key = sel.getAttribute('data-chart-date');
      const cur = state.chartDates[key] || 'ALL';
      sel.innerHTML = `<option value="ALL">${allLabel}</option>`;
      activeDates.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = formatIndoDate(d);
        sel.appendChild(opt);
      });
      sel.value = (cur === 'ALL' || activeDates.includes(cur)) ? cur : 'ALL';
    });
  }

  function medianOf(arr) {
    const a = arr.filter(v => Number.isFinite(v)).sort((x, y) => x - y);
    if (!a.length) return 0;
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  function periodeEstimasi(esTgl) {
    if (!esTgl || !esTgl.length) return '';
    const a = esTgl[0], b = esTgl[esTgl.length - 1];
    return a === b ? formatIndoDate(a) : `${parseInt(a.slice(8), 10)}–${formatIndoDate(b)}`;
  }

  function renderKPIs(d) {
    const K = d.karakteristik;
    const E = d.estimasi || [];
    const pakaiE = E.length > 0;
    const src = pakaiE ? E : K;
    const sum = (arr, k) => arr.reduce((s, r) => s + (r[k] || 0), 0);
    const omzet = sum(src, '_omzet');
    const biaya = sum(src, '_pengeluaran');
    const untung = pakaiE ? omzet - biaya : sum(src, '_pendapatan');
    const totalTrx = sum(src, '_trx');
    const n = K.length;
    const pedagang = new Set(K.map(r => r.usaha_key || r.id)).size;
    const pctBiaya = omzet ? Math.round(biaya / omzet * 100) : 0;
    const pctUntung = omzet ? (Math.abs(omzet - biaya - untung) <= omzet * 0.01 ? 100 - pctBiaya : Math.round(untung / omzet * 100)) : 0;

    document.getElementById('kpiBadge')?.classList.toggle('hidden', !pakaiE);
    setText('kpiOmzetLabel', pakaiE ? 'Estimasi omzet (uang masuk dari penjualan)' : 'Omzet (uang masuk dari penjualan)');
    setText('kpiPengeluaranLabel', pakaiE ? 'Estimasi biaya usaha (pengeluaran)' : 'Biaya usaha (pengeluaran)');
    setText('kpiPendapatanLabel', pakaiE ? 'Estimasi pendapatan (omzet − biaya)' : 'Pendapatan bersih (untung)');
    setText('kpiTransaksiLabel', pakaiE ? 'Estimasi jumlah transaksi' : 'Jumlah transaksi');

    if (pakaiE) {
      const tercatat = sum(E.filter(r => r._aktual), '_omzet');
      const pctLapor = persen(tercatat, omzet);
      const nUsaha = new Set(E.map(r => r.usaha_key)).size;
      setText('kpiScope', d.targetDate === 'ALL'
        ? `Estimasi seluruh bazar ${periodeEstimasi(d.esTgl)} (${nUsaha} pedagang setiap hari): laporan pedagang + taksiran untuk hari tanpa laporan`
        : `Estimasi tanggal ${formatIndoDate(d.targetDate)}: laporan pedagang + taksiran untuk pedagang yang tidak melapor`);
      setText('kpiOmzet', formatCompactRp(omzet));
      setText('kpiOmzetSub', `Dari laporan langsung ${formatCompactRp(tercatat)} (${pctLapor}%); sisanya taksiran`);
      setText('kpiPengeluaran', formatCompactRp(biaya));
      setText('kpiPengeluaranSub', `Upah, bahan baku, sewa, listrik, dll · ${pctBiaya}% dari omzet`);
      setText('kpiPendapatan', formatCompactRp(untung));
      setText('kpiPendapatanSub', `Sisa omzet setelah dikurangi biaya · ${pctUntung}% dari omzet`);
      const rumus = document.getElementById('kpiRumus');
      if (rumus) {
        rumus.innerHTML = `<strong>Cara membaca:</strong> Estimasi omzet <strong>${formatCompactRp(omzet)}</strong> = Biaya <strong>${formatCompactRp(biaya)}</strong> + Pendapatan <strong>${formatCompactRp(untung)}</strong>. ` +
          `Artinya, dari setiap <strong>Rp 100 ribu</strong> hasil penjualan, sekitar <strong>Rp ${pctUntung} ribu</strong> menjadi pendapatan pedagang.` +
          `<span class="block mt-1 text-xs text-slate-500">Hanya <strong>${formatCompactRp(tercatat)} (${pctLapor}%)</strong> berasal langsung dari laporan pedagang. Sisanya ditaksir dari kebiasaan omzet tiap pedagang di hari lain (atau pedagang sejenis), dengan penyesuaian untuk hari ramai. Ini <strong>estimasi</strong>, bukan hasil pencacahan lengkap.</span>`;
      }
      setText('kpiTransaksi', totalTrx.toLocaleString('id-ID'));
      setText('kpiTransaksiSub', `Tercatat dari laporan ${sum(E.filter(r => r._aktual), '_trx').toLocaleString('id-ID')} transaksi; sisanya taksiran`);
    } else {
      setText('kpiScope', d.targetDate === 'ALL'
        ? 'Jumlah seluruh hari bazar (gabungan semua laporan, bukan angka satu hari)'
        : `Tanggal ${formatIndoDate(d.targetDate)} (dari laporan pedagang; belum ada estimasi untuk tanggal ini)`);
      setText('kpiOmzet', formatCompactRp(omzet));
      setText('kpiOmzetSub', n ? `Umumnya ${formatCompactRp(medianOf(K.map(r => r._omzet)))} per pedagang per hari` : 'Belum ada laporan');
      setText('kpiPengeluaran', formatCompactRp(biaya));
      setText('kpiPengeluaranSub', n ? `Upah, bahan baku, sewa, listrik, dll · ${pctBiaya}% dari omzet` : 'Belum ada laporan');
      setText('kpiPendapatan', formatCompactRp(untung));
      setText('kpiPendapatanSub', n ? `Sisa omzet setelah dikurangi biaya · ${pctUntung}% dari omzet` : 'Belum ada laporan');
      const rumus = document.getElementById('kpiRumus');
      if (rumus) {
        const seimbang = omzet > 0 && Math.abs(omzet - biaya - untung) <= omzet * 0.01;
        rumus.innerHTML = !n ? 'Belum ada laporan pedagang untuk tanggal ini.'
          : seimbang
            ? `<strong>Cara membaca:</strong> Omzet <strong>${formatCompactRp(omzet)}</strong> = Biaya <strong>${formatCompactRp(biaya)}</strong> + Untung <strong>${formatCompactRp(untung)}</strong>. ` +
              `Artinya, dari setiap <strong>Rp 100 ribu</strong> hasil penjualan, sekitar <strong>Rp ${pctBiaya} ribu</strong> habis untuk biaya dan <strong>Rp ${pctUntung} ribu</strong> menjadi untung pedagang.`
            : `<strong>Cara membaca:</strong> Omzet adalah uang masuk dari penjualan; biaya dan untung adalah dua bagiannya. ` +
              `Pada data ini biaya + untung (${formatCompactRp(biaya + untung)}) belum sama dengan omzet (${formatCompactRp(omzet)}) karena sebagian laporan belum dirapikan.`;
      }
      setText('kpiTransaksi', totalTrx.toLocaleString('id-ID'));
      setText('kpiTransaksiSub', n ? `Umumnya ${Math.round(medianOf(K.map(r => r._trx))).toLocaleString('id-ID')} transaksi per pedagang per hari` : 'Belum ada laporan');
    }
    setText('kpiLaporan', `${n.toLocaleString('id-ID')} laporan`);
    setText('kpiLaporanSub', `dari ${pedagang.toLocaleString('id-ID')} pedagang · ${d.identitasSemua.toLocaleString('id-ID')} pedagang terdaftar di bazar`);

    const totalLokal = d.pengunjung.reduce((s, r) => s + r._nilai_lokal, 0);
    const beliLokalCount = d.pengunjung.filter(r => String(r.beli_produk_lokal).toLowerCase() === 'ya').length;
    const avgDurasi = d.pengunjung.length
      ? Math.round(d.pengunjung.reduce((s, r) => s + r._durasi_menit, 0) / d.pengunjung.length)
      : 0;
    setText('kpiPengunjung', `${d.pengunjung.length.toLocaleString('id-ID')} orang`);
    setText('kpiPengunjungSub', `${beliLokalCount} membeli produk lokal (total ${formatCompactRp(totalLokal)}) · rata-rata berada di bazar ${Math.floor(avgDurasi / 60)} jam ${avgDurasi % 60} menit`);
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
    if (renderChartEstimasiHarian(effDate, d)) return;
    setText('chartUsahaTitle', 'Omzet Pedagang per Hari: Biaya + Untung');
    setText('chartUsahaHint', 'Tinggi batang = omzet. Abu-abu = biaya, merah = untung. Angka dalam kurung di bawah tanggal = jumlah pedagang yang melapor hari itu; makin sedikit yang melapor, makin pendek batangnya.');

    // hanya tanggal yang ada laporan pedagangnya, agar grafik tidak penuh tanggal kosong
    const semuaTgl = effDate === 'ALL' ? getActiveEventDates(d.allDates) : [effDate];
    const adaLaporan = semuaTgl.filter(dt => d.karakteristik.some(r => r.tanggal === dt));
    const datesToShow = (effDate === 'ALL' && adaLaporan.length) ? adaLaporan : semuaTgl;
    const perTgl = datesToShow.map(dt => d.karakteristik.filter(r => r.tanggal === dt));
    const pendArr = perTgl.map(rs => rs.reduce((s, r) => s + r._pendapatan, 0));
    const pengArr = perTgl.map(rs => rs.reduce((s, r) => s + r._pengeluaran, 0));
    const omzArr = perTgl.map(rs => rs.reduce((s, r) => s + r._omzet, 0));
    const nArr = perTgl.map(rs => rs.length);
    const trxArr = perTgl.map(rs => rs.reduce((s, r) => s + r._trx, 0));

    const ctx = document.getElementById('chartUsahaHarian');
    if (!ctx) return;
    state.charts.usahaHarian = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: datesToShow.map((dt, i) => [formatIndoDate(dt).replace(' 2026', ''), `(${nArr[i]})`]),
        datasets: [
          { label: 'Biaya', data: pengArr, backgroundColor: '#94A3B8', stack: 'omzet' },
          { label: 'Untung', data: pendArr, backgroundColor: '#D90429', stack: 'omzet', borderRadius: { topLeft: 6, topRight: 6 } }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12 } },
          tooltip: {
            callbacks: {
              title: items => formatIndoDate(datesToShow[items[0].dataIndex]),
              label: c => `${c.dataset.label}: ${formatRp(c.raw)}`,
              footer: items => {
                const i = items[0].dataIndex;
                return [`Omzet: ${formatRp(omzArr[i])}`, `${nArr[i]} pedagang melapor · ${trxArr[i].toLocaleString('id-ID')} transaksi`];
              }
            }
          }
        },
        scales: {
          y: { stacked: true, min: 0, ticks: { callback: v => formatCompactRp(v) }, grid: { color: '#F1F5F9' }, title: { display: true, text: 'Rupiah' } },
          x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false, font: { size: 10 } } }
        }
      }
    });
  }

  // grafik estimasi: tinggi batang = estimasi omzet; merah = dari laporan, kuning = taksiran
  function renderChartEstimasiHarian(effDate, d) {
    const ES = d.estimasi || [];
    if (!ES.length) return false;
    const tglE = d.esTgl || [];
    const dates = effDate === 'ALL' ? tglE : (tglE.includes(effDate) ? [effDate] : []);
    if (!dates.length) return false;
    const ctx = document.getElementById('chartUsahaHarian');
    if (!ctx) return true;
    setText('chartUsahaTitle', 'Estimasi Omzet Pedagang per Hari');
    setText('chartUsahaHint', 'Tinggi batang = estimasi omzet hari itu. Merah = dari laporan pedagang, kuning = taksiran untuk pedagang yang tidak melapor. Angka dalam kurung = jumlah laporan yang masuk hari itu.');
    const per = dates.map(dt => ES.filter(r => r.tanggal === dt));
    const lapor = per.map(rs => rs.filter(r => r._aktual).reduce((s, r) => s + r._omzet, 0));
    const taksir = per.map(rs => rs.filter(r => !r._aktual).reduce((s, r) => s + r._omzet, 0));
    const biaya = per.map(rs => rs.reduce((s, r) => s + r._pengeluaran, 0));
    const nLap = dates.map(dt => d.karakteristik.filter(r => r.tanggal === dt).length);
    state.charts.usahaHarian = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: dates.map((dt, i) => [formatIndoDate(dt).replace(' 2026', ''), `(${nLap[i]})`]),
        datasets: [
          { label: 'Dari laporan', data: lapor, backgroundColor: '#D90429', stack: 'omzet' },
          { label: 'Taksiran', data: taksir, backgroundColor: '#FBBF24', stack: 'omzet', borderRadius: { topLeft: 6, topRight: 6 } }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12 } },
          tooltip: {
            callbacks: {
              title: items => formatIndoDate(dates[items[0].dataIndex]),
              label: c => `${c.dataset.label}: ${formatRp(c.raw)}`,
              footer: items => {
                const i = items[0].dataIndex, om = lapor[i] + taksir[i];
                return [`Estimasi omzet: ${formatRp(om)}`, `Biaya: ${formatRp(biaya[i])} · Pendapatan: ${formatRp(om - biaya[i])}`, `${nLap[i]} laporan masuk`];
              }
            }
          }
        },
        scales: {
          y: { stacked: true, min: 0, ticks: { callback: v => formatCompactRp(v) }, grid: { color: '#F1F5F9' }, title: { display: true, text: 'Rupiah' } },
          x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false, font: { size: 10 } } }
        }
      }
    });
    return true;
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

    const datesToShow = effDate === 'ALL' ? getActiveEventDates(d.allDates) : [effDate];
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
          y: { position: 'left', min: 0, ticks: { callback: v => formatCompactRp(v) }, grid: { color: '#F1F5F9' }, title: { display: true, text: 'Nilai belanja (Rp)' } },
          y1: { position: 'right', min: 0, grid: { display: false }, ticks: { precision: 0 }, title: { display: true, text: 'Pembeli (orang)' } },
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
      const stacked = !!(chart.options.scales && chart.options.scales.y && chart.options.scales.y.stacked) && !isHoriz;
      const topIdx = {};
      if (stacked) {
        chart.data.datasets.forEach((ds, k) => {
          const m = chart.getDatasetMeta(k);
          if (!m || m.hidden || m.type !== 'bar') return;
          (ds.data || []).forEach((v, i) => { if (Number(v) > 0) topIdx[i] = k; });
        });
      }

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
              if (!stacked || topIdx[i] === dsIdx) {
              ctx.fillStyle = topColor;
              ctx.beginPath();
              ctx.moveTo(x, y);
              ctx.lineTo(x + dx, y + dy);
              ctx.lineTo(x + p.width + dx, y + dy);
              ctx.lineTo(x + p.width, y);
              ctx.closePath();
              ctx.fill();
              }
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

  function svgPosterDonut(pct) {
    const r = 51, cx = 76, cy = 72, sw = 26;
    const c = 2 * Math.PI * r;
    const redLen = (pct / 100) * c;
    const goldLen = Math.max(0, c - redLen);
    const goldPct = Math.max(0, 100 - pct);
    const splitAngle = -Math.PI / 2 - (goldPct / 100) * 2 * Math.PI;
    const midAngle = -Math.PI / 2 - (goldPct / 100) * Math.PI;
    const gx = cx + r * Math.cos(midAngle);
    const gy = cy + r * Math.sin(midAngle);
    const rIn = r - sw / 2, rOut = r + sw / 2;
    const x1i = cx + rIn * Math.cos(-Math.PI / 2), y1i = cy + rIn * Math.sin(-Math.PI / 2);
    const x1o = cx + rOut * Math.cos(-Math.PI / 2), y1o = cy + rOut * Math.sin(-Math.PI / 2);
    const x2i = cx + rIn * Math.cos(splitAngle), y2i = cy + rIn * Math.sin(splitAngle);
    const x2o = cx + rOut * Math.cos(splitAngle), y2o = cy + rOut * Math.sin(splitAngle);

    return `<svg viewBox="0 0 152 152" class="w-32 h-32 sm:w-44 sm:h-44" style="font-family:'Poppins',sans-serif" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="donutRedGrad" x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0%" stop-color="#FF6B6B"/>
          <stop offset="35%" stop-color="#DC2626"/>
          <stop offset="78%" stop-color="#B91C1C"/>
          <stop offset="100%" stop-color="#6B0F1A"/>
        </linearGradient>
        <linearGradient id="donutGoldGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FEF3C7"/>
          <stop offset="50%" stop-color="#FCD34D"/>
          <stop offset="100%" stop-color="#D97706"/>
        </linearGradient>
        <linearGradient id="donutBevelTop" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="rgba(255,255,255,0.68)"/>
          <stop offset="55%" stop-color="rgba(255,255,255,0.08)"/>
          <stop offset="100%" stop-color="rgba(0,0,0,0.28)"/>
        </linearGradient>
        <filter id="donutShadow" x="-18%" y="-15%" width="136%" height="140%">
          <feDropShadow dx="0" dy="6" stdDeviation="4" flood-color="#450A0A" flood-opacity="0.38"/>
        </filter>
      </defs>
      <g filter="url(#donutShadow)">
        <!-- 3D Extruded Depth Rim -->
        <circle cx="${cx}" cy="${cy + 6}" r="${r}" fill="none" stroke="#78350F" stroke-width="${sw}" transform="rotate(-90 ${cx} ${cy + 6})"/>
        <circle cx="${cx}" cy="${cy + 6}" r="${r}" fill="none" stroke="#6B0F1A" stroke-width="${sw}" stroke-dasharray="${redLen} ${goldLen}" transform="rotate(-90 ${cx} ${cy + 6})"/>
        <!-- Main 3D Top Ring -->
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="url(#donutGoldGrad)" stroke-width="${sw}" transform="rotate(-90 ${cx} ${cy})"/>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="url(#donutRedGrad)" stroke-width="${sw}" stroke-dasharray="${redLen} ${goldLen}" transform="rotate(-90 ${cx} ${cy})"/>
        <!-- 3D Glossy Bevel Overlay -->
        <circle cx="${cx}" cy="${cy}" r="${r - 2}" fill="none" stroke="url(#donutBevelTop)" stroke-width="${sw - 8}"/>
        <!-- Outer & Inner 3D Rim Highlights -->
        <circle cx="${cx}" cy="${cy}" r="${rOut}" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="1.5"/>
        <circle cx="${cx}" cy="${cy}" r="${rIn}" fill="#FFFDF8" stroke="#7F1D1D" stroke-width="2.2"/>
        <circle cx="${cx}" cy="${cy}" r="${rIn - 1.5}" fill="none" stroke="#FDE68A" stroke-width="1.2"/>
        <!-- Crisp 3D Slice Seam Lines -->
        ${goldPct > 0 && goldPct < 100 ? `
          <line x1="${x1i.toFixed(1)}" y1="${y1i.toFixed(1)}" x2="${x1o.toFixed(1)}" y2="${y1o.toFixed(1)}" stroke="#450A0A" stroke-width="1.8"/>
          <line x1="${x2i.toFixed(1)}" y1="${y2i.toFixed(1)}" x2="${x2o.toFixed(1)}" y2="${y2o.toFixed(1)}" stroke="#450A0A" stroke-width="1.8"/>
        ` : ''}
      </g>
      ${goldPct >= 4 ? `<text x="${gx.toFixed(1)}" y="${gy.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="'Poppins', 'Plus Jakarta Sans', sans-serif" font-size="11.5" font-weight="700" letter-spacing="-0.2" fill="#1E293B" paint-order="stroke" stroke="rgba(254,243,199,0.55)" stroke-width="1.2" stroke-linejoin="round">${goldPct}%</text>` : ''}
      <text x="${cx}" y="${cy + 10.5}" text-anchor="middle" font-family="Poppins, sans-serif" font-size="27" font-weight="800" fill="#7F1D1D" opacity="0.25">${pct}%</text>
      <text x="${cx}" y="${cy + 9}" text-anchor="middle" font-family="Poppins, sans-serif" font-size="27" font-weight="800" fill="#B91C1C">${pct}%</text>
    </svg>`;
  }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function setHtml(id, html) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  }

  // baris batang mendatar sederhana (aman untuk unduhan PNG)
  function posterBars(items, color, dark) {
    if (!items.length) return `<p class="text-[11px] font-bold ${dark ? 'text-slate-200' : 'text-slate-500'}">Belum ada data.</p>`;
    return items.map(it => `
      <div>
        <div class="flex justify-between gap-2 text-[11px] font-bold ${dark ? 'text-white' : 'text-slate-800'} leading-tight mb-0.5">
          <span class="min-w-0">${escHtml(it.label)}</span><span class="tabular-nums shrink-0">${escHtml(it.text)}</span>
        </div>
        <div class="h-2.5 rounded-full overflow-hidden ${dark ? 'bg-white/15' : 'bg-amber-100 border border-amber-200'}">
          <div class="h-full rounded-full" style="width:${Math.max(2, Math.min(100, it.pct)).toFixed(1)}%;background:${color}"></div>
        </div>
      </div>`).join('');
  }

  function persen(a, b) { return b ? Math.round(a / b * 100) : 0; }

  function renderInfografis(d) {
    const activeDates = getActiveEventDates(d.allDates);
    const tglData = Array.from(new Set([...d.karakteristik, ...d.pengunjung].map(r => String(r.tanggal || '')).filter(Boolean))).sort();
    const panjang = iso => formatIndoDate(iso).replace(' Des ', ' Desember ');
    let periodeText;
    if (state.dateFilter === 'ALL') {
      const t0 = tglData[0] || activeDates[0];
      const t1 = tglData[tglData.length - 1] || activeDates[activeDates.length - 1];
      periodeText = t0 === t1 ? panjang(t0) : `Akumulasi ${parseInt(t0.slice(8), 10)}–${panjang(t1)}`;
    } else {
      periodeText = `Tanggal ${panjang(state.dateFilter)}`;
    }
    setText('infoPeriodeLabel', periodeText);
    setText('infoFooterPeriode', periodeText.charAt(0).toLowerCase() + periodeText.slice(1));

    // ---------- pedagang ----------
    const K = d.karakteristik;
    const E = d.estimasi || [];
    const pakaiE = E.length > 0;
    const sum = (arr, k) => arr.reduce((s, r) => s + (r[k] || 0), 0);
    const src = pakaiE ? E : K;
    const omzet = sum(src, '_omzet'), biaya = sum(src, '_pengeluaran');
    const untung = pakaiE ? omzet - biaya : sum(src, '_pendapatan');
    const trx = sum(src, '_trx');
    const kunciLapor = new Set(K.map(r => r.usaha_key || r.id));
    const pedagangLapor = kunciLapor.size;
    const seimbang = omzet > 0 && Math.abs(omzet - biaya - untung) <= omzet * 0.01;
    const pBiaya = persen(biaya, omzet);
    const pUntung = seimbang ? 100 - pBiaya : persen(untung, omzet);
    const tercatat = pakaiE ? sum(E.filter(r => r._aktual), '_omzet') : omzet;

    setText('infoUmkmLapor', pedagangLapor.toLocaleString('id-ID'));
    setText('infoKarakteristikCount', K.length.toLocaleString('id-ID'));
    setText('infoPengunjungCount', d.pengunjung.length.toLocaleString('id-ID'));

    setText('infoOmzetLabel', pakaiE ? `Estimasi omzet seluruh bazar (${periodeEstimasi(state.dateFilter === 'ALL' ? d.esTgl : [state.dateFilter])})` : 'Omzet (uang masuk dari penjualan)');
    setText('infoUntungLabel', pakaiE ? 'Pendapatan' : 'Untung bersih');
    setText('infoTrxLabel', pakaiE ? 'Estimasi transaksi' : 'Transaksi tercatat');
    setText('infoOmzet', formatCompactRp(omzet).replace('Rp ', 'Rp'));
    setText('infoOmzetSub', pakaiE
      ? `dari laporan langsung ${formatCompactRp(tercatat)} (${persen(tercatat, omzet)}%), sisanya taksiran`
      : (K.length ? `dari ${K.length} laporan harian ${pedagangLapor} pedagang` : 'Belum ada laporan pedagang'));
    setText('infoBiaya', formatCompactRp(biaya));
    setText('infoUntung', formatCompactRp(untung));
    const bB = document.getElementById('infoBarBiaya'), bU = document.getElementById('infoBarUntung');
    const tot = biaya + Math.max(0, untung);
    if (bB && bU) {
      const wB = tot ? biaya / tot * 100 : 50;
      bB.style.width = `${wB}%`; bU.style.width = `${100 - wB}%`;
      bB.textContent = tot ? `${pBiaya}%` : '';
      bU.textContent = tot ? `${pUntung}%` : '';
    }
    setText('infoRumusPoster', !src.length ? 'Belum ada laporan pedagang untuk periode ini.'
      : seimbang ? `Dari setiap Rp100 ribu penjualan, sekitar Rp${pUntung} ribu menjadi ${pakaiE ? 'pendapatan' : 'untung'} pedagang.`
        : 'Sebagian laporan belum dirapikan, sehingga biaya + untung belum sama dengan omzet.');
    setText('infoTrx', trx.toLocaleString('id-ID'));
    const aktif = pakaiE ? E.filter(r => r._aktif && r._omzet > 0) : K;
    setText('infoOmzetKhas', aktif.length ? formatCompactRp(medianOf(aktif.map(r => r._omzet))).replace('Rp ', 'Rp') : '-');
    setText('infoTrxKhas', aktif.length ? Math.round(medianOf(aktif.map(r => r._trx))).toLocaleString('id-ID') : '-');

    // ---------- belanja pengunjung ----------
    const G = d.pengunjung;
    const totalResp = G.length;
    const totalPengPg = G.reduce((s, r) => s + (r._pg_total || 0), 0);
    setText('infoTotalPengeluaranPg', formatRp(totalPengPg).replace('Rp ', 'Rp'));
    setText('infoRataPengeluaranPg', formatRp(totalResp ? Math.round(totalPengPg / totalResp) : 0).replace('Rp ', 'Rp'));
    const kat = [['pg_makan_minum', 'Makan & minum'], ['pg_belanja', 'Belanja barang'], ['pg_transport', 'Transportasi'], ['pg_lainnya', 'Lainnya'], ['pg_parkir', 'Parkir']]
      .map(([k, label]) => ({ label, v: G.reduce((s, r) => s + parseRp(r[k]), 0) }));
    const totKat = kat.reduce((s, x) => s + x.v, 0);
    setHtml('infoRincianBelanja', posterBars(totKat ? kat.filter(x => x.v > 0).sort((x, y) => y.v - x.v)
      .map(x => ({ label: x.label, text: `${formatCompactRp(x.v)} · ${x.v / totKat < 0.005 ? '<1' : persen(x.v, totKat)}%`, pct: x.v / totKat * 100 })) : [], '#F59E0B', true));

    // ---------- produk lokal & kepuasan ----------
    const beliYa = G.filter(r => String(r.beli_produk_lokal).toLowerCase() === 'ya').length;
    const lokalPct = persen(beliYa, totalResp);
    const nilaiLokal = G.reduce((s, r) => s + r._nilai_lokal, 0);
    setText('infoBeliYa', beliYa.toLocaleString('id-ID'));
    setText('infoBeliTidak', Math.max(0, totalResp - beliYa).toLocaleString('id-ID'));
    setText('infoTotalResponden1', totalResp.toLocaleString('id-ID'));
    setText('infoNilaiLokal', formatCompactRp(nilaiLokal));
    const donutEl = document.getElementById('infoDonutLokal');
    if (donutEl) donutEl.innerHTML = svgPosterDonut(lokalPct);

    const puasCount = G.filter(r => ['sangat puas', 'puas'].includes(String(r.kepuasan).toLowerCase())).length;
    const sangatPuasCount = G.filter(r => String(r.kepuasan).toLowerCase() === 'sangat puas').length;
    const puasPct = persen(puasCount, totalResp), sangatPuasPct = persen(sangatPuasCount, totalResp);
    setText('infoPuasPct', `${puasPct}%`);
    setText('infoSangatPuasPct', `${sangatPuasPct}%`);
    setText('infoSangatPuasNote', totalResp ? `${puasCount} dari ${totalResp} pengunjung merasa puas; ${sangatPuasCount} di antaranya sangat puas.` : 'Belum ada data pengunjung.');
    const barP = document.getElementById('infoBarPuas'), barSP = document.getElementById('infoBarSangatPuas');
    if (barP) barP.style.width = `${puasPct}%`;
    if (barSP) barSP.style.width = `${sangatPuasPct}%`;

    // ---------- profil pengunjung ----------
    const asal = {};
    G.forEach(r => { const k = normalizeDomisili(r.dom_kabupaten_baku || r.dom_kabupaten); asal[k] = (asal[k] || 0) + 1; });
    const benteng = asal['Bengkulu Tengah'] || 0;
    const luar = Object.entries(asal).filter(e => e[0] !== 'Bengkulu Tengah' && e[0] !== 'Tidak diisi').sort((x, y) => y[1] - x[1]);
    setText('infoAsalPct', `${persen(benteng, totalResp)}%`);
    setText('infoAsalLuar', !totalResp ? 'Belum ada data pengunjung.'
      : luar.length ? `${persen(totalResp - benteng, totalResp)}% datang dari luar kabupaten, terbanyak dari ${luar.slice(0, 2).map(e => `${e[0]} (${e[1]} orang)`).join(' dan ')}.`
        : 'Seluruh pengunjung yang disurvei berasal dari Bengkulu Tengah.');
    const pr = G.filter(r => String(r.jenis_kelamin).toLowerCase() === 'perempuan').length;
    const lk = G.filter(r => String(r.jenis_kelamin).toLowerCase() === 'laki-laki').length;
    setText('infoPerempuan', `Perempuan ${persen(pr, pr + lk)}%`);
    setText('infoLaki', `Laki-laki ${persen(lk, pr + lk)}%`);
    const bPr = document.getElementById('infoBarPerempuan');
    if (bPr) bPr.style.width = `${pr + lk ? pr / (pr + lk) * 100 : 50}%`;
    const kelUmur = [['di bawah 20 th', u => u > 0 && u < 20], ['20–29 th', u => u >= 20 && u <= 29], ['30–39 th', u => u >= 30 && u <= 39], ['40–49 th', u => u >= 40 && u <= 49], ['50 th ke atas', u => u >= 50]]
      .map(([label, fn]) => ({ label, n: G.filter(r => fn(r._umur)).length })).sort((x, y) => y.n - x.n);
    setText('infoUmurTop', kelUmur[0] && kelUmur[0].n ? kelUmur[0].label : '-');
    const avgDur = totalResp ? Math.round(G.reduce((s, r) => s + r._durasi_menit, 0) / totalResp) : 0;
    const durTeks = avgDur ? `${Math.floor(avgDur / 60)} jam ${avgDur % 60} mnt` : '-';
    setText('infoDurasi', durTeks);

    const labelTujuan = t => {
      const s = t.toLowerCase();
      if (s.indexOf('belanja') >= 0) return 'Belanja di bazar UMKM';
      if (s.indexOf('menonton') >= 0 || s.indexOf('hiburan') >= 0) return 'Menonton acara / hiburan';
      if (s.indexOf('jalan') >= 0) return 'Jalan-jalan';
      return 'Lainnya';
    };
    const tujuan = {};
    G.forEach(r => {
      new Set(String(r.tujuan || '').split(';').map(s => s.trim()).filter(Boolean).map(labelTujuan)).forEach(t => { tujuan[t] = (tujuan[t] || 0) + 1; });
    });
    setHtml('infoTujuan', posterBars(Object.entries(tujuan).sort((x, y) => y[1] - x[1])
      .map(([label, n]) => ({ label, text: `${persen(n, totalResp)}%`, pct: n / Math.max(1, totalResp) * 100 })), '#B91C1C'));

    // ---------- peserta ----------
    let peserta = d.identitasAll || d.identitas;
    if (state.dateFilter !== 'ALL') {
      const hariIni = peserta.filter(r => kunciLapor.has(r.usaha_key) || kunciLapor.has(r.id));
      if (hariIni.length) peserta = hariIni;
    }
    const jenis = {};
    peserta.forEach(r => {
      new Set(String(r.jenis_usaha_rinci || r.jenis_usaha || 'Lainnya').split(';').map(s => s.trim()).filter(Boolean)).forEach(t => { jenis[t] = (jenis[t] || 0) + 1; });
    });
    setHtml('infoJenisUsaha', posterBars(Object.entries(jenis).sort((x, y) => y[1] - x[1]).slice(0, 5)
      .map(([label, n]) => ({ label, text: `${n} usaha`, pct: n / Math.max(1, peserta.length) * 100 })), '#B91C1C'));
    const asalP = {};
    peserta.forEach(r => { const k = normalizeDomisili(r.asal_kabupaten_baku || r.asal_kabupaten); asalP[k] = (asalP[k] || 0) + 1; });
    setHtml('infoAsalPedagang', posterBars(Object.entries(asalP).sort((x, y) => y[1] - x[1]).slice(0, 4)
      .map(([label, n]) => ({ label, text: `${n} usaha`, pct: n / Math.max(1, peserta.length) * 100 })), '#D97706'));

    const terdaftar = d.identitasSemua || 0;
    const sudah = Math.min(pedagangLapor, terdaftar || pedagangLapor);
    setText('infoLaporText', terdaftar
      ? (state.dateFilter === 'ALL'
        ? `${sudah} dari ${terdaftar} pedagang terdaftar sudah mengirim laporan harian (${persen(sudah, terdaftar)}%).`
        : `${sudah} dari ${terdaftar} pedagang terdaftar melapor pada tanggal ini (${persen(sudah, terdaftar)}%).`)
      : 'Belum ada pedagang terdaftar.');
    const bL = document.getElementById('infoBarLapor');
    if (bL) bL.style.width = `${persen(sudah, terdaftar)}%`;

    // ---------- analisis singkat ----------
    const poin = [];
    if (pakaiE && seimbang) poin.push(`Estimasi omzet pedagang ${formatCompactRp(omzet)}, sekitar ${pUntung}% menjadi pendapatan; ${persen(tercatat, omzet)}% di antaranya dari laporan langsung, sisanya taksiran.`);
    else if (K.length && seimbang) poin.push(`Pedagang mencatat omzet ${formatCompactRp(omzet)}; sekitar ${pUntung}% di antaranya menjadi untung bersih.`);
    if (totalResp) poin.push(`${lokalPct}% pengunjung membeli produk UMKM lokal, senilai ${formatCompactRp(nilaiLokal)}.`);
    if (totalResp) poin.push(`${puasPct}% pengunjung puas atau sangat puas dengan bazar.`);
    if (totalResp) poin.push(`${persen(benteng, totalResp)}% pengunjung adalah warga Bengkulu Tengah, rata-rata berada di bazar ${durTeks.replace('mnt', 'menit')}.`);
    if (terdaftar && sudah < terdaftar) poin.push(`${terdaftar - sudah} pedagang terdaftar belum ${state.dateFilter === 'ALL' ? 'pernah melapor' : 'melapor hari ini'}; laporan yang lengkap membuat hasil lebih akurat.`);
    setHtml('infoAnalisis', poin.length ? poin.map(p => `<li class="flex items-start gap-1.5"><span class="text-[#B91C1C]">●</span><span>${escHtml(p)}</span></li>`).join('') : '<li>Belum ada data untuk periode ini.</li>');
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

    // alamat .../#infografis langsung membuka halaman Infografis (mudah dibagikan)
    if (String(location.hash).toLowerCase() === '#infografis') {
      document.querySelector('[data-view-mode="infografis"]')?.click();
    }

    document.getElementById('printInfografisBtn')?.addEventListener('click', async () => {
      const target = document.querySelector('#infografisView .infografis-canvas');
      const dateTag = state.dateFilter === 'ALL' ? 'semua-hari' : state.dateFilter;
      if (target) {
        showToast('Menyiapkan unduhan Infografis A4...');
        if (document.fonts && document.fonts.ready) {
          try { await document.fonts.ready; } catch (_) {}
        }
        const noPrintEls = Array.from(target.querySelectorAll('.no-print'));
        const prevDisplays = noPrintEls.map(el => el.style.display);
        const prevWidth = target.style.width;
        const prevMaxWidth = target.style.maxWidth;
        noPrintEls.forEach(el => { el.style.display = 'none'; });
        if (target.offsetWidth < 780) {
          target.style.width = '820px';
          target.style.maxWidth = '820px';
        }
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        try {
          let dataUrl = '';
          const w = Math.ceil(target.offsetWidth || 820);
          const h = Math.ceil(target.scrollHeight || 1280);
          if (window.htmlToImage && typeof window.htmlToImage.toPng === 'function') {
            try {
              dataUrl = await window.htmlToImage.toPng(target, {
                width: w,
                height: h,
                pixelRatio: 2,
                backgroundColor: '#FDF8EE',
                skipFonts: false
              });
            } catch (_) {
              dataUrl = await window.htmlToImage.toPng(target, {
                width: w,
                height: h,
                pixelRatio: 2,
                backgroundColor: '#FDF8EE',
                skipFonts: true
              });
            }
          }
          if (!dataUrl && typeof window.html2canvas === 'function') {
            const canvas = await window.html2canvas(target, {
              scale: 2,
              useCORS: true,
              backgroundColor: '#FDF8EE',
              width: w,
              height: h,
              windowWidth: Math.max(window.innerWidth || 1024, 1024)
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
          noPrintEls.forEach((el, idx) => { el.style.display = prevDisplays[idx]; });
          target.style.width = prevWidth;
          target.style.maxWidth = prevMaxWidth;
        }
      }
      try {
        let ps = document.getElementById('forcePortraitPageStyle');
        if (!ps) {
          ps = document.createElement('style');
          ps.id = 'forcePortraitPageStyle';
          ps.textContent = '@page { size: A4 portrait; margin: 0mm; }';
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
