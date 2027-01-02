// Bahasa (Indonesia/English) dan tema (terang/gelap/sistem).

// kunci: [Indonesia, English]
const KAMUS = {
  "unduh.model": ["Model", "Model"],
  "unduh.ukuran": ["Ukuran", "Size"],
  "unduh.progres": ["Progres", "Progress"],
  "unduh.status": ["Status", "Status"],
  "menu.obrolan": ["Obrolan", "Chat"],
  "menu.model": ["Model", "Models"],
  "menu.cloud": ["Cloud", "Cloud"],
  "menu.perangkat": ["Perangkat", "Device"],
  "menu.setelan": ["Pengaturan", "Settings"],
  "tema.label": ["Tema", "Theme"],
  "tema.terang": ["Terang", "Light"],
  "tema.gelap": ["Gelap", "Dark"],
  "tema.sistem": ["Sistem", "System"],
  "bahasa.label": ["Bahasa", "Language"],

  "status.memeriksa": ["Memeriksa perangkat…", "Checking device…"],
  "status.siap": ["Siap", "Ready"],
  "status.gagal_memuat": ["Gagal memuat: {e}", "Failed to load: {e}"],
  "koneksi.online": ["● Online", "● Online"],
  "koneksi.offline": ["○ Offline", "○ Offline"],

  "model.semua": ["Semua model", "All models"],
  "model.terpasang": ["Model terpasang", "Installed models"],
  "model.impor": ["Impor dari file", "Import from file"],
  "model.katalog": ["Katalog", "Catalog"],
  "model.tidak_ada_cocok": [
    "Belum ada model katalog yang cocok. Impor file GGUF yang lebih kecil.",
    "No catalog model fits yet. Import a smaller GGUF file.",
  ],
  "model.kosong": ["Belum ada model. Unduh atau impor satu.", "No models yet. Download or import one."],
  "model.lisensi": ["{gb} GB, lisensi {lisensi}", "{gb} GB, {lisensi} license"],
  "model.aktif": ["sedang berjalan", "running"],
  "model.risiko": [
    "Bisa diunduh, tetapi mungkin gagal dijalankan.",
    "You can download it, but it may fail to run.",
  ],
  "label.disarankan": ["Disarankan", "Recommended"],
  "label.lambat": ["Bisa, tapi lambat", "Works, but slow"],
  "label.tidak_cocok": ["Tidak cocok", "Not suitable"],

  "tombol.unduh": ["Unduh", "Download"],
  "tombol.terpasang": ["Terpasang", "Installed"],
  "tombol.disk_penuh": ["Disk penuh", "Disk full"],
  "tombol.perlu_internet": ["Perlu internet", "Needs internet"],
  "tombol.tetap_unduh": ["Tetap unduh?", "Download anyway?"],
  "tombol.jalankan": ["Jalankan", "Run"],
  "tombol.hentikan": ["Hentikan", "Stop"],
  "tombol.hapus": ["Hapus", "Delete"],
  "tombol.yakin_hapus": ["Yakin hapus?", "Delete it?"],

  "proses.mengunduh": ["Mengunduh {nama}…", "Downloading {nama}…"],
  "proses.menghubungi": ["Menghubungi server…", "Contacting server…"],
  "proses.diunduh": ["{mb} MB diunduh", "{mb} MB downloaded"],
  "proses.selesai_unduh": ["{nama} selesai diunduh", "{nama} downloaded"],
  "proses.memuat": ["Memuat model…", "Loading model…"],
  "proses.uji": ["Menguji kecepatan…", "Testing speed…"],
  "proses.kecepatan": ["{alat} · {angka} token/dtk", "{alat} · {angka} tokens/s"],
  "proses.lambat": [" · Lambat, coba model lebih kecil", " · Slow, try a smaller model"],
  "proses.menghentikan": ["Menghentikan model…", "Stopping model…"],
  "proses.dihentikan": ["Model dihentikan", "Model stopped"],
  "proses.menghapus": ["Menghapus model…", "Deleting model…"],
  "proses.dihapus": ["Model dihapus", "Model deleted"],
  "proses.mengimpor": ["Mengimpor model…", "Importing model…"],
  "proses.diimpor": ["Model diimpor", "Model imported"],

  "perangkat.judul": ["Perangkat Anda", "Your device"],
  "perangkat.prosesor": ["Prosesor", "Processor"],
  "perangkat.ram": ["{total} GB, kosong {kosong} GB", "{total} GB, {kosong} GB free"],
  "perangkat.disk": ["Sisa disk", "Free disk"],
  "perangkat.tidak_terdeteksi": ["Tidak terdeteksi", "Not detected"],
  "perangkat.fitur": ["Fitur offline: {daftar}.", "Offline features: {daftar}."],
  "gpu.judul": ["Akselerasi GPU", "GPU acceleration"],
  "gpu.pakai": ["Gunakan GPU saat menjalankan model", "Use the GPU to run models"],
  "gpu.tidak_ada": ["GPU tidak terdeteksi. Model berjalan di CPU.", "No GPU detected. Models run on the CPU."],
  "gpu.terdeteksi": ["Terdeteksi: {daftar}.", "Detected: {daftar}."],
  "gpu.lemah": [
    " GPU bawaan ini mungkin tidak lebih cepat daripada CPU.",
    " This integrated GPU may not be faster than the CPU.",
  ],
  "gpu.ulang": ["Jalankan ulang model untuk menerapkan GPU.", "Restart the model to apply the GPU setting."],

  "chat.baru": ["Obrolan baru", "New chat"],
  "chat.catatan": [
    "Jalankan model di menu Model, atau pilih di menu Cloud. Jawaban AI bisa keliru.",
    "Run a model from Models, or pick one in Cloud. AI answers can be wrong.",
  ],
  "chat.model": ["Model", "Model"],
  "chat.pilih": ["Pilih model…", "Choose a model…"],
  "chat.offline": ["Offline (di perangkat)", "Offline (on device)"],
  "chat.online": ["Online (cloud)", "Online (cloud)"],
  "chat.konfirmasi": [
    "Obrolan ini akan dikirim ke penyedia cloud. Lanjutkan?",
    "This chat will be sent to the cloud provider. Continue?",
  ],
  "chat.lanjutkan": ["Lanjutkan", "Continue"],
  "chat.batal": ["Batal", "Cancel"],
  "chat.sumber_lokal": ["Sumber jawaban: model di perangkat", "Answer source: on-device model"],
  "chat.sumber_cloud": ["Sumber jawaban: {model} ({penyedia}, cloud)", "Answer source: {model} ({penyedia}, cloud)"],
  "chat.kosong": ["Apa yang bisa saya bantu?", "How can I help?"],
  "chat.pesan": ["Pesan", "Message"],
  "chat.tulis": ["Tulis pesan, Enter untuk kirim", "Type a message, Enter to send"],
  "chat.kirim": ["Kirim", "Send"],
  "chat.berhenti": ["Berhenti", "Stop"],
  "chat.anda": ["Anda", "You"],
  "chat.terlalu_panjang": ["Pesan terlalu panjang. Maksimal {batas} huruf.", "Message too long. Maximum {batas} characters."],
  "chat.memproses": ["Sedang memproses…", "Processing…"],
  "chat.menjawab": ["Sedang menjawab…", "Answering…"],
  "chat.tanpa_jawaban": ["(tidak ada jawaban)", "(no answer)"],
  "chat.menghentikan": ["Menghentikan…", "Stopping…"],
  "chat.diganti": ["Model diganti: {model}", "Model changed: {model}"],
  "chat.tunggu": ["Tunggu proses selesai, atau tekan Berhenti.", "Wait for it to finish, or press Stop."],
  "chat.memuat_lokal": ["Memuat model, mohon tunggu…", "Loading model, please wait…"],
  "chat.model_siap": ["Model siap.", "Model ready."],
  "chat.model_gagal": ["Model gagal dimuat. Lihat menu samping.", "Model failed to load. See the sidebar."],
  "chat.gagal": ["Obrolan gagal dimuat: {e}", "Chat failed to load: {e}"],

  "cloud.judul": ["Model cloud", "Cloud models"],
  "cloud.pakai_lokal": ["Pakai model perangkat", "Use device model"],
  "cloud.catatan": [
    "Tanpa unduh. Isi obrolan dikirim ke penyedia, dan sebagian model berbayar.",
    "No download needed. Chats are sent to the provider, and some models are paid.",
  ],
  "cloud.penyedia": ["Penyedia", "Provider"],
  "cloud.kunci": ["Tidak disimpan setelah aplikasi ditutup", "Not saved after the app closes"],
  "cloud.muat": ["Muat model", "Load models"],
  "cloud.cari": ["Cari model…", "Search models…"],
  "cloud.offline": ["Offline. Model cloud butuh internet.", "Offline. Cloud models need internet."],
  "cloud.memuat": ["Memuat daftar model…", "Loading model list…"],
  "cloud.jumlah": ["{n} model.", "{n} models."],
  "cloud.sebagian": [
    "Menampilkan {tampil} dari {n} model. Ketik untuk mencari.",
    "Showing {tampil} of {n} models. Type to search.",
  ],
  "cloud.pakai": ["Pakai", "Use"],
  "cloud.dipakai": ["Dipakai", "In use"],
  "cloud.gratis": ["{model} (gratis, dibatasi)", "{model} (free, limited)"],
};

