/**
 * Tambahkan fungsi doGet(e) ini ke bagian bawah berkas apps-script/Code.gs
 * agar Dashboard Web dapat membaca data terbaru secara otomatis (auto-update)
 * TANPA mengekspos kolom sensitif (no_hp, email, perangkat).
 *
 * Setelah menempelkan kode ini:
 * 1. Deploy > Manage deployments > Edit (ikon pensil)
 * 2. Version: New version > Deploy
 * 3. Salin URL /exec dan tempel di Pengaturan Sinkronisasi Dashboard (atau js/config.js)
 */
function doGet(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetNames = ['Identitas_Usaha', 'Karakteristik_Usaha', 'Pengunjung'];
  var result = {
    ok: true,
    app: 'Gebyar Semarak Merah Putih',
    v: 4,
    generatedAt: new Date().toISOString(),
    spreadsheetUrl: ss.getUrl(),
    gids: {},
    sheets: {}
  };

  var TEST_EMAILS = {
    'test@gmail.com': true,
    'belajarbersama2903@gmail.com': true,
    'ucupm911@gmail.com': true
  };

  sheetNames.forEach(function(name) {
    var sh = ss.getSheetByName(name);
    if (!sh) {
      result.sheets[name] = [];
      return;
    }
    result.gids[name] = sh.getSheetId();
    var values = sh.getDataRange().getValues();
    if (values.length < 2) {
      result.sheets[name] = [];
      return;
    }

    var headers = values[0];
    var rows = [];
    for (var r = 1; r < values.length; r++) {
      var rowArr = values[r];
      var hasContent = rowArr.some(function(cell) { return cell !== '' && cell !== null; });
      if (!hasContent) continue;

      var raw = {};
      for (var c = 0; c < headers.length; c++) {
        raw[headers[c]] = rowArr[c];
      }

      var email = String(raw.email || '').trim().toLowerCase();
      var nama = String(raw.nama_pelaku || raw.nama || '').trim().toLowerCase();
      var usaha = String(raw.nama_usaha || '').trim().toLowerCase();
      var isTest = Boolean(
        TEST_EMAILS[email] ||
        email.indexOf('test') !== -1 ||
        nama === 'test' || nama === 'aku' || nama === 'hhh' ||
        usaha === 'test' || usaha === 'aku' || usaha === 'uuuh'
      );

      // Hash email di server agar relasi Identitas <-> Karakteristik tetap jalan tanpa membuka email asli
      var usahaKey = '';
      if (email) {
        var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email);
        usahaKey = digest.slice(0, 5).map(function(b) {
          return ('0' + (b & 0xFF).toString(16)).slice(-2);
        }).join('');
      }

      var clean = {
        _row: r + 1,
        _is_test: isTest,
        id: String(raw.id || ''),
        usaha_key: usahaKey,
        tanggal: raw.tanggal instanceof Date ? Utilities.formatDate(raw.tanggal, 'Asia/Jakarta', 'yyyy-MM-dd') : String(raw.tanggal || '').slice(0, 10),
        waktu_input: raw.waktu_input instanceof Date ? Utilities.formatDate(raw.waktu_input, 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') : String(raw.waktu_input || '')
      };

      for (var c2 = 0; c2 < headers.length; c2++) {
        var h = headers[c2];
        // Saring kolom sensitif (no_hp, email, perangkat, kunci, diterima)
        if (h === 'id' || h === 'kunci' || h === 'email' || h === 'no_hp' || h === 'perangkat' || h === 'diterima' || h === 'tanggal' || h === 'waktu_input') {
          continue;
        }
        var val = rowArr[c2];
        clean[h] = (val === null || val === undefined) ? '' : val;
      }
      rows.push(clean);
    }
    result.sheets[name] = rows;
  });

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}
