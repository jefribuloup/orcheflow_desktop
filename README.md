# OrcheFlow Desktop

OrcheFlow Desktop: aplikasi AI chat desktop yang berjalan offline maupun online, dengan rekomendasi model sesuai spesifikasi perangkat.

> **Status:** dalam pengembangan.

## Fitur saat ini

Perangkat dan model:

- Cek CPU, RAM, GPU, dan disk, lalu rekomendasi model sesuai perangkat.
- Katalog bawaan dan pencarian model Hugging Face, dengan saran nama merek (tanpa logo resmi).
- Unduh maksimal 3 sekaligus dengan tabel progres, jeda, lanjutkan, dan batalkan.
- Impor dan hapus model GGUF, serta lokasi folder model bisa diubah.
- Menjalankan model lewat llama.cpp (paket Vulkan), dengan pilihan GPU dan panjang konteks.
- Server lokal di `127.0.0.1:11535` dengan API key lokal dan `--jinja` (persiapan sambungan agent).

Obrolan:

- Offline di perangkat, atau online lewat OpenRouter, Google Gemini, dan NVIDIA.
- API key milik pengguna (Bring Your Own Key), disimpan hanya di memori.
- Jawaban berformat rapi (judul, daftar, tabel, blok kode) dengan efek ketik halus.
- Lampiran gambar atau audio untuk model yang mendukung (`mmproj`).
- Tombol salin, dengarkan, suka, tidak suka, dan ulangi pada tiap pesan.
- Riwayat di SQLite lokal, terenkripsi AES-256-GCM (kunci di Windows Credential Manager).
- Pilihan model terakhir diingat.

Antarmuka:

- Tema terang/gelap/sistem dan dua bahasa (Indonesia/English).
- Preloader, ikon menu, dan shimmer pada menu aktif.
- Muat ulang halaman (F5, Ctrl+R) dimatikan.

## Lanjutan pengembangan (mulai dari sini)

Status diperiksa dari kode di repo pada 2 Januari 2027. Ada di kode belum berarti sudah diuji.

### Sambungan ke agent (seperti menu Apps di Ollama)

Tahap A (port tetap, API key, salin pengaturan):

- [x] `runtime.rs`, `Cargo.toml`, `lib.rs`
- [x] GPU: paket Vulkan di `unduh-binaries.ps1` dan saran GPU di `app.js`
- [x] `index.html` dan `app.js`: tombol "Salin pengaturan sambungan", info spek, peringatan konteks

Tahap B:

- [ ] **Berikutnya:** tes OpenCode atau Cline dengan model asli di Windows

Tahap C (tab **Apps**, OpenCode):

- [x] `agen.rs`, `lib.rs`, `index.html`, `input.css`, `app.js`, `i18n.js`
- [ ] Uji tombol **Jalankan** di Windows

Syarat: server hanya di `127.0.0.1` dengan API key; model mendukung tool calling; konteks minimal 32.768
untuk agent coding; izin pengguna sebelum memasang agent atau mengubah konfigurasinya; buat cadangan dan
tombol kembalikan; tampilkan batasan perangkat (perkiraan RAM minimal 16 GB, lebih baik dengan GPU);
nama agent berupa teks tanpa logo kecuali ada izin.

### Belum dikerjakan

- Lengkapi `src-tauri/icons/` dan `src/assets/logo.png` di repo; commit `Cargo.lock` dan `package-lock.json`.
- Cek sisa disk pada drive folder model, bukan `LOCALAPPDATA` (`hardware.rs`).
- Perbaiki pesan hasil pencarian dan minta konfirmasi untuk model yang tidak muat (`app.js`).
- Verifikasi SHA256 unduhan (`models.rs`).
- Matikan `llama-server` jika aplikasi crash; simpan log-nya.
- Tombol Berhenti sebelum token pertama, dan timeout request cloud.
- Beri tahu jika jawaban cloud masih terpotong setelah 3 kali sambung otomatis.
- Uji model cloud saat dipilih, lalu sembunyikan yang tidak berfungsi.
- Suara ke teks dengan whisper.cpp.
- Video (cuplikan gambar dengan FFmpeg ditambah transkrip suara).
- Pencarian isi dokumen lokal (ditunda).

### Gambar (sebagian sudah ada)

Sudah ada: `mmproj` diunduh bersama model hasil pencarian, dijalankan dengan `--mmproj`, dan bisa dilampirkan di obrolan.

Perlu dilengkapi atau dipastikan:

- Model katalog (`catalog/models.json`) belum menyertakan `mmproj`.
- Analisis di tab Perangkat: mampu atau tidak membaca gambar, beserta alasannya.
- Uji nyata di perangkat RAM 8 GB.

### Perlu diuji

- Jeda, lanjutkan, dan batalkan unduhan.
- Vulkan di PC dengan GPU.
- API key lokal dan `--jinja` dengan `llama-server` asli.
- Lampiran gambar dan audio.
- Pindah lokasi folder model.
- Installer (`npm run tauri build`) di PC lain, termasuk saat offline.

### Versi llama.cpp

Pernah terpasang di PC pengembang: `1.2.0-dev (build 13852)`. Skrip unduh masih mengambil rilis terbaru;
kunci versinya setelah lolos uji.

### Cara kerja dengan asisten AI

- Satu file skrip per aba-aba ("lanjut"), berupa file, bukan ZIP.
- Sebutkan lokasi simpan, penjelasan singkat.
- Jangan ubah dua baris `source(none)` / `@source` di awal `src/lib/input.css`.
- Teks baru di antarmuka harus dua bahasa.
- Periksa kode terbaru di repo sebelum mengubah.
- Jelaskan dengan jujur apa yang sudah dan belum diuji.