// Teks dari backend Rust (berbahasa Indonesia) yang diterjemahkan di sini.
const DARI_RUST = [
  [/^Aplikasi tidak dikenal$/, "Unknown app"],
  [/^Pemeriksaan aplikasi terlalu lama$/, "Checking the app took too long"],
  [/^Isi API key dan pilih model di menu Cloud dulu$/, "Enter your API key and choose a model in Cloud first"],
  [/^(opencode|aider|goose|qwen) tidak bisa dijalankan: (.*)$/, "Could not start $1: $2"],
  [/^Model ini sedang diunduh$/, "This model is already downloading"],
  [/^Maksimal 3 unduhan sekaligus$/, "Up to 3 downloads at a time"],
  [/^Butuh RAM (.+) GB, perangkat ini (.+) GB\.$/, "Needs $1 GB RAM, this device has $2 GB."],
  [/^Butuh ruang disk sekitar (.+) GB\.$/, "Needs about $1 GB of disk space."],
  [/^Tutup aplikasi lain\. RAM kosong (.+) GB, perlu sekitar (.+) GB\.$/, "Close other apps. $1 GB RAM free, about $2 GB needed."],
  [/^Prosesor hanya (.+) core\.$/, "The processor has only $1 cores."],
  [/^Sesuai dengan perangkat ini\.$/, "Suits this device."],
  [/^Kelola berkas$/, "File management"],
  [/^Pencarian kata kunci$/, "Keyword search"],
  [/^Ringkasan dokumen$/, "Document summaries"],
  [/^Transkripsi$/, "Transcription"],
  [/^Penalaran dan analisis dokumen lanjutan$/, "Advanced reasoning and document analysis"],
  [/^Agen penuh$/, "Full agent"],
  [/^Analisis gambar$/, "Image analysis"],
  [/^Gagal menghubungi Hugging Face: (.*)$/, "Could not reach Hugging Face: $1"],
  [/^Repo model tidak valid$/, "Invalid model repository"],
  [/^Sumber model tidak diizinkan$/, "Model source is not allowed"],
  [/^Katalog model rusak: (.*)$/, "Model catalog is corrupted: $1"],
  [/^Nama file model tidak valid$/, "Invalid model file name"],
  [/^File terlalu kecil$/, "File is too small"],
  [/^File bukan model GGUF$/, "Not a GGUF model file"],
  [/^Model tidak ada di katalog$/, "Model is not in the catalog"],
  [/^URL model harus HTTPS$/, "Model URL must use HTTPS"],
  [/^Masih ada unduhan yang berjalan$/, "Another download is still running"],
  [/^Gagal mengunduh: (.*)$/, "Download failed: $1"],
  [/^Unduhan terputus: (.*)$/, "Download interrupted: $1"],
  [/^Path file tidak valid$/, "Invalid file path"],
  [/^Model dengan nama ini sudah ada$/, "A model with this name already exists"],
  [/^Gagal menyalin: (.*)$/, "Copy failed: $1"],
  [/^Belum ada model yang berjalan$/, "No model is running"],
  [/^Memori model penuh\. Ketik "lanjutkan" untuk meneruskan\.$/, 'Model memory is full. Type "continue" to carry on.'],
  [/^Model gagal dimuat\. RAM mungkin tidak cukup\.(.*)$/, "Model failed to load. There may not be enough RAM. Try turning off the GPU if it is on."],
  [/^Pemuatan model dibatalkan.*$/, "Model loading was cancelled"],
  [/^File model tidak ditemukan$/, "Model file not found"],
  [/^llama-server tidak bisa dijalankan: (.*)$/, "Could not start llama-server: $1"],
  [/^Waktu memuat model habis\..*$/, "Model loading timed out. Try a smaller model."],
  [/^Uji kecepatan gagal: (.*)$/, "Speed test failed: $1"],
  [/^Data kecepatan tidak tersedia$/, "Speed data is unavailable"],
  [/^Pesan gagal dikirim: (.*)$/, "Failed to send message: $1"],
  [/^Penyedia tidak dikenal$/, "Unknown provider"],
  [/^API key ditolak\..*$/, "API key rejected. Check your key."],
  [/^Saldo di penyedia tidak cukup\.$/, "Insufficient balance with the provider."],
  [/^Model tidak tersedia\..*$/, "Model unavailable. Choose another one."],
  [/^Batas pemakaian tercapai\..*$/, "Usage limit reached. Try again later."],
  [/^Penyedia menolak permintaan \(kode (.+)\)\.$/, "The provider rejected the request (code $1)."],
  [/^Gagal terhubung: (.*)$/, "Connection failed: $1"],
  [/^Daftar model tidak terbaca$/, "Could not read the model list"],
  [/^Koneksi terputus: (.*)$/, "Connection lost: $1"],
  [/^Memori model penuh\..*$/, 'Model memory is full. Type "continue" to carry on.'],
  [/^Gagal menghubungi Hugging Face: (.*)$/, "Could not reach Hugging Face: $1"],
  [/^Repo model tidak valid$/, "Invalid model repository"],
  [/^Sumber model tidak diizinkan$/, "Model source is not allowed"],
  // Agent
  [/^Pemeriksaan OpenCode terlalu lama$/, "Checking OpenCode took too long"],
  [/^Menjalankan agent baru didukung di Windows$/, "Running agents is only supported on Windows for now"],
  [/^Folder proyek tidak ditemukan$/, "Project folder not found"],
  [/^Model ini tidak mendukung pemanggilan alat$/, "This model does not support tool calling"],
  [/^Konteks minimal 32\.768\..*$/, "Context must be at least 32,768. Raise it in Settings, then restart the model."],
  [/^OpenCode tidak bisa dijalankan: (.*)$/, "Could not start OpenCode: $1"],
  // Server, lokasi model, dan riwayat
  [/^Port (\d+) sedang dipakai program lain\..*$/, "Port $1 is used by another program. Close it and try again."],
  [/^Deteksi GPU terlalu lama$/, "GPU detection took too long"],
  [/^Deteksi GPU gagal$/, "GPU detection failed"],
  [/^Tunggu atau jeda unduhan sebelum mengubah lokasi$/, "Wait for or pause downloads before changing the location"],
  [/^Lokasi folder tidak valid$/, "Invalid folder location"],
  [/^Folder ini tidak bisa ditulisi\..*$/, "This folder is not writable. Choose another one."],
  [/^Folder model tidak bisa diakses\..*$/, "Cannot access the model folder. Check its location in Settings."],
  [/^Gagal memindahkan model: (.*)$/, "Could not move models: $1"],
  [/^Kunci riwayat gagal diakses: (.*)$/, "Could not access the history key: $1"],
  [/^Kunci riwayat rusak$/, "The history key is corrupted"],
  [/^Enkripsi riwayat gagal$/, "History encryption failed"],
  [/^Riwayat tidak bisa dibuka dengan kunci ini$/, "History cannot be opened with this key"],
  [/^Riwayat gagal diakses: (.*)$/, "Could not access history: $1"],
  [/^Riwayat rusak: (.*)$/, "History is corrupted: $1"],
  [/^Gagal membuka browser: (.*)$/, "Could not open the browser: $1"],
];

