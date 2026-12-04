/**
 * Gebyar Semarak Merah Putih — backend Google Apps Script.
 *
 * Pasang di Spreadsheet: Extensions > Apps Script. Tempel seluruh isi berkas ini, jalankan `setup` sekali,
 * lalu Deploy > Manage deployments > (ikon pensil) > Version: New version > Deploy
 * (Execute as: Me, Who has access: Anyone). Salin URL /exec ke js/config.js (APPS_SCRIPT_URL) dan Pengaturan Live Dashboard.
 *
 * Sheet dibuat otomatis: Identitas_Usaha, Karakteristik_Usaha, Pengunjung, Log_Error.
 * Untuk memulai dari kosong: hapus ketiga sheet data tersebut, lalu jalankan `setup`.
 * Cek versi yang aktif: buka URL /exec di browser, harus tampil "v":4.
 * Endpoint dashboard: buka URL /exec?action=dashboard untuk data agregat aman (tanpa no_hp & email).
 * Idempotent: data dengan id yang sama, atau kunci yang sama, tidak dicatat dua kali.
 *   - identitas     : satu per email
 *   - karakteristik : satu per email per tanggal
 *   - pengunjung    : satu per perangkat per tanggal (bila batas aktif), kalau tidak satu per id
 */
var VERSION = 4;
// cols = urutan kolom isian (sama dengan skema form di js/app.js); kolom lain yang muncul otomatis ditambahkan di kanan.
var SHEETS = {
  identitas: {
    name: 'Identitas_Usaha',
    key: function (r) { return r.email; },
    cols: ['nama_pelaku', 'nama_usaha', 'jenis_usaha', 'jenis_usaha_rinci', 'kegiatan_usaha', 'asal_desa', 'asal_kabupaten',
           'no_hp', 'asal_domisili', 'lama_usaha']
  },
  karakteristik: {
    name: 'Karakteristik_Usaha',
    key: function (r) { return r.email + '|' + r.date; },
    cols: ['rencana_lama_usaha', 'tk_dibayar', 'tk_tidak_dibayar', 'pendapatan_harian', 'omzet_harian', 'jumlah_transaksi',
           'biaya_tenaga_kerja', 'biaya_produksi', 'op_sewa_lapak', 'op_internet', 'op_listrik', 'op_parkir', 'op_kebersihan',
           'op_total', 'pengeluaran_harian', 'metode_pembayaran', 'metode_pengumpulan']
  },
  pengunjung: {
    name: 'Pengunjung',
    key: function (r) { return r.batas === false ? r.id : r.device + '|' + r.date; },
    cols: ['nama', 'jenis_kelamin', 'umur', 'dom_desa', 'dom_kecamatan', 'dom_kabupaten', 'pekerjaan', 'ukuran_rombongan',
           'frekuensi_kunjungan', 'lama_jam', 'lama_menit', 'pg_makan_minum', 'pg_belanja', 'pg_transport', 'pg_parkir',
           'pg_lainnya', 'pg_total', 'beli_produk_lokal', 'nilai_produk_lokal', 'kepuasan', 'tujuan']
  }
};
var COMMON = ['id', 'kunci', 'diterima', 'tanggal', 'waktu_input', 'email', 'perangkat', 'lat', 'lng', 'akurasi_m'];
var MAX_BODY = 30000;

