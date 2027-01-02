# OrcheFlow Desktop

OrcheFlow Desktop: aplikasi AI chat desktop yang berjalan offline maupun online, dengan rekomendasi model sesuai spesifikasi perangkat.

> **Status:** dalam pengembangan.

## Fitur saat ini

- Cek spesifikasi perangkat dan rekomendasi model.
- Cari, unduh (maksimal 3 sekaligus), impor, dan hapus model GGUF.
- Obrolan offline lewat llama.cpp.
- Obrolan online lewat OpenRouter, Google Gemini, atau NVIDIA dengan API key milik pengguna.
- Riwayat obrolan di SQLite lokal, terenkripsi AES-256-GCM (kunci di Windows Credential Manager).
- Pencarian model Hugging Face yang disaring sesuai RAM, dengan saran nama merek (tanpa logo resmi).
- Lokasi folder model dan panjang konteks model offline bisa diatur di tab Pengaturan.
- Tema terang/gelap/sistem dan dua bahasa (Indonesia/English).

Perlu diuji: tombol jeda, lanjutkan, dan batalkan unduhan.

## Lanjutan pengembangan (mulai dari sini)

### Sedang dikerjakan: sambungan ke agent (seperti menu Apps di Ollama)

Tahap A (port tetap, API key, salin pengaturan):

- [ ] File 1: `src-tauri/src/runtime.rs`, `Cargo.toml` (port `11535`, API key lokal, `--jinja`, `info_sambungan`, `daftar_gpu_llama`)
- [ ] File 2: `src-tauri/src/lib.rs` (daftarkan perintah)
- [ ] GPU: `scripts/unduh-binaries.ps1` (paket Vulkan) dan `src/lib/app.js` (notifikasi jika masih CPU)
- [ ] **Berikutnya, file 3:** `src/index.html` (tombol "Salin pengaturan sambungan" dan info batasan perangkat)
- [ ] File 4: `src/lib/app.js` (status sesuai spek, peringatan konteks di bawah 32.768)

File 1, 2, dan GPU sudah dibuat, tetapi **belum ada di repo** saat catatan ini ditulis (2 Januari 2027).
Jika sudah dipasang (`info_sambungan` ada di `lib.rs`), centang. Jika belum, minta asisten membuatnya ulang.
Setelah memasangnya, jalankan ulang `scripts/unduh-binaries.ps1`.

Tahap B: tes satu agent dulu (OpenCode atau Cline).

Tahap C: tab **Apps** dengan tombol **Jalankan**.

Syarat:

- Port tetap, server hanya di `127.0.0.1`, dengan API key lokal.
- Model mendukung tool calling.
- Konteks minimal 32.768 untuk agent coding.
- Agent sudah terpasang, atau dipasang dengan persetujuan pengguna.
- Konfigurasi dibuat per agent dan dites satu per satu.
- Minta izin sebelum mengubah file konfigurasi, buat cadangan, dan sediakan tombol kembalikan.
- Tampilkan batasan perangkat (perkiraan: RAM minimal 16 GB, lebih baik dengan GPU).
- Nama agent ditulis sebagai teks, tanpa logo kecuali sudah ada izin.

### Diminta, belum ada di repo

- Lepas batas token jawaban cloud (`cloud.rs` masih `max_tokens: 1024`) dan sambung otomatis jika terpotong.
- Uji model cloud saat dipilih, lalu sembunyikan yang tidak berfungsi.

### Belum diuji

- Paket Vulkan di Windows dengan GPU asli.
- `--jinja` dan API key dengan `llama-server` asli.
- Dialog "Pilih folder" lokasi model.

### Setelahnya

Urutan fitur: **1. Gambar, 2. Suara, 3. Video.** Selesaikan dan uji satu tahap sebelum lanjut.

### Tahap 1: Gambar