function ambil(kunci, bawaan) {
  try {
    return localStorage.getItem(kunci) ?? bawaan;
  } catch {
    return bawaan;
  }
}

function simpan(kunci, nilai) {
  try {
    localStorage.setItem(kunci, nilai);
  } catch {}
}

export let bahasa = ambil("orcheflow-bahasa", "id") === "en" ? "en" : "id";
let tema = ambil("orcheflow-tema", "sistem");

export function t(kunci, isi = {}) {
  const teks = KAMUS[kunci]?.[bahasa === "en" ? 1 : 0] ?? kunci;
  return teks.replace(/\{(\w+)\}/g, (asli, nama) => isi[nama] ?? asli);
}

/** Terjemahkan teks atau pesan error dari backend. */
export function dariRust(pesan) {
  const teks = String(pesan);
  if (bahasa === "id") return teks;
  const cocok = DARI_RUST.find(([pola]) => pola.test(teks));
  return cocok ? teks.replace(cocok[0], cocok[1]) : teks;
}

// Isi semua elemen bertanda data-i18n di halaman.
function terapkanBahasa() {
  document.documentElement.lang = bahasa;
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of document.querySelectorAll("[data-i18n-label]")) el.label = t(el.dataset.i18nLabel);
  for (const el of document.querySelectorAll("[data-i18n-title]")) {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute("aria-label", el.title);
  }
  document.getElementById("progres-bar")?.setAttribute("aria-label", bahasa === "en" ? "Download progress" : "Progres unduhan");
  // Teks layar obrolan kosong dipakai oleh CSS.
  document.documentElement.style.setProperty("--teks-kosong", JSON.stringify(t("chat.kosong")));
}