function doPost(e) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(30000); } catch (x) { return out({ ok: false, status: 'busy', message: 'server sibuk, coba lagi' }); }
  try {
    var raw = e && e.postData ? e.postData.contents : '';
    if (!raw || raw.length > MAX_BODY) return out({ ok: false, status: 'invalid', message: 'data tidak valid' });
    var r = JSON.parse(raw);
    normalize_(r);
    var bad = validate_(r);
    if (bad) return out({ ok: false, status: 'invalid', message: bad });
    if (r.email) r.email = canon_(r.email);

    var cfg = SHEETS[r.type];
    var sh = getSheet_(cfg.name);
    var kunci = cfg.key(r);
    var data = {};
    Object.keys(r.data).forEach(function (k) { if (/^[a-z0-9_]{1,40}$/.test(k)) data[k] = r.data[k]; });
    var headers = ensureHeaders_(sh, COMMON.concat(cfg.cols, Object.keys(data)));
    var idCol = headers.indexOf('id') + 1, kCol = headers.indexOf('kunci') + 1;
    var last = sh.getLastRow();
    if (last > 1) {
      var ids = sh.getRange(2, idCol, last - 1, 1).getValues();
      var ks = sh.getRange(2, kCol, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (unq_(ids[i][0]) === String(r.id) || unq_(ks[i][0]).replace(/\|'/g, '|') === kunci) return out({ ok: true, status: 'duplicate' });
      }
    }
    var base = { id: r.id, kunci: kunci, diterima: new Date(), tanggal: r.date, waktu_input: r.ts, email: r.email,
                 perangkat: r.device, lat: r.lat, lng: r.lng, akurasi_m: r.acc };
    var row = headers.map(function (h) { return cell_(h in base ? base[h] : (h in data ? data[h] : '')); });
    if (last + 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 200);
    sh.getRange(last + 1, 1, 1, row.length).setValues([row]);
    return out({ ok: true, status: 'saved' });
  } catch (err) {
    try { logError_(String(err), e && e.postData ? e.postData.contents : ''); } catch (x) {}
    return out({ ok: false, status: 'error', message: String(err) });
  } finally { lock.releaseLock(); }
}

/**
 * GET:
 * - ?action=status&email=... → cek status identitas & tanggal karakteristik (untuk form aplikasi)
 * - ?action=dashboard        → data bersih seluruh sheet untuk Dashboard Web (tanpa no_hp & email)
 * - tanpa action             → info versi server
 */
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.action === 'dashboard') return getDashboardData_();
  if (p.action !== 'status' || !p.email) return out({ ok: true, app: 'Gebyar Semarak Merah Putih', v: VERSION });
  var email = canon_(p.email);
  var res = { ok: true, v: VERSION, identitas: false, tanggal_kar: [] };
  var ss = SpreadsheetApp.getActive();
  var s1 = ss.getSheetByName(SHEETS.identitas.name);
  if (s1 && s1.getLastRow() > 1) {
    var h1 = s1.getRange(1, 1, 1, s1.getLastColumn()).getValues()[0], c1 = h1.indexOf('email');
    if (c1 >= 0) {
      res.identitas = s1.getRange(2, c1 + 1, s1.getLastRow() - 1, 1).getValues().some(function (v) { return canon_(unq_(v[0])) === email; });
    }
  }
  var s2 = ss.getSheetByName(SHEETS.karakteristik.name);
  if (s2 && s2.getLastRow() > 1) {
    var h2 = s2.getRange(1, 1, 1, s2.getLastColumn()).getValues()[0];
    var ce = h2.indexOf('email'), ct = h2.indexOf('tanggal');
    if (ce >= 0 && ct >= 0) {
      s2.getRange(2, 1, s2.getLastRow() - 1, s2.getLastColumn()).getValues().forEach(function (row) {
        if (canon_(unq_(row[ce])) === email) res.tanggal_kar.push(fmt_(row[ct]));
      });
    }
  }
  return out(res);
}

