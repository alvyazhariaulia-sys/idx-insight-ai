# IDX Insight AI — Dashboard Business Intelligence berbasis AI

Dashboard BI untuk data **Bursa Efek Indonesia (BEI)**, dibuat sebagai **Progressive Web App (PWA)** murni JavaScript (HTML + CSS + JS + Apache ECharts). Tidak perlu instalasi, database, atau backend.

**Live demo:** https://alvyazhariaulia-sys.github.io/idx-insight-ai/

Dibuat oleh **Alvy Azhari Aulia (241111015)**, Sistem Informasi, Universitas Widyatama.

## Deploy & update data otomatis
Aplikasi ini statis dan di-hosting gratis di **GitHub Pages**. Data diperbarui otomatis oleh **GitHub Actions** (`.github/workflows/deploy.yml`):

| Kapan | Yang terjadi |
|---|---|
| Setiap ada perubahan file (push ke `main`) | Aplikasi langsung di-deploy ulang |
| Senin–Jumat 17.30 WIB | `tools/update_data.py` mengambil data terbaru, menyimpannya ke `data/`, lalu men-deploy ulang |
| Kapan saja (tab **Actions ▸ Update data & deploy ▸ Run workflow**) | Update data manual |

Sumber data yang diperbarui otomatis:
- **Ringkasan Saham & Ringkasan Broker** dari idx.co.id (endpoint `GetStockSummary` dan `GetBrokerSummary`, sumber yang sama dengan file Excel Ringkasan Perdagangan BEI).
- **IDX Daily Statistics** (PDF resmi harian BEI) diunduh lalu diekstrak oleh `tools/parse_daily_stats.py` menjadi `data/daily_stats.js`, untuk halaman *Statistik Harian BEI*.
- **Riwayat harga 1 tahun IHSG (^JKSE), saham LQ45 (.JK), dan kurs USD/IDR** dari Yahoo Finance, untuk halaman *Tren IHSG & LQ45*.

Kalau salah satu sumber gagal diakses (misalnya idx.co.id memblokir server GitHub), data terakhir yang berhasil tetap dipakai, sehingga dashboard tidak pernah kosong. Status setiap sumber terlihat di tooltip penanda **⟳ Update** di kanan atas. Daftar efek margin, LQ45, dan liquidity provider hanya dirilis BEI dalam bentuk lampiran pengumuman bulanan, jadi bagian itu diperbarui manual lewat `tools/etl.py`.

Cara mengaktifkan di repository baru:
1. Upload semua file ke branch `main`, dengan `index.html` di folder paling atas.
2. **Settings ▸ Pages ▸ Build and deployment ▸ Source: GitHub Actions**.
3. **Actions ▸ Update data & deploy ▸ Run workflow** untuk update data pertama. Sekitar 2 menit kemudian aplikasi tersedia di `https://alvyazhariaulia-sys.github.io/idx-insight-ai/` lewat HTTPS, lengkap dengan service worker, sehingga bisa di-install sebagai PWA.

## Cara menjalankan secara lokal
**Cara 1 — paling cepat:** ekstrak zip, lalu klik dua kali `index.html` (Chrome / Edge / Firefox). Seluruh dashboard dan AI Lokal langsung jalan, juga tanpa internet.

**Cara 2 — mode PWA penuh (bisa di-install & offline):**
- Windows: klik dua kali `start-server.bat`
- Mac/Linux: `./start-server.sh`
- Lalu buka http://localhost:8080 → klik tombol **⤓ Install App** di kanan atas (atau ikon install di address bar).

Server lokal butuh Python (`python -m http.server 8080`); kalau tidak ada Python, script memakai `npx serve` (Node.js).

