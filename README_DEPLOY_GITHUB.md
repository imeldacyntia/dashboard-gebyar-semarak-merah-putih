# Panduan Deploy Dashboard ke GitHub Pages & Auto-Update Spreadsheet

## 1. Perbarui Google Apps Script (Agar Auto-Update Aman)
1. Buka Google Spreadsheet data survei -> **Extensions > Apps Script**.
2. Salin seluruh isi file `apps-script/doGet_snippet.gs` dan tempel di bagian paling bawah `Code.gs`.
3. Klik **Deploy > Manage deployments > Edit (ikon pensil) > Version: New version > Deploy**.
4. Salin URL `/exec` Anda (sama dengan `APPS_SCRIPT_URL` di `js/config.js`).

## 2. Unggah ke Repositori GitHub
Salin file berikut ke repositori `bps-bengkulutengah/Gebyar-semarak-merahputih`:
- `dashboard.html` -> root repositori
- `css/dashboard.css` -> folder `css/`
- `js/dashboard.js` dan `js/dashboard-data.js` -> folder `js/`

## 3. Atur URL Live di Dashboard
1. Buka `https://bps-bengkulutengah.github.io/Gebyar-semarak-merahputih/dashboard.html`.
2. Klik tombol **Pengaturan Live** di pojok kanan atas, masukkan URL `/exec` Apps Script Anda, lalu aktifkan **Auto-Refresh (60 dtk)**.
3. Saat ada pelaku usaha atau pengunjung baru mengisi kuesioner, dashboard akan otomatis memperbarui grafik dan tabel.