/** Mengirimkan data dashboard tanpa kolom sensitif (no_hp, email, perangkat, kunci, diterima). */
function getDashboardData_() {
  var ss = SpreadsheetApp.getActive();
  var sheetNames = [SHEETS.identitas.name, SHEETS.karakteristik.name, SHEETS.pengunjung.name];
  var result = {
    ok: true,
    app: 'Gebyar Semarak Merah Putih',
    v: VERSION,
    generatedAt: new Date().toISOString(),
    sheets: {}
  };
  var TEST_EMAILS = {
    'test@gmail.com': true,
    'belajarbersama2903@gmail.com': true,
    'ucupm911@gmail.com': true
  };
  var SKIP_COLS = { id: true, kunci: true, email: true, no_hp: true, perangkat: true, diterima: true, tanggal: true, waktu_input: true };

  sheetNames.forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) {
      result.sheets[name] = [];
      return;
    }
    var values = sh.getDataRange().getValues();
    var headers = values[0];
    var rows = [];
    for (var r = 1; r < values.length; r++) {
      var rowArr = values[r];
      var hasContent = rowArr.some(function (cell) { return cell !== '' && cell !== null; });
      if (!hasContent) continue;

      var raw = {};
      for (var c = 0; c < headers.length; c++) raw[headers[c]] = rowArr[c];

      var email = canon_(unq_(raw.email));
      var nama = unq_(raw.nama_pelaku || raw.nama || '').trim().toLowerCase();
      var usaha = unq_(raw.nama_usaha || '').trim().toLowerCase();
      var isTest = Boolean(
        TEST_EMAILS[email] ||
        email.indexOf('test') !== -1 ||
        nama === 'test' || nama === 'aku' || nama === 'hhh' ||
        usaha === 'test' || usaha === 'aku' || usaha === 'uuuh'
      );

      var usahaKey = '';
      if (email) {
        var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email);
        usahaKey = digest.slice(0, 5).map(function (b) {
          return ('0' + (b & 0xFF).toString(16)).slice(-2);
        }).join('');
      }

      var clean = {
        _row: r + 1,
        _is_test: isTest,
        id: unq_(raw.id),
        usaha_key: usahaKey,
        tanggal: raw.tanggal ? fmt_(raw.tanggal) : '',
        waktu_input: unq_(raw.waktu_input)
      };

      for (var c2 = 0; c2 < headers.length; c2++) {
        var h = String(headers[c2]);
        if (SKIP_COLS[h]) continue;
        var val = rowArr[c2];
        clean[h] = (val === null || val === undefined) ? '' : (typeof val === 'string' ? unq_(val) : val);
      }
      rows.push(clean);
    }
    result.sheets[name] = rows;
  });

  return out(result);
}