## Isi dashboard
| Halaman | Isi |
|---|---|
| Ringkasan Pasar | KPI, ringkasan otomatis AI, peta pasar (treemap), breadth, kinerja sektor, top gainers/losers/teraktif |
| Sektor | Nilai transaksi, kapitalisasi, breadth & tabel per sektor IDX-IC |
| Aliran Dana Asing | Top net buy/sell asing, net asing per sektor |
| Broker | Ranking 20 broker, kurva konsentrasi + HHI, ukuran order vs frekuensi |
| Margin & Short Selling | Tren daftar efek margin Jan–Nov 2026, efek masuk/keluar, sebaran sektor, short selling |
| Screener Saham | Filter, urut, ekspor CSV, klik untuk detail saham |
| Statistik Harian BEI | Data resmi PDF IDX Daily Statistics: candlestick IHSG, net asing harian, nilai transaksi, peta panas indeks sektor, sebaran saham, penggerak IHSG, IHSG vs ASEAN, PER |
| Tren IHSG & LQ45 | Grafik IHSG 1 tahun, return saham LQ45, kurs USD/IDR (update otomatis harian) |
| AI Lab | K-Means clustering, deteksi anomali, skor likuiditas AI |
| Asisten AI | Chat bahasa Indonesia tentang data |

## AI yang digunakan
1. **AI Lokal (selalu aktif, tanpa API key):**
   - K-Means clustering (k-means++, z-score) untuk segmentasi saham
   - Deteksi anomali robust z-score (median/MAD)
   - Skor likuiditas gabungan (0–100)
   - Natural Language Generation untuk ringkasan pasar otomatis
   - Mesin tanya-jawab berbasis intent (contoh: "top 10 gainers sektor energi", "bandingkan BBCA vs BBRI")
2. **LLM (opsional):** Google Gemini, Groq, OpenAI, OpenRouter, atau Anthropic Claude. Buka *Asisten AI → Pengaturan Model AI*, pilih penyedia, tempel API key, lalu klik **Simpan**. Tombol **Ambil daftar model** menampilkan model yang tersedia untuk key tersebut. Dashboard mengirim ringkasan data sebagai konteks (pola *retrieval-augmented generation*), jadi LLM menjawab berdasarkan data BEI. Key hanya disimpan di localStorage browser. Jika panggilan gagal, jawaban otomatis beralih ke AI Lokal.

## Sumber data
File resmi BEI (idx.co.id): Ringkasan Saham & Ringkasan Broker 23 Des 2026, Daftar Saham & Daftar Efek Liquidity Provider 24 Des 2026, 12 Pengumuman Daftar Efek Margin & Short Selling (Jan–Des 2026), Pengumuman Evaluasi Indeks LQ45 & IDX80 (mayor Okt 2026, insidental Nov 2026), dan 43 PDF IDX Daily Statistics (26 Okt – 23 Des 2026).

## Struktur
```
index.html              halaman utama
manifest.webmanifest    manifest PWA
sw.js                   service worker (cache offline)
css/style.css           tampilan (tema terang/gelap)
js/model.js             model data & agregasi
js/ai-local.js          AI lokal: clustering, anomali, scoring, NLG, Q&A
js/ai-llm.js            konektor LLM
js/app.js               UI, chart, routing
data/data.js            dataset hasil ETL
vendor/echarts.min.js   Apache ECharts 5.6 (lokal, supaya bisa offline)
tools/etl.py            script pengolahan file Excel/lampiran BEI → data.js (versi awal)
tools/etl_update.py     perbarui data.js dari Ringkasan Saham/Broker, Daftar Saham, LP, lampiran margin & evaluasi LQ45/IDX80 terbaru
tools/parse_daily_stats.py  ekstrak PDF IDX Daily Statistics → data/daily_stats.js
tools/update_data.py    updater harian (idx.co.id + Yahoo Finance), dijalankan GitHub Actions
data/history.js         riwayat harga IHSG, LQ45, USD/IDR
.github/workflows/      workflow update data & deploy GitHub Pages
```

*Catatan: dashboard ini untuk edukasi & analisis data, bukan rekomendasi investasi. Nilai transaksi asing adalah estimasi (volume × harga penutupan).*
