# Dashboard & Infografis Gebyar Semarak Merah Putih 2026

Dashboard pemantauan dan infografis dinamis untuk **Survei Dampak Ekonomi Bazar UMKM & Kuliner** pada kegiatan **Gebyar Semarak Merah Putih 2026** (1–10 Desember 2026) oleh **Badan Pusat Statistik (BPS) Kabupaten Bengkulu Tengah**.

Proyek ini terhubung langsung ke Google Spreadsheet melalui **Google Apps Script** untuk menampilkan statistik harian pelaku usaha dan pengunjung secara *real-time*, sekaligus menyediakan poster infografis 3D siap cetak ukuran **A4 Portrait**.

---

## Tautan Proyek

- **Dashboard Live (Vercel):** https://bpsbengkulutengah-gebyar-semarak-merah-putih.vercel.app
- **Repositori GitHub:** https://github.com/imeldacyntia/dashboard-gebyar-semarak-merah-putih
- **Aplikasi Survei / Kuesioner:** https://bps-bengkulutengah.github.io/Gebyar-semarak-merahputih/

---

## Fitur Utama

### 1. Dashboard Interaktif
- **Ringkasan KPI Utama:** Menampilkan total dan rata-rata Pendapatan Harian, Pengeluaran Harian, Jumlah Transaksi, Jumlah Pengunjung Disurvei, Nilai Belanja Produk Lokal, serta Durasi Kunjungan.
- **Grafik Analitik Lengkap:**
  - Tren Pendapatan, Pengeluaran & Transaksi Harian
  - Komposisi Jenis Usaha Peserta Bazar
  - Nilai & Pembeli Produk Lokal Harian
  - Tingkat Kepuasan Pengunjung
  - Asal Domisili Pengunjung (Kabupaten/Kota) dengan normalisasi otomatis penulisan *Bengkulu Tengah*, *Kota Bengkulu*, kabupaten lain di Provinsi Bengkulu, dan *Luar Provinsi Bengkulu*
  - Rekap Karakteristik Usaha
- **Filter Data Harian Otomatis:** Opsi `Semua Tanggal` dan filter per hari otomatis terbuka mengikuti tanggal berjalan (1–10 Desember 2026) tanpa perlu ubah kode saat pergantian hari.
- **Filter Per Grafik:** Setiap kartu grafik memiliki dropdown tanggal masing-masing yang tersinkronisasi dengan filter utama.

### 2. Sinkronisasi Live Google Spreadsheet
- Mengambil data secara otomatis dari endpoint Web App Google Apps Script (`?action=dashboard`) saat halaman dibuka dan diperbarui otomatis setiap **60 detik**.
- Tombol **Perbarui Data** tersedia di header untuk sinkronisasi manual kapan saja.
- Menggunakan *fallback* data snapshot lokal (`js/dashboard-data.js`) jika koneksi ke server sedang terkendala.
- **Keamanan & Kebersihan Data:** Endpoint Apps Script dan dashboard otomatis menyaring baris uji coba (*testing*) serta tidak mengekspos kolom data pribadi sensitif (seperti nomor HP, email, nama pelaku/pengunjung, atau koordinat perangkat).

### 3. Infografis Poster 3D (Siap Cetak A4)
- Tab **Infografis** menampilkan poster visual 3D bertema Gebyar Semarak Merah Putih Kabupaten Bengkulu Tengah dengan angka yang mengikuti filter tanggal aktif.
- Tombol **Cetak / Simpan A4** mendukung unduhan gambar **PNG resolusi tinggi** maupun pencetakan/simpan **PDF 1 halaman A4 Portrait** dengan posisi elemen dan font `Poppins` yang terjaga.

---

## Struktur File Proyek

```text
.
├── index.html                  # Halaman utama aplikasi (Dashboard + Infografis)
├── dashboard.html              # Salinan halaman utama (kompatibilitas tautan langsung)
├── README.md                   # Dokumentasi proyek
├── css/
│   └── dashboard.css           # Gaya visual dashboard, tema poster 3D, dan aturan @media print A4
├── js/
│   ├── dashboard.js            # Logika sinkronisasi Apps Script, filter tanggal, Chart.js, & ekspor PNG/A4
│   └── dashboard-data.js       # Data snapshot lokal (fallback offline)
├── img/
│   ├── bengkulu-tengah-bazar-poster.jpg  # Ilustrasi 3D suasana bazar & Kantor Bupati Bengkulu Tengah
│   ├── phone-3d-checklist.png            # Ilustrasi HP 3D & pita merah-putih untuk panel Wajib Lapor
│   ├── corner-flower-ribbon.png          # Ornamen bunga tropis 3D & pita bendera sudut bawah
│   ├── logo-bps.png                      # Logo resmi BPS Kabupaten Bengkulu Tengah
│   └── ...                               # Aset gambar pendukung lainnya
└── apps-script/
    └── Kode.gs                 # Skrip Google Apps Script (doPost kuesioner & doGet ?action=dashboard)
```

> **Catatan:** Tersedia juga paket versi file tunggal (`index-tunggal-github.zip`) di mana seluruh CSS, JS, dan aset gambar sudah digabungkan ke dalam satu file `index.html`.

---

## Cara Deploy & Memperbarui

### A. Deploy di GitHub & Vercel (Otomatis)
1. Unggah atau *push* seluruh isi proyek (atau file `index.html` versi tunggal) ke cabang `main` pada repositori GitHub.
2. Vercel yang sudah terhubung ke repositori akan otomatis membangun dan menayangkan pembaruan ke URL produksi dalam hitungan detik.

### B. Pengaturan Google Apps Script (`Kode.gs`)
Jika suatu saat membuat deployment Apps Script baru:
1. Buka Google Spreadsheet data survei, lalu masuk ke menu **Extensions > Apps Script**.
2. Pastikan fungsi `doGet(e)` menangani parameter `action === 'dashboard'` untuk mengembalikan JSON dari sheet `Identitas_Usaha`, `Karakteristik_Usaha`, dan `Pengunjung`.
3. Klik **Deploy > Manage deployments > Edit > Version: New version > Deploy**, lalu salin URL `/exec` terbaru.
4. Perbarui nilai URL `/exec` pada konstanta default `appsScriptUrl` di `js/dashboard.js`.

---

## Kredit
© 2026 **BPS Kabupaten Bengkulu Tengah** — Gebyar Semarak Merah Putih.