/** Aplikasi mengirim teks berawalan apostrof (agar Sheets menyimpannya sebagai teks). Buang dulu sebelum diperiksa. */
function unq_(v) { return typeof v === 'string' ? v.replace(/^'/, '') : (v === null || v === undefined ? '' : String(v)); }
function normalize_(r) {
  if (!r || typeof r !== 'object') return;
  ['id', 'date', 'ts', 'email', 'device'].forEach(function (k) { if (typeof r[k] === 'string') r[k] = r[k].replace(/^'/, ''); });
  if (r.data && typeof r.data === 'object') {
    Object.keys(r.data).forEach(function (k) { if (typeof r.data[k] === 'string') r.data[k] = r.data[k].replace(/^'/, ''); });
  }
}
function validate_(r) {
  if (!r || typeof r !== 'object') return 'format salah';
  if (!SHEETS[r.type]) return 'tipe tidak dikenal';
  if (!r.id || String(r.id).length > 80) return 'id tidak valid';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(r.date))) return 'tanggal tidak valid';
  if (!r.device || String(r.device).length > 80) return 'perangkat tidak valid';
  if (r.type !== 'pengunjung' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email))) return 'email tidak valid';
  if (!r.data || typeof r.data !== 'object' || Object.keys(r.data).length > 80) return 'data tidak valid';
  return null;
}

/** Gmail tidak membedakan titik dan "+tag": samakan agar satu akun = satu ID. */
function canon_(e) {
  e = String(e || '').trim().toLowerCase();
  var m = e.match(/^([^@\s]+)@(gmail\.com|googlemail\.com)$/);
  if (!m) return e;
  var local = m[1].split('+')[0].replace(/\./g, '');
  return local ? local + '@gmail.com' : e;
}

/**
 * Semua teks ditulis dengan SATU awalan apostrof (disembunyikan Sheets) supaya tetap berupa teks:
 * nol di depan nomor HP tidak hilang, "2026-12-02" tidak berubah jadi tanggal, dan isian yang
 * diawali = + - @ tidak dijalankan sebagai rumus. Angka tetap disimpan sebagai angka.
 */
function cell_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (Object.prototype.toString.call(v) === '[object Date]') return v;
  return "'" + String(v);
}
function fmt_(d) {
  if (typeof d === 'string') return d.replace(/^'/, '');
  if (Object.prototype.toString.call(d) === '[object Date]') {
    return Utilities.formatDate(d, SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  }
  return String(d);
}
function getSheet_(name) { var ss = SpreadsheetApp.getActive(); return ss.getSheetByName(name) || ss.insertSheet(name); }
function ensureHeaders_(sh, wanted) {
  var cur = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].filter(String) : [];
  var changed = false;
  wanted.forEach(function (h) {
    if (cur.indexOf(h) < 0) {
      cur.push(h); changed = true;
      if (h === 'diterima') { try { sh.getRange(2, cur.length, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('yyyy-mm-dd hh:mm:ss'); } catch (x) {} }
    }
  });
  if (changed) {
    try { if (cur.length > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), cur.length - sh.getMaxColumns()); } catch (x) {}
    sh.getRange(1, 1, 1, cur.length).setValues([cur]).setFontWeight('bold');
    sh.setFrozenRows(1);
    try { formatSheet_(sh); } catch (x) {}
  }
  return cur;
}
function logError_(msg, payload) {
  var sh = getSheet_('Log_Error');
  if (!sh.getLastRow()) sh.appendRow(['waktu', 'error', 'payload']);
  sh.appendRow([new Date(), String(msg).slice(0, 500), String(payload).slice(0, 2000)]);
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Jalankan sekali (dan lagi setelah memperbarui kode ini): membuat semua sheet dan zona waktu WIB. */
function setup() {
  try { SpreadsheetApp.getActive().setSpreadsheetTimeZone('Asia/Jakarta'); } catch (x) {}
  Object.keys(SHEETS).forEach(function (k) {
    var sh = getSheet_(SHEETS[k].name);
    var hs = ensureHeaders_(sh, COMMON.concat(SHEETS[k].cols));
    try { sh.getRange(2, hs.indexOf('diterima') + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('yyyy-mm-dd hh:mm:ss'); } catch (x) {}
  });
  if (!getSheet_('Log_Error').getLastRow()) getSheet_('Log_Error').appendRow(['waktu', 'error', 'payload']);
  try { selfTest(); } catch (x) { Logger.log('selfTest gagal: ' + x); }
  try { rapikanTampilan(); } catch (x) { Logger.log('rapikanTampilan gagal: ' + x); }
}

function selfTest() {
  var ss = SpreadsheetApp.getActive(), name = '_uji_sementara', res = [];
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  try {
    sh.getRange(1, 1, 1, 4).setValues([["'0812000123", "'2026-12-02", "'=1+1", 12345]]);
    var v = sh.getRange(1, 1, 1, 4).getValues()[0];
    res.push('No HP tetap teks: ' + (v[0] === '0812000123' ? 'OK' : 'GAGAL (' + v[0] + ')'));
    res.push('Tanggal tetap teks: ' + (v[1] === '2026-12-02' ? 'OK' : 'GAGAL (' + v[1] + ')'));
    res.push('Rumus tidak dijalankan: ' + (v[2] === '=1+1' ? 'OK' : 'GAGAL (' + v[2] + ')'));
    res.push('Angka tetap angka: ' + (typeof v[3] === 'number' ? 'OK' : 'GAGAL'));
  } finally { ss.deleteSheet(sh); }
  Logger.log(res.join('\n'));
  return res;
}

/* ===================== Tampilan tabel ===================== */
var RUPIAH = ['pendapatan_harian', 'omzet_harian', 'biaya_tenaga_kerja', 'biaya_produksi', 'op_sewa_lapak', 'op_internet', 'op_listrik',
              'op_parkir', 'op_kebersihan', 'op_total', 'pengeluaran_harian', 'pg_makan_minum', 'pg_belanja', 'pg_transport', 'pg_parkir',
              'pg_lainnya', 'pg_total', 'nilai_produk_lokal'];
var LEBAR = { id: 90, kunci: 120, diterima: 135, tanggal: 85, waktu_input: 135, email: 190, perangkat: 100, lat: 80, lng: 85, akurasi_m: 75,
              nama_pelaku: 150, nama_usaha: 160, nama: 160, jenis_usaha: 230, jenis_usaha_rinci: 150, kegiatan_usaha: 280, no_hp: 115,
              asal_desa: 130, asal_kabupaten: 130, asal_domisili: 130, metode_pembayaran: 190, metode_pengumpulan: 150, tujuan: 240,
              dom_desa: 120, dom_kecamatan: 120, dom_kabupaten: 130, pekerjaan: 160 };
var TEKS_PANJANG = ['jenis_usaha', 'kegiatan_usaha', 'metode_pembayaran', 'tujuan'];
var TEKNIS = ['id', 'kunci', 'perangkat'];

function formatSheet_(sh) {
  var lastCol = sh.getLastColumn();
  if (!lastCol) return;
  var heads = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var rows = Math.max(sh.getMaxRows(), 2), common = COMMON;
  var all = sh.getRange(1, 1, rows, lastCol);
  all.setFontFamily('Arial').setFontSize(10).setVerticalAlignment('middle').setFontColor('#1b1417');
  var hd = sh.getRange(1, 1, 1, lastCol);
  hd.setFontWeight('bold').setFontColor('#ffffff').setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
  sh.setRowHeight(1, 38);
  sh.setFrozenRows(1);
  heads.forEach(function (h, i) {
    var c = i + 1, key = String(h);
    var isCommon = common.indexOf(key) >= 0;
    sh.getRange(1, c).setBackground(isCommon ? '#6b5f64' : '#c8102e');
    if (LEBAR[key]) sh.setColumnWidth(c, LEBAR[key]); else sh.setColumnWidth(c, RUPIAH.indexOf(key) >= 0 ? 120 : 105);
    var body = sh.getRange(2, c, rows - 1, 1);
    if (RUPIAH.indexOf(key) >= 0) body.setNumberFormat('"Rp" #,##0').setHorizontalAlignment('right');
    else if (key === 'lat' || key === 'lng') body.setNumberFormat('0.000000').setHorizontalAlignment('right');
    else if (key === 'diterima') body.setNumberFormat('dd/mm/yyyy hh:mm:ss').setHorizontalAlignment('center');
    else if (key === 'tanggal' || key === 'waktu_input') body.setHorizontalAlignment('center');
    else if (['akurasi_m', 'umur', 'lama_usaha', 'rencana_lama_usaha', 'tk_dibayar', 'tk_tidak_dibayar', 'jumlah_transaksi', 'ukuran_rombongan',
              'frekuensi_kunjungan', 'lama_jam', 'lama_menit'].indexOf(key) >= 0) body.setHorizontalAlignment('center');
    else body.setHorizontalAlignment('left');
    body.setWrap(TEKS_PANJANG.indexOf(key) >= 0);
  });
  sh.getBandings().forEach(function (b) { b.remove(); });
  var bd = sh.getRange(1, 1, rows, lastCol).applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false);
  bd.setHeaderRowColor('#c8102e').setFirstRowColor('#ffffff').setSecondRowColor('#fdf1f2');
  heads.forEach(function (h, i) { sh.getRange(1, i + 1).setBackground(common.indexOf(String(h)) >= 0 ? '#6b5f64' : '#c8102e'); });
  sh.getRange(1, 1, rows, lastCol).setBorder(true, true, true, true, true, true, '#e5d5d8', SpreadsheetApp.BorderStyle.SOLID);
  try { if (!sh.getFilter()) sh.getRange(1, 1, rows, lastCol).createFilter(); } catch (x) {}
  heads.forEach(function (h, i) { if (TEKNIS.indexOf(String(h)) >= 0) { try { sh.hideColumns(i + 1); } catch (x) {} } });
  try { sh.setTabColor(sh.getName() === 'Log_Error' ? '#6b5f64' : '#c8102e'); } catch (x) {}
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Gebyar')
    .addItem('Rapikan tampilan tabel', 'rapikanTampilan')
    .addItem('Tampilkan kolom teknis', 'tampilkanKolomTeknis')
    .addItem('Cek sistem (selfTest)', 'jalankanSelfTest')
    .addToUi();
}
function rapikanTampilan() {
  var ss = SpreadsheetApp.getActive(), n = 0;
  Object.keys(SHEETS).forEach(function (k) { var sh = ss.getSheetByName(SHEETS[k].name); if (sh) { formatSheet_(sh); n++; } });
  var le = ss.getSheetByName('Log_Error'); if (le && le.getLastColumn()) { formatSheet_(le); n++; }
  try { ss.toast('Tampilan ' + n + ' sheet dirapikan.', 'Gebyar', 5); } catch (x) {}
}
function tampilkanKolomTeknis() {
  var ss = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(function (k) {
    var sh = ss.getSheetByName(SHEETS[k].name); if (!sh || !sh.getLastColumn()) return;
    sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].forEach(function (h, i) { if (TEKNIS.indexOf(String(h)) >= 0) sh.showColumns(i + 1); });
  });
}
function jalankanSelfTest() {
  var r = selfTest();
  try { SpreadsheetApp.getActive().toast(r.join(' | '), 'Hasil selfTest', 15); } catch (x) {}
}