- Perangkat dianalisa saat pertama dibuka, hasilnya tampil di tab Perangkat.
- Perangkat mampu: `mmproj` ikut terunduh, model dijalankan dengan `--mmproj`, dan ada tombol lampirkan gambar.
- Perangkat low spec: model tetap bisa untuk teks, disertai alasan mengapa gambar tidak memungkinkan.
- Model teks saja tetap tidak bisa membaca gambar.

Urutan file:

1. `src-tauri/src/recommend.rs` (menilai kemampuan perangkat)
2. `src-tauri/src/jelajah.rs` dan `catalog/models.json` (mencari `mmproj`)
3. `src-tauri/src/models.rs` (unduh dan hapus bersama modelnya)
4. `src-tauri/src/runtime.rs` (jalankan dengan `--mmproj`)
5. `src/index.html`, `src/lib/app.js` (hasil analisa)
6. `src/lib/chat.js` dan pengirim pesan di Rust (lampirkan gambar)
7. `src-tauri/src/riwayat.rs`, `src/lib/i18n.js`

### Tahap 2: Suara

whisper.cpp mengubah suara menjadi teks, lalu teks diberikan ke model.

### Tahap 3: Video

FFmpeg mengambil cuplikan gambar, ditambah transkrip suara. Gerakan detail bisa terlewat.

### Perkiraan spesifikasi (belum diuji)

| Fitur  | Perkiraan                          |
| ------ | ---------------------------------- |
| Suara  | RAM 8 GB, whisper model kecil      |
| Gambar | RAM 8 GB, agak lambat tanpa GPU    |
| Video  | RAM 16 GB, disarankan dengan GPU   |

### Versi llama.cpp

Terpasang di PC pengembang: `1.2.0-dev (build 13852, commit 9bee00577)`, Windows x86_64.
Setelah diuji lancar, kunci versi ini di `scripts/unduh-binaries.ps1` (saat ini masih mengunduh yang terbaru).

### Cara kerja dengan asisten AI

- Satu file skrip per aba-aba ("lanjut"), berupa file, bukan ZIP.
- Sebutkan lokasi simpan, penjelasan singkat.
- Jangan ubah dua baris `source(none)` / `@source` di awal `src/lib/input.css`.
- Teks baru di antarmuka harus dua bahasa.
- Periksa kode terbaru di repo sebelum mengubah, karena file yang sudah dikirim belum tentu sudah di-commit.
- Jelaskan dengan jujur apa yang sudah dan belum diuji.

### Ditunda

Pencarian isi dokumen lokal.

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
- **whisper.cpp** untuk transkripsi suara

## Struktur folder (rancangan awal)

```
orcheflow-desktop/
├── src/                     # antarmuka
│   ├── components/
│   ├── pages/
│   ├── lib/                 # i18n, tema, panggilan ke Rust
│   └── assets/fonts/        # font lokal
├── src-tauri/               # sisi Rust
│   ├── src/
│   │   ├── main.rs
│   │   ├── lib.rs
│   │   ├── hardware.rs      # cek spesifikasi
│   │   ├── recommend.rs     # aturan rekomendasi model
│   │   ├── models.rs        # unduh, impor, hapus model
│   │   └── runtime.rs       # menjalankan model
│   ├── binaries/            # llama-server, whisper
│   ├── capabilities/        # izin Tauri
│   ├── icons/
│   ├── Cargo.toml
│   └── tauri.conf.json
├── catalog/models.json      # daftar model, ukuran, RAM minimum, lisensi
├── scripts/                 # unduh binary pendukung
├── package.json
├── .gitignore
└── README.md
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
- [ ] Bundel Tailwind dan font agar tidak memakai CDN
- [x] Cek spesifikasi dan rekomendasi model
- [x] Unduh dan impor model
- [x] Chat offline
- [ ] Ringkasan dokumen dan OCR
- [ ] Transkripsi audio
- [ ] Mode online untuk fitur berat

© 2026 PT. Lontara Acca Systems. All rights reserved
