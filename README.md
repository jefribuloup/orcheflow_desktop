# OrcheFlow Desktop

Aplikasi desktop **Agentic AI Workflow** yang dapat berjalan offline, termasuk di perangkat tanpa GPU dengan RAM 8 GB. Dibangun dengan Tauri.

> **Status:** tahap perencanaan. Fitur, struktur folder, dan perintah di bawah adalah rancangan.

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

## Struktur folder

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

Perintah ini berlaku setelah kerangka proyek dibuat.

```bash
npm install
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

- [ ] Kerangka Tauri dan antarmuka dari prototipe
- [ ] Bundel Tailwind dan font agar tidak memakai CDN
- [ ] Cek spesifikasi dan rekomendasi model
- [ ] Unduh dan impor model
- [ ] Chat offline
- [ ] Ringkasan dokumen dan OCR
- [ ] Transkripsi audio
- [ ] Mode online untuk fitur berat

© 2026 LONTARA ACCA SYSTEMS. All rights reserved