const sistemGelap = window.matchMedia("(prefers-color-scheme: dark)");

function terapkanTema() {
  const gelap = tema === "gelap" || (tema === "sistem" && sistemGelap.matches);
  document.documentElement.dataset.theme = gelap ? "dark" : "light";
}

function tandaiPilihan() {
  for (const el of document.querySelectorAll("[data-tema]")) el.setAttribute("aria-pressed", el.dataset.tema === tema);
  for (const el of document.querySelectorAll("[data-bahasa]")) el.setAttribute("aria-pressed", el.dataset.bahasa === bahasa);
}

for (const el of document.querySelectorAll("[data-tema]")) {
  el.addEventListener("click", () => {
    tema = el.dataset.tema;
    simpan("orcheflow-tema", tema);
    terapkanTema();
    tandaiPilihan();
  });
}

for (const el of document.querySelectorAll("[data-bahasa]")) {
  el.addEventListener("click", () => {
    bahasa = el.dataset.bahasa;
    simpan("orcheflow-bahasa", bahasa);
    terapkanBahasa();
    tandaiPilihan();
    window.dispatchEvent(new Event("bahasa-berubah"));
  });
}

sistemGelap.addEventListener("change", terapkanTema);
terapkanTema();
terapkanBahasa();
tandaiPilihan();