## Rencana jangka panjang

Agentic AI Workflow: pemakaian alat (berkas dan dokumen), alur kerja multi-langkah, dan persetujuan pengguna sebelum tindakan berisiko.

## Tujuan

- Aplikasi tetap terbuka dan bisa dipakai di perangkat berspesifikasi rendah.
- Spesifikasi perangkat dicek sebelum model AI diunduh.
- Pengguna mendapat rekomendasi model sesuai kemampuan perangkatnya.
- Data diproses di perangkat pengguna saat mode offline.

## Alur saat pertama dibuka

1. Cek CPU, total RAM, RAM kosong, GPU, dan sisa disk.
2. Tentukan kelas perangkat.
3. Tampilkan rekomendasi model, ukuran unduhan, lisensi, dan fitur yang tersedia.
4. Unduh model pilihan, atau impor dari file lokal (flashdisk).
5. Uji kecepatan. Jika terlalu lambat, sarankan model yang lebih kecil.

## Kelas perangkat (perkiraan awal, perlu diuji)

| Kelas    | Spesifikasi    | Rekomendasi model                       | Fitur offline                              |
| -------- | -------------- | --------------------------------------- | ------------------------------------------ |
| Lite     | RAM < 8 GB     | Tanpa LLM, atau LFM3-1.7B               | Kelola berkas, OCR, pencarian kata kunci   |
| Standar  | RAM 8 GB, CPU  | LFM3-1.7B, Gemma 4 E2B, Qwen3.5-4B      | Chat, ringkasan dokumen, transkripsi       |
| Menengah | RAM 16 GB      | Qwen3.5-9B                              | Penalaran dan analisis dokumen lebih baik  |
| Pro      | GPU 24 GB      | Nemotron 3.5 Bolt 74B, Qwen3.8-27B      | Agen penuh dan analisis gambar             |

Pembuatan gambar, video, musik, dan 3D memerlukan mode online pada kelas Lite dan Standar.

## Lisensi model

| Model              | Lisensi                                                      |
| ------------------ | ------------------------------------------------------------ |
| Qwen3.5-4B         | Apache 2.0                                                   |
| Gemma 4 E2B        | Apache 2.0                                                   |
| Nemotron 3 Nano 4B | NVIDIA Nemotron Open Model License                           |
| LFM3-1.7B          | LFM Open License v1.0 (gratis untuk pendapatan < US$10 juta) |

Periksa ulang lisensi di halaman resmi setiap model sebelum rilis.

## Teknologi

- **Tauri 2** (Rust) untuk aplikasi desktop
- **HTML, Tailwind CSS, JavaScript** untuk antarmuka
- **llama.cpp** untuk menjalankan model bahasa (format GGUF)
- **SQLite** untuk riwayat obrolan
- **whisper.cpp** untuk transkripsi suara (rencana)

## Struktur folder

```
orcheflow_desktop/
├── src/
│   ├── index.html
│   └── lib/
│       ├── app.js          # perangkat, model, unduhan
│       ├── chat.js         # obrolan dan riwayat
│       ├── cloud.js        # model cloud
│       ├── markdown.js     # tampilan jawaban
│       ├── merek.js        # saran merek model
│       ├── pemuat.js       # preloader
│       ├── i18n.js         # bahasa dan tema
│       └── input.css       # gaya (Tailwind)
├── src-tauri/
│   ├── src/                # main, lib, hardware, recommend, models,
│   │                       # jelajah, runtime, agen, cloud, riwayat
│   ├── binaries/           # llama-server (diunduh, tidak di-commit)
│   ├── capabilities/
│   ├── icons/
│   ├── build.rs
│   ├── Cargo.toml
│   └── tauri.conf.json
├── catalog/models.json
├── scripts/unduh-binaries.ps1
├── logo.png
└── package.json
```

## Persiapan pengembangan (Windows)

- Node.js LTS
- Rust (melalui rustup)
- Microsoft C++ Build Tools
- WebView2 Runtime

## Menjalankan

Unduh `llama-server` sekali sebelum menjalankan aplikasi.

```bash
npm install
powershell -ExecutionPolicy Bypass -File scripts\unduh-binaries.ps1
npm run tauri dev
```

Membuat installer:

```bash
npm run tauri build
```

### Tips untuk laptop RAM 8 GB

- Kompilasi Rust pertama memakan waktu lama. Tutup aplikasi lain saat build.
- Batasi beban kompilasi dengan `CARGO_BUILD_JOBS=2` jika laptop macet.
- Jangan menjalankan model AI saat build.
- Build rilis bisa dipindahkan ke GitHub Actions.

## Aturan repository

Jangan commit:

- File model (`*.gguf`, `*.bin`) dan binary besar
- `node_modules/`, `dist/`, `src-tauri/target/`
- `.env`, API key, dan kunci penandatanganan

Model disimpan di folder data aplikasi pada komputer pengguna.

## Tahapan

- [x] Kerangka Tauri dan antarmuka dari prototipe
- [x] Bundel Tailwind lokal (font memakai font bawaan Windows)
- [x] Cek spesifikasi dan rekomendasi model
- [x] Unduh dan impor model
- [x] Chat offline
- [ ] Ringkasan dokumen dan OCR
- [ ] Transkripsi audio
- [ ] Mode online untuk fitur berat

© 2026 PT. Lontara Acca Systems. All rights reserved
