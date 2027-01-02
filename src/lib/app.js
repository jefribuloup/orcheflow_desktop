// Logika antarmuka OrcheFlow Desktop.

import { t, bahasa, dariRust } from "./i18n.js";

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const { open } = window.__TAURI__.dialog;

const $ = (id) => document.getElementById(id);

let rekomendasi = null;
let terpasang = [];
let berjalan = null; // nama file model yang sedang aktif
let sibuk = false;

// Pilihan GPU disimpan di perangkat. Bawaannya CPU.
let pakaiGpu = false;
try {
  pakaiGpu = localStorage.getItem("orcheflow-gpu") === "ya";
} catch {}

// Panjang konteks model offline, disimpan di perangkat.
let konteks = 4096;
try {
  konteks = Number(localStorage.getItem("orcheflow-konteks")) || 4096;
} catch {}

// Status disimpan sebagai fungsi agar ikut berganti saat bahasa diubah.
let statusKini = () => t("status.memeriksa");
const status = (teks) => {
  statusKini = teks;
  $("status").textContent = teks();
};

const angka = (nilai) =>
  nilai.toLocaleString(bahasa === "en" ? "en-US" : "id-ID", { maximumFractionDigits: 2 });

function buat(tag, teks = "", kelas = "") {
  const el = document.createElement(tag);
  el.textContent = teks;
  el.className = kelas;
  return el;
}

// Ikon (digambar oleh input.css) dipilih dari kunci teks tombol.
const IKON = {
  "tombol.unduh": "unduh",
  "tombol.tetap_unduh": "unduh",
  "tombol.terpasang": "terpasang",
  "tombol.jalankan": "jalankan",
  "tombol.hentikan": "hentikan",
  "tombol.hapus": "hapus",
};

function tombol(teks, aksi) {
  const el = buat("button", teks, "tombol");
  const kunci = Object.keys(IKON).find((k) => t(k) === teks);
  if (kunci) el.dataset.ikon = IKON[kunci];
  el.type = "button";
  el.disabled = sibuk;
  el.addEventListener("click", () => aksi(el));
  return el;
}

function baris(judul, keterangan, ...aksi) {
  const li = buat("li", "", "flex items-center justify-between gap-4 py-3");
  const info = buat("div", "", "min-w-0");
  info.append(
    buat("p", judul, "font-medium break-words"),
    buat("p", keterangan, "text-sm opacity-70"),
  );
  const grup = buat("div", "", "flex shrink-0 gap-2");
  grup.append(...aksi);
  li.append(info, grup);
  return li;
}

// "Microsoft Basic Display Adapter" hanyalah driver cadangan, bukan GPU yang bisa dipakai.
// Daftar GPU menurut llama-server. null = belum atau gagal diperiksa.
let gpuLlama = null;

const daftarGpu = () =>
  gpuLlama ?? rekomendasi.hardware.gpu.filter((nama) => !/basic (display|render)/i.test(nama));

// Saran untuk pengguna yang masih berjalan di CPU.
function saranGpu() {
  if (!daftarGpu().length) {
    return teksJelajah(
      "Perangkat ini masih memakai CPU. Disarankan memakai perangkat dengan GPU agar jauh lebih cepat, terutama untuk agent coding. Jika sudah punya GPU, perbarui drivernya.",
      "This device is running on the CPU. A device with a GPU is recommended for much better speed, especially for coding agents. If you already have a GPU, update its driver.",
    );
  }
  return pakaiGpu
    ? ""
    : teksJelajah(
        "Model masih memakai CPU. GPU tersedia: centang pilihan GPU di tab Perangkat agar lebih cepat.",
        "Models are still using the CPU. A GPU is available: enable it in the Device tab for more speed.",
      );
}

function tampilkanSaranGpu() {
  const saran = saranGpu();
  let el = $("saran-gpu");
  if (!el) {
    el = document.createElement("p");
    el.id = "saran-gpu";
    el.setAttribute("role", "alert");
    el.className = "mt-2 text-sm font-semibold text-red-700 dark:text-red-400";
    $("ket-gpu").after(el);
  }
  el.textContent = saran;
  el.hidden = !saran;
}

async function periksaGpu() {
  try {
    gpuLlama = await invoke("daftar_gpu_llama");
  } catch {}
  if (rekomendasi) {
    siapkanGpu();
    tampilkanModel();
  }
}

function siapkanGpu() {
  const daftar = daftarGpu();
  const kotak = $("pakai-gpu");
  if (!daftar.length) pakaiGpu = false;
  kotak.disabled = !daftar.length || sibuk;
  kotak.checked = pakaiGpu;

  const lemah = daftar.length && daftar.every((nama) => /intel.*(uhd|hd) graphics/i.test(nama));
  $("ket-gpu").textContent = !daftar.length
    ? t("gpu.tidak_ada")
    : t("gpu.terdeteksi", { daftar: daftar.join(", ") }) + (lemah ? t("gpu.lemah") : "");

  kotak.onchange = () => {
    pakaiGpu = kotak.checked;
    try {
      localStorage.setItem("orcheflow-gpu", pakaiGpu ? "ya" : "tidak");
    } catch {}
    tampilkanSaranGpu();
    if (berjalan) status(() => t("gpu.ulang"));
  };
  tampilkanSaranGpu();
}

// Perkiraan kemampuan berdasarkan total RAM. Angka awal, perlu diuji di perangkat nyata.
function tampilkanAnalisa(hw) {
  let wadah = $("analisa");
  if (!wadah) {
    wadah = buat("div", "", "mt-6 grid gap-2");
    wadah.id = "analisa";
    $("fitur").after(wadah);
  }
  const en = bahasa === "en";
  const ram = hw.ram_total_gb;
  const nilai = (minimal, ideal) => (ram >= ideal ? "disarankan" : ram >= minimal ? "lambat" : "tidak_cocok");
  const baris = [
    [en ? "Chat and text editing" : "Obrolan dan edit teks", nilai(3, 7)],
    [en ? "Reading images" : "Membaca gambar", nilai(6, 12)],
    [en ? "Understanding audio" : "Memahami suara", nilai(6, 12)],
  ].map(([nama, status]) => {
    const p = labelStatus(status, "");
    p.prepend(buat("strong", nama, "w-56 font-semibold"));
    return p;
  });

  wadah.replaceChildren(
    buat("h3", en ? "What this device can run" : "Kemampuan yang bisa dijalankan"),
    ...baris,
    buat(
      "p",
      en
        ? "Estimate based on total RAM. Video understanding and editing images, audio, or video are not available yet."
        : "Perkiraan berdasarkan total RAM. Memahami video serta mengedit gambar, suara, atau video belum tersedia.",
      "text-sm opacity-70",
    ),
  );
}

// Saat pertama kali dibuka, tampilkan hasil analisa perangkat.
function bukaPertama() {
  try {
    if (localStorage.getItem("orcheflow-sudah-analisa")) return;
    localStorage.setItem("orcheflow-sudah-analisa", "ya");
  } catch {
    return;
  }
  $("tab-perangkat").checked = true;
}

function tampilkanPerangkat() {
  const hw = rekomendasi.hardware;

  for (const li of $("tangga-kelas").children) {
    li.setAttribute("aria-current", li.dataset.kelas === rekomendasi.kelas);
  }

  const data = [
    [t("perangkat.prosesor"), `${hw.cpu} (${hw.core_fisik} core, ${hw.thread} thread)`],
    ["RAM", t("perangkat.ram", { total: angka(hw.ram_total_gb), kosong: angka(hw.ram_kosong_gb) })],
    ["GPU", hw.gpu.join(", ") || t("perangkat.tidak_terdeteksi")],
    [t("perangkat.disk"), hw.disk_kosong_gb === null ? t("perangkat.tidak_terdeteksi") : `${angka(hw.disk_kosong_gb)} GB`],
  ];
  $("info-hardware").replaceChildren(
    ...data.flatMap(([nama, nilai]) => [buat("dt", nama, "opacity-70"), buat("dd", nilai)]),
  );
  $("fitur").textContent = t("perangkat.fitur", { daftar: rekomendasi.fitur.map(dariRust).join(", ") });
  tampilkanAnalisa(hw);
  bukaPertama();
}

// Unduhan sesi ini: nama file -> { nama, gb, diterima, persen, status, galat }
const unduhan = new Map();
const MAKS_UNDUHAN = 3; // sama dengan batas di models.rs

const yangBerjalan = () => [...unduhan.values()].filter((u) => u.status === "jalan");
const sedangUnduh = (namaFile) => unduhan.get(namaFile)?.status === "jalan";
const penuh = () => yangBerjalan().length >= MAKS_UNDUHAN;

// Ringkasan di menu samping, dibuat sekali.
function kotakUnduhan() {
  let kotak = $("unduhan-sisi");
  if (!kotak) {
    kotak = buat("div", "", "mt-2 px-3");
    kotak.id = "unduhan-sisi";
    const bar = buat("progress");
    bar.max = 100;
    kotak.append(buat("p", "", "text-xs"), bar);
    $("status").after(kotak);
  }
  return kotak;
}

const ukuranTeks = (gb) => (gb ? `${angka(gb)} GB` : "…");

const IKON_JEDA = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 5h3v14H7zM14 5h3v14h-3z'/%3E%3C/svg%3E")`;

function tombolUnduhan(teks, ikon, aksi) {
  const el = buat("button", teks, "tombol");
  el.type = "button";
  el.dataset.ikon = ikon;
  if (ikon === "jeda") el.style.setProperty("--ikon", IKON_JEDA);
  el.addEventListener("click", aksi);
  return el;
}

// Baris dibuat sekali lalu diperbarui, agar tombol tidak hilang saat sedang diklik.
function barisUnduhan(namaFile, u) {
  if (!u.el) {
    const tr = buat("tr", "", "border-t border-garis align-top dark:border-white/10");
    const nama = buat("td", u.nama, "max-w-40 break-words py-2 pr-3");
    const ukuran = buat("td", "", "whitespace-nowrap py-2 pr-3");
    const progres = buat("td", "", "py-2 pr-3");
    const bar = buat("progress");
    bar.max = 100;
    bar.setAttribute("aria-label", u.nama);
    const rinci = buat("span", "", "text-xs opacity-70");
    progres.append(bar, rinci);
    const status = buat("td", "", "py-2");
    const teks = buat("p");
    const aksi = buat("div", "", "mt-1 flex flex-wrap gap-1");
    status.append(teks, aksi);
    tr.append(nama, ukuran, progres, status);
    u.el = { tr, ukuran, bar, rinci, teks, aksi, mode: "" };
  }

  const el = u.el;
  el.ukuran.textContent = ukuranTeks(u.gb);
  if (u.status === "selesai") el.bar.value = 100;
  else if (u.persen !== null) el.bar.value = u.persen;
  else el.bar.removeAttribute("value");
  const mb = (u.diterima / 1024 ** 2).toFixed(0);
  el.rinci.textContent = u.persen !== null ? `${u.persen.toFixed(0)}% (${mb} MB)` : `${mb} MB`;

  const en = bahasa === "en";
  el.teks.textContent = {
    jalan: en ? "Downloading" : "Mengunduh",
    jeda: en ? "Paused" : "Dijeda",
    selesai: en ? "Done" : "Selesai",
    gagal: `${en ? "Failed" : "Gagal"}: ${dariRust(u.galat)}`,
  }[u.status];

  // Tombol hanya dibuat ulang saat status, bahasa, atau ketersediaan tempat berubah.
  const mode = `${u.status}:${bahasa}:${penuh()}`;
  if (el.mode !== mode) {
    el.mode = mode;
    const tombolnya = [];
    if (u.status === "jalan") {
      tombolnya.push(tombolUnduhan(en ? "Pause" : "Jeda", "jeda", () => hentikanUnduhan(namaFile, false)));
    } else if (u.status !== "selesai") {
      const lanjut = tombolUnduhan(en ? "Resume" : "Lanjutkan", "jalankan", () => u.ulang());
      lanjut.disabled = penuh();
      tombolnya.push(lanjut);
    }
    if (u.status !== "selesai") {
      tombolnya.push(tombolUnduhan(en ? "Stop" : "Batalkan", "hentikan", () => hentikanUnduhan(namaFile, true)));
    }
    el.aksi.replaceChildren(...tombolnya);
  }
  return el.tr;
}

async function hentikanUnduhan(namaFile, hapus) {
  const u = unduhan.get(namaFile);
  if (!u) return;
  const berjalanKini = u.status === "jalan";
  try {
    await invoke("hentikan_unduhan", { namaFile, hapus });
    // Unduhan yang sedang berjalan diselesaikan oleh unduhDiLatar.
    if (hapus && !berjalanKini) {
      unduhan.delete(namaFile);
      tampilkanUnduhan();
    }
  } catch (e) {
    status(() => dariRust(e));
  }
}

function tampilkanUnduhan() {
  const aktif = yangBerjalan();
  $("progres").hidden = !unduhan.size;
  const badan = $("tabel-unduh");
  const baris = [...unduhan].map(([namaFile, u]) => barisUnduhan(namaFile, u));
  for (const lama of [...badan.children]) if (!baris.includes(lama)) lama.remove();
  for (const tr of baris) if (tr.parentNode !== badan) badan.append(tr);

  const kotak = kotakUnduhan();
  kotak.hidden = !aktif.length;
  if (!aktif.length) return;
  const persen = aktif.reduce((jumlah, u) => jumlah + (u.persen ?? 0), 0) / aktif.length;
  const total = aktif.reduce((jumlah, u) => jumlah + u.gb, 0);
  kotak.firstElementChild.textContent =
    bahasa === "en"
      ? `Downloading ${aktif.length} models (${ukuranTeks(total)}) · ${persen.toFixed(0)}%`
      : `Mengunduh ${aktif.length} model (${ukuranTeks(total)}) · ${persen.toFixed(0)}%`;
  kotak.lastElementChild.value = persen;
}

function tandaiUnduh(btn, namaFile) {
  if (!sedangUnduh(namaFile)) return;
  btn.textContent = bahasa === "en" ? "Downloading" : "Mengunduh";
  delete btn.dataset.ikon;
  btn.classList.add("memuat");
  btn.setAttribute("aria-busy", "true");
  btn.disabled = true;
}

// Label status berwarna (warnanya diatur input.css).
function labelStatus(status, keterangan) {
  const p = buat("p", "", "mt-1 flex flex-wrap items-center gap-2 text-sm");
  const lencana = buat("span", t(`label.${status}`), "lencana");
  lencana.dataset.status = status;
  p.append(lencana, buat("span", keterangan, "opacity-70"));
  return p;
}

// [nama Indonesia, nama English, sudah bisa dipakai di OrcheFlow]
const FITUR_MODEL = {
  teks: ["Obrolan dan edit teks", "Chat and text editing", true],
  kode: ["Bantuan kode", "Coding help", true],
  penalaran: ["Penalaran", "Reasoning", true],
  gambar: ["Membaca gambar", "Reads images", true],
  suara: ["Memahami suara", "Understands audio", true],
  video: ["Memahami video", "Understands video", false],
};

function deskripsiModel(kemampuan = []) {
  const en = bahasa === "en";
  const pilih = (bisa) =>
    kemampuan
      .filter((k) => FITUR_MODEL[k]?.[2] === bisa)
      .map((k) => FITUR_MODEL[k][en ? 1 : 0])
      .join(", ");
  const siap = pilih(true);
  const belum = pilih(false);

  const wadah = buat("div", "", "mt-1 text-sm");
  if (siap) wadah.append(buat("p", `${en ? "Main features" : "Fitur utama"}: ${siap}.`));
  if (belum) {
    wadah.append(
      buat("p", `${belum} (${en ? "not yet supported by this app" : "belum didukung aplikasi ini"}).`, "opacity-60"),
    );
  }
  return wadah;
}

// Semua model boleh diunduh saat online. RAM hanya jadi peringatan.
function barisKatalog(m, nama) {
  const ada = nama.includes(`${m.id}.gguf`);
  const online = navigator.onLine;
  let label = t("tombol.unduh");
  if (ada) label = t("tombol.terpasang");
  else if (!m.disk_cukup) label = t("tombol.disk_penuh");
  else if (!online) label = t("tombol.perlu_internet");

  const btn = tombol(label, (el) => {
    // Model yang tidak cocok perlu dua kali klik.
    if (m.status === "tidak_cocok" && el.dataset.yakin !== "ya") {
      el.dataset.yakin = "ya";
      el.textContent = t("tombol.tetap_unduh");
      setTimeout(() => {
        el.dataset.yakin = "";
        el.textContent = t("tombol.unduh");
      }, 4000);
      return;
    }
    unduh(m);
  });
  btn.disabled = ada || !online || !m.disk_cukup || penuh();
  tandaiUnduh(btn, `${m.id}.gguf`);

  const li = baris(m.nama, t("model.lisensi", { gb: angka(m.ukuran_gb), lisensi: m.lisensi }), btn);
  li.firstElementChild.append(labelStatus(m.status, dariRust(m.alasan)));
  if (m.status === "tidak_cocok" && m.disk_cukup) {
    li.firstElementChild.append(
      buat("p", t("model.risiko"), "text-sm opacity-70"),
    );
  }
  return li;
}

// Keterangan koneksi di atas status pada menu samping.
function tampilkanKoneksi() {
  let el = $("koneksi");
  if (!el) {
    el = buat("p", "", "px-3 text-xs font-semibold");
    el.id = "koneksi";
    $("status").before(el);
  }
  el.textContent = t(navigator.onLine ? "koneksi.online" : "koneksi.offline");
}

// Isi kelompok Offline di dropdown obrolan, lalu beri tahu chat.js.
function isiDropdownOffline() {
  $("grup-offline").replaceChildren(
    ...terpasang.map((m) => {
      const opsi = buat("option", m.nama_file.replace(/\.gguf$/i, ""));
      opsi.value = `lokal:${m.nama_file}`;
      return opsi;
    }),
  );
  window.lokalBerjalan = berjalan;
  window.dispatchEvent(new Event("model-berubah"));
}

function tampilkanModel() {
  const nama = terpasang.map((m) => m.nama_file);

  $("judul-rekomendasi").textContent = t("model.semua");
  const saran = rekomendasi.model.map((m) => barisKatalog(m, nama));
  if (rekomendasi.model.every((m) => m.status === "tidak_cocok")) {
    saran.unshift(
      buat("li", t("model.tidak_ada_cocok"), "py-3"),
    );
  }
  $("daftar-model").replaceChildren(...saran);

  const milik = terpasang.map((m) => {
    const aktif = berjalan === m.nama_file;
    return baris(
      m.nama_file,
      `${angka(m.ukuran_byte / 1024 ** 3)} GB${aktif ? `, ${t("model.aktif")}` : ""}`,
      tombol(t(aktif ? "tombol.hentikan" : "tombol.jalankan"), () => (aktif ? hentikan() : jalankan(m.nama_file))),
      tombol(t("tombol.hapus"), (el) => hapus(el, m.nama_file)),
    );
  });
  $("model-terpasang").replaceChildren(
    ...(milik.length ? milik : [buat("li", t("model.kosong"), "py-3")]),
  );

  tampilkanJelajah();
  isiDropdownOffline();
  $("btn-impor").disabled = sibuk;
  $("pakai-gpu").disabled = sibuk || !daftarGpu().length;
  tampilkanSambungan();
}

// Jalankan satu pekerjaan, kunci tombol selama proses, lalu segarkan daftar.
async function kerjakan(pesan, tugas) {
  if (sibuk) return;
  sibuk = true;
  status(pesan);
  tampilkanModel();
  try {
    status((await tugas()) ?? (() => t("status.siap")));
  } catch (e) {
    status(() => dariRust(e));
  } finally {
    sibuk = false;
    try {
      terpasang = await invoke("daftar_model");
    } catch (e) {
      status(() => dariRust(e));
    }
    tampilkanModel();
  }
}

// Beberapa unduhan berjalan di latar: obrolan dan menjalankan model tetap bisa dipakai.
async function unduhDiLatar(namaFile, nama, gb, perintah, argumen) {
  if (sedangUnduh(namaFile) || penuh()) return;
  // Lanjutan memakai baris yang sama.
  const u = unduhan.get(namaFile) ?? { nama, gb, diterima: 0, persen: null };
  Object.assign(u, { status: "jalan", galat: "" });
  u.ulang = () => unduhDiLatar(namaFile, nama, gb, perintah, argumen);
  unduhan.set(namaFile, u);
  tampilkanUnduhan();
  tampilkanModel();

  let hasil;
  try {
    await invoke(perintah, argumen);
    u.status = "selesai";
    hasil = () => t("proses.selesai_unduh", { nama });
  } catch (e) {
    if (String(e) === "Unduhan dijeda") {
      u.status = "jeda";
      hasil = () => (bahasa === "en" ? `${nama} paused` : `${nama} dijeda`);
    } else if (String(e) === "Unduhan dibatalkan") {
      unduhan.delete(namaFile);
      hasil = () => (bahasa === "en" ? `${nama} cancelled` : `${nama} dibatalkan`);
    } else {
      u.status = "gagal";
      u.galat = String(e);
      hasil = () => `${nama}: ${dariRust(e)}`;
    }
  }

  tampilkanUnduhan();
  try {
    terpasang = await invoke("daftar_model");
  } catch (e) {
    hasil = () => dariRust(e);
  }
  status(hasil);
  tampilkanModel();
}

const unduh = (model) =>
  unduhDiLatar(`${model.id}.gguf`, model.nama, model.ukuran_gb, "unduh_model", { id: model.id });

// --- Pencarian model online (Hugging Face) ---

let hasilOnline = [];
let mencari = false;
let statusJelajahKini = () => "";

const statusJelajah = (teks) => {
  statusJelajahKini = teks;
  $("jelajah-status").textContent = teks();
};

// Teks bagian pencarian, ikut bahasa yang dipilih.
const teksJelajah = (id, en) => (bahasa === "en" ? en : id);

function barisOnline(m, nama) {
  const ada = nama.includes(m.file);
  const disk = rekomendasi.hardware.disk_kosong_gb;
  const diskCukup = disk === null || disk >= m.ukuran_gb;
  let label = t("tombol.unduh");
  if (ada) label = t("tombol.terpasang");
  else if (!diskCukup) label = t("tombol.disk_penuh");
  else if (!navigator.onLine) label = t("tombol.perlu_internet");

  const btn = tombol(label, (el) => {
    // Model yang tidak cocok perlu dua kali klik, sama seperti di Katalog.
    if (m.status === "tidak_cocok" && el.dataset.yakin !== "ya") {
      el.dataset.yakin = "ya";
      el.textContent = t("tombol.tetap_unduh");
      setTimeout(() => {
        el.dataset.yakin = "";
        el.textContent = t("tombol.unduh");
      }, 4000);
      return;
    }
    unduhOnline(m);
  });
  btn.disabled = ada || !navigator.onLine || !diskCukup || penuh();
  tandaiUnduh(btn, m.file);

  const li = baris(
    m.nama,
    `${m.repo} · ${t("model.lisensi", { gb: angka(m.ukuran_gb), lisensi: m.lisensi })}`,
    btn,
  );
  li.firstElementChild.append(
    deskripsiModel(m.kemampuan),
    labelStatus(
      m.status,
      teksJelajah(
        `Butuh RAM sekitar ${angka(m.ram_min_gb)} GB, ${angka(m.unduhan)} unduhan.`,
        `Needs about ${angka(m.ram_min_gb)} GB RAM, ${angka(m.unduhan)} downloads.`,
      ),
    ),
  );
  if (m.status === "tidak_cocok" && diskCukup) {
    li.firstElementChild.append(buat("p", t("model.risiko"), "text-sm opacity-70"));
  }
  return li;
}

function tampilkanJelajah() {
  $("jelajah-judul").textContent = teksJelajah("Cari model online sesuai perangkat", "Find online models for your device");
  $("jelajah-kata").placeholder = teksJelajah("Ketik nama model, misalnya qwen, gemma", "Type a model name, e.g. qwen, gemma");
  $("btn-jelajah").textContent = teksJelajah("Cari model", "Search models");
  $("label-sub-cari").textContent = teksJelajah("Cari model", "Search models");
  $("btn-jelajah").disabled = mencari || !navigator.onLine;
  $("jelajah-status").textContent = statusJelajahKini();
  if (!rekomendasi) return;
  const nama = terpasang.map((m) => m.nama_file);
  $("daftar-online").replaceChildren(...hasilOnline.map((m) => barisOnline(m, nama)));
}

async function cariOnline(peristiwa) {
  peristiwa.preventDefault();
  if (mencari) return;
  const kata = $("jelajah-kata").value.trim();
  if (!kata) {
    hasilOnline = [];
    statusJelajah(() => teksJelajah("Ketik kata kunci untuk mencari model.", "Type a keyword to search for models."));
    tampilkanJelajah();
    return;
  }
  if (!navigator.onLine) {
    statusJelajah(() => teksJelajah("Offline. Pencarian butuh internet.", "Offline. Search needs internet."));
    return;
  }
  mencari = true;
  hasilOnline = [];
  statusJelajah(() => teksJelajah("Mencari di Hugging Face…", "Searching Hugging Face…"));
  tampilkanJelajah();
  try {
    hasilOnline = await invoke("cari_model_online", { kata });
    const n = hasilOnline.length;
    const muat = hasilOnline.filter((m) => m.status !== "tidak_cocok").length;
    statusJelajah(() =>
      n
        ? teksJelajah(`${n} model ditemukan, ${muat} cocok untuk perangkat ini.`, `${n} models found, ${muat} fit this device.`)
        : teksJelajah("Tidak ada model yang cocok. Coba kata kunci lain.", "No matching models. Try another keyword."),
    );
  } catch (e) {
    statusJelajah(() => dariRust(e));
  } finally {
    mencari = false;
    tampilkanJelajah();
  }
}

const unduhOnline = (model) =>
  unduhDiLatar(model.file, model.nama, model.ukuran_gb, "unduh_model_online", {
    repo: model.repo,
    file: model.file,
    mmproj: model.mmproj,
  });

// Hasil uji kecepatan per model dan alat, berlaku selama aplikasi terbuka.
const hasilUji = new Map();

const jalankan = (namaFile) =>
  kerjakan(() => t("proses.memuat"), async () => {
    berjalan = null;
    await invoke("jalankan_model", { namaFile, gpu: pakaiGpu, konteks });
    window.konteksAktif = konteks;
    berjalan = namaFile;
    const alat = pakaiGpu ? "GPU" : "CPU";
    const kunci = `${alat}:${namaFile}`;
    let kecepatan = hasilUji.get(kunci);
    if (kecepatan === undefined) {
      status(() => t("proses.uji"));
      kecepatan = await invoke("uji_kecepatan");
      hasilUji.set(kunci, kecepatan);
    }
    // Ambang awal, perlu disesuaikan setelah diuji di perangkat nyata.
    return () =>
      (saranGpu() ? `${saranGpu()} ` : "") +
      t("proses.kecepatan", { alat, angka: angka(Number(kecepatan.toFixed(1))) }) +
      (kecepatan < 5 ? t("proses.lambat") : "");
  });

const hentikan = () =>
  kerjakan(() => t("proses.menghentikan"), async () => {
    await invoke("hentikan_model");
    berjalan = null;
    return () => t("proses.dihentikan");
  });

// Klik pertama meminta konfirmasi, klik kedua menghapus.
function hapus(el, namaFile) {
  if (el.dataset.yakin !== "ya") {
    el.dataset.yakin = "ya";
    el.textContent = t("tombol.yakin_hapus");
    setTimeout(() => {
      el.dataset.yakin = "";
      el.textContent = t("tombol.hapus");
    }, 4000);
    return;
  }
  kerjakan(() => t("proses.menghapus"), async () => {
    if (berjalan === namaFile) {
      await invoke("hentikan_model");
      berjalan = null;
    }
    await invoke("hapus_model", { namaFile });
    return () => t("proses.dihapus");
  });
}

async function impor() {
  const sumber = await open({
    multiple: false,
    filters: [{ name: "Model GGUF", extensions: ["gguf"] }],
  });
  if (!sumber) return;
  await kerjakan(() => t("proses.mengimpor"), async () => {
    await invoke("impor_model", { sumber });
    return () => t("proses.diimpor");
  });
}

// Dipakai chat.js saat pengguna memilih model offline dari dropdown.
window.jalankanLokal = async (namaFile) => {
  if (berjalan === namaFile) return true;
  await jalankan(namaFile);
  return berjalan === namaFile;
};

// ---- Sambungan ke agent ----
const KONTEKS_AGENT = 32768;
const RAM_AGENT_GB = 15; // nominal 16 GB, RAM terbaca sedikit lebih kecil

let hasilSalin = null; // { model, alat } atau { galat } setelah tombol ditekan

function tampilkanSambungan() {
  tampilkanApps();
  const btn = $("btn-salin-sambungan");
  if (!btn) return;
  $("judul-sambungan").textContent = teksJelajah("Sambungkan ke agent", "Connect to an agent");
  $("batas-sambungan").textContent = teksJelajah(
    "Untuk agent coding: model yang mendukung pemanggilan alat, konteks minimal 32.768, perkiraan RAM minimal 16 GB, lebih baik dengan GPU.",
    "For coding agents: a model with tool calling, at least 32,768 context, about 16 GB RAM or more, ideally with a GPU.",
  );
  $("catatan-kunci").textContent = teksJelajah(
    "Pengaturan yang disalin berisi API key lokal. Jangan dibagikan.",
    "The copied settings contain your local API key. Do not share them.",
  );
  btn.textContent = teksJelajah("Salin pengaturan sambungan", "Copy connection settings");
  btn.disabled = !berjalan || sibuk;

  // Pesan hasil salin hanya berlaku untuk model yang masih berjalan.
  if (hasilSalin?.model !== undefined && (hasilSalin.model !== berjalan || sibuk)) hasilSalin = null;

  const pesan = [];
  if (hasilSalin?.galat) pesan.push(dariRust(hasilSalin.galat));
  else if (hasilSalin) pesan.push(teksJelajah("Pengaturan disalin.", "Settings copied."));
  else if (!berjalan) pesan.push(teksJelajah("Jalankan model dulu untuk menyalin pengaturan.", "Run a model first to copy the settings."));

  if (hasilSalin?.alat === false) {
    pesan.push(teksJelajah("Model ini tidak mendukung pemanggilan alat, pilih model lain untuk agent.", "This model does not support tool calling; pick another one for agents."));
  } else if (hasilSalin?.alat === null) {
    pesan.push(teksJelajah("Dukungan pemanggilan alat model ini tidak diketahui.", "Tool calling support for this model is unknown."));
  }

  const aktif = berjalan ? (window.konteksAktif ?? konteks) : konteks;
  if (aktif < KONTEKS_AGENT) {
    pesan.push(
      teksJelajah(
        `Peringatan: konteks ${angka(aktif)} di bawah 32.768. Naikkan di Pengaturan lalu jalankan ulang model.`,
        `Warning: context ${angka(aktif)} is below 32,768. Raise it in Settings, then restart the model.`,
      ),
    );
  }

  if (rekomendasi) {
    const ram = rekomendasi.hardware.ram_total_gb;
    const kurang = [];
    if (ram < RAM_AGENT_GB) kurang.push(teksJelajah(`RAM ${angka(ram)} GB di bawah 16 GB`, `${angka(ram)} GB RAM is below 16 GB`));
    if (!daftarGpu().length) kurang.push(teksJelajah("tidak ada GPU", "no GPU"));
    pesan.push(
      kurang.length
        ? teksJelajah(`Perangkat terbatas untuk agent: ${kurang.join(", ")}.`, `Limited device for agents: ${kurang.join(", ")}.`)
        : teksJelajah("RAM dan GPU perangkat memadai untuk agent.", "This device's RAM and GPU are adequate for agents."),
    );
  }

  $("sambungan-status").textContent = pesan.join(" ");
}

async function salinSambungan() {
  try {
    const info = await invoke("info_sambungan");
    if (!info) throw "Belum ada model yang berjalan";
    await navigator.clipboard.writeText(
      [
        `Base URL: ${info.url}/v1`,
        `API Key: ${info.kunci}`,
        `Model: ${info.alias}`,
        `Context: ${info.konteks}`,
      ].join("\n"),
    );
    hasilSalin = { model: berjalan, alat: info.alat };
  } catch (e) {
    hasilSalin = { galat: String(e?.message ?? e) };
  }
  tampilkanSambungan();
}

// ---- Apps: agent coding ----
const APPS = [
  {
    id: "opencode",
    nama: "OpenCode",
    fungsi: ["Agent coding di terminal", "Terminal coding agent"],
    pasang: "npm install -g opencode-ai",
  },
  {
    id: "aider",
    nama: "Aider",
    fungsi: ["Edit kode berbasis Git, ringan", "Lightweight Git-based code editing"],
    pasang: "python -m pip install aider-install && aider-install",
  },
  {
    id: "goose",
    nama: "Goose",
    fungsi: ["Agent serbaguna", "General-purpose agent"],
    pasang: "Goose CLI: block.github.io/goose",
  },
  {
    id: "qwen",
    nama: "Qwen Code",
    fungsi: ["Agent coding", "Coding agent"],
    pasang: "npm install -g @qwen-code/qwen-code",
  },
];

const versiApps = new Map(); // id -> versi, null = belum terpasang, tidak ada = diperiksa
const barisApps = new Map(); // id -> { keterangan, tombol }
let sumberApps = "offline";
let pesanApps = () => "";
let membuka = false;

async function periksaAgen() {
  await Promise.all(
    APPS.map(async ({ id }) => {
      try {
        versiApps.set(id, await invoke("cek_agen", { aplikasi: id }));
      } catch {
        versiApps.set(id, null);
      }
      tampilkanApps();
    }),
  );
}

// Baris dibuat sekali, isinya diperbarui oleh tampilkanApps.
function buatBarisApps() {
  for (const app of APPS) {
    const li = buat("li", "", "flex items-center justify-between gap-4 rounded-xl border border-garis px-4 py-3 dark:border-white/10");
    const info = buat("div", "", "min-w-0");
    const keterangan = buat("p", "", "text-sm opacity-70 break-words select-text");
    info.append(buat("p", app.nama, "font-medium"), keterangan);
    const btn = buat("button", "", "tombol");
    btn.type = "button";
    btn.dataset.ikon = "jalankan";
    btn.addEventListener("click", () => jalankanAgen(app));
    li.append(info, btn);
    $("daftar-apps").append(li);
    barisApps.set(app.id, { keterangan, tombol: btn });
  }
  for (const el of $("sumber-apps").children) {
    el.addEventListener("click", () => {
      sumberApps = el.dataset.sumber;
      pesanApps = () => "";
      tampilkanApps();
    });
  }
  window.addEventListener("sumber-berubah", tampilkanApps);
  window.addEventListener("online", tampilkanApps);
  window.addEventListener("offline", tampilkanApps);
}

// Alasan agent belum bisa dijalankan pada tab yang dipilih.
function halanganApps() {
  if (sumberApps === "online") {
    if (!navigator.onLine) return teksJelajah("Tidak ada koneksi internet.", "No internet connection.");
    if (!window.modelCloud) {
      return teksJelajah(
        "Di menu Cloud, isi API key Anda lalu tekan Pakai pada satu model.",
        "In Cloud, enter your API key and press Use on a model.",
      );
    }
    return "";
  }
  if (!berjalan) return teksJelajah("Jalankan model dulu.", "Run a model first.");
  if ((window.konteksAktif ?? konteks) < KONTEKS_AGENT) {
    return teksJelajah(
      "Naikkan konteks ke 32.768 di Pengaturan, lalu jalankan ulang model.",
      "Raise the context to 32,768 in Settings, then restart the model.",
    );
  }
  return "";
}

function tampilkanApps() {
  if (!barisApps.size) return;
  const online = sumberApps === "online";
  for (const el of $("sumber-apps").children) el.setAttribute("aria-pressed", String(el.dataset.sumber === sumberApps));

  $("catatan-apps").textContent = online
    ? teksJelajah(
        `Memakai model cloud dengan API key Anda sendiri${window.modelCloud ? ` (${window.modelCloud.model})` : ""}. Lebih ringan untuk perangkat spek rendah, butuh internet. Isi proyek dikirim ke penyedia, dan kuota gratis cepat habis. Buka hanya folder yang Anda percaya.`,
        `Uses a cloud model with your own API key${window.modelCloud ? ` (${window.modelCloud.model})` : ""}. Lighter on low-spec devices and needs internet. Project content is sent to the provider, and free quotas run out quickly. Only open folders you trust.`,
      )
    : teksJelajah(
        "Memakai model di perangkat, tanpa internet. Butuh model yang mendukung pemanggilan alat dan konteks minimal 32.768. Disarankan RAM 16 GB dan GPU.",
        "Uses the model on this device, no internet needed. Needs a model with tool calling and at least 32,768 context. 16 GB RAM and a GPU are recommended.",
      );

  const halangan = halanganApps();
  for (const app of APPS) {
    const { keterangan, tombol: btn } = barisApps.get(app.id);
    const versi = versiApps.get(app.id);
    const keadaan =
      versi === undefined
        ? teksJelajah("Memeriksa…", "Checking…")
        : versi === null
          ? `${teksJelajah("Belum ada di perangkat Anda. Yuk, pasang dengan:", "Not on your device yet. Get it ready with:")} ${app.pasang}`
          : `${teksJelajah("Terpasang", "Installed")}, ${versi}`;
    keterangan.textContent = `${teksJelajah(...app.fungsi)}. ${keadaan}`;
    btn.textContent = teksJelajah("Jalankan", "Run");
    btn.disabled = !versi || !!halangan || membuka || (!online && sibuk);
  }
  $("apps-status").textContent = [pesanApps(), halangan].filter(Boolean).join(" ");
}

async function jalankanAgen(app) {
  pesanApps = () => "";
  membuka = true;
  tampilkanApps();
  try {
    const folder = await open({
      directory: true,
      multiple: false,
      title: teksJelajah(`Pilih folder proyek untuk ${app.nama}`, `Choose a project folder for ${app.nama}`),
    });
    if (folder) {
      const cloud = sumberApps === "online" ? window.modelCloud : null;
      await invoke("jalankan_agen", { aplikasi: app.id, folder, cloud });
      pesanApps = () => teksJelajah(`${app.nama} dibuka di jendela baru.`, `${app.nama} opened in a new window.`);
    }
  } catch (e) {
    pesanApps = () => dariRust(e);
  }
  membuka = false;
  tampilkanApps();
}

// ---- Pengaturan: lokasi model dan panjang konteks ----

let lokasi = null;
let mengubahLokasi = false;

function tampilkanSetelan() {
  $("judul-lokasi").textContent = teksJelajah("Lokasi penyimpanan model", "Model storage location");
  $("teks-pindahkan").textContent = teksJelajah("Pindahkan model yang sudah ada", "Move existing models");
  $("btn-pilih-lokasi").textContent = teksJelajah("Pilih folder", "Choose folder");
  $("btn-lokasi-bawaan").textContent = teksJelajah("Kembali ke bawaan", "Restore default");
  $("judul-konteks").textContent = teksJelajah("Panjang konteks (model offline)", "Context length (offline models)");
  $("catatan-konteks").textContent = teksJelajah(
    "Makin besar, makin banyak RAM terpakai. Berlaku saat model dijalankan ulang.",
    "Larger values use more RAM. Applies when the model is restarted.",
  );
  $("lokasi-path").textContent = lokasi
    ? lokasi.path + (lokasi.bawaan ? teksJelajah(" (bawaan)", " (default)") : "")
    : "";
  $("btn-pilih-lokasi").disabled = mengubahLokasi;
  $("btn-lokasi-bawaan").disabled = mengubahLokasi || !lokasi || lokasi.bawaan;
}

const statusLokasi = (teks) => ($("lokasi-status").textContent = teks);

async function muatLokasi() {
  try {
    lokasi = await invoke("lokasi_model");
  } catch (e) {
    statusLokasi(dariRust(e));
  }
  tampilkanSetelan();
}

async function ubahLokasi(folder) {
  if (sibuk || mengubahLokasi) return;
  if (yangBerjalan().length) {
    statusLokasi(teksJelajah("Tunggu atau jeda unduhan dulu.", "Wait for or pause downloads first."));
    return;
  }
  mengubahLokasi = true;
  sibuk = true;
  tampilkanSetelan();
  if (rekomendasi) tampilkanModel();
  statusLokasi(teksJelajah("Mengubah lokasi… Memindahkan model bisa lama.", "Changing location… Moving models can take a while."));
  try {
    // Model yang berjalan harus dihentikan agar filenya bisa dipindah.
    await invoke("hentikan_model");
    berjalan = null;
    await invoke("atur_lokasi_model", { folder, pindahkan: $("lokasi-pindahkan").checked });
    statusLokasi(teksJelajah("Lokasi diperbarui.", "Location updated."));
    // Aplikasi gagal memuat karena folder lama: muat ulang.
    if (!rekomendasi) return location.reload();
    terpasang = await invoke("daftar_model");
    // Sisa disk mengikuti drive folder yang baru.
    rekomendasi = await invoke("rekomendasi_model");
    tampilkanPerangkat();
  } catch (e) {
    statusLokasi(dariRust(e));
  } finally {
    mengubahLokasi = false;
    sibuk = false;
    await muatLokasi();
    if (rekomendasi) {
      siapkanGpu();
      tampilkanModel();
    }
  }
}

function siapkanSetelan() {
  const pilihan = $("pilih-konteks");
  pilihan.value = String(konteks);
  if (!pilihan.value) pilihan.value = String((konteks = 4096));
  pilihan.addEventListener("change", () => {
    konteks = Number(pilihan.value);
    try {
      localStorage.setItem("orcheflow-konteks", pilihan.value);
    } catch {}
    if (berjalan) status(() => teksJelajah("Jalankan ulang model agar konteks baru berlaku.", "Restart the model to apply the new context."));
    tampilkanSambungan();
  });
  $("btn-pilih-lokasi").addEventListener("click", async () => {
    try {
      const folder = await open({ directory: true, multiple: false });
      if (folder) await ubahLokasi(folder);
    } catch (e) {
      statusLokasi(dariRust(e));
    }
  });
  $("btn-lokasi-bawaan").addEventListener("click", () => ubahLokasi(null));
  muatLokasi();
}

// Gambar ulang teks buatan skrip saat bahasa diganti.
window.addEventListener("bahasa-berubah", () => {
  tampilkanKoneksi();
  status(statusKini);
  tampilkanUnduhan();
  tampilkanJelajah();
  tampilkanSetelan();
  tampilkanSambungan();
  if (!rekomendasi) return;
  tampilkanPerangkat();
  siapkanGpu();
  tampilkanModel();
});

async function mulai() {
  tampilkanKoneksi();
  tampilkanUnduhan();
  tampilkanJelajah();
  siapkanSetelan();
  $("btn-salin-sambungan")?.addEventListener("click", salinSambungan);
  buatBarisApps();
  // Periksa lagi tiap tab dibuka, misalnya setelah OpenCode baru dipasang.
  $("tab-apps")?.addEventListener("change", periksaAgen);
  periksaAgen();
  tampilkanSambungan();
  periksaGpu();
  $("form-jelajah").addEventListener("submit", cariOnline);
  // Hapus hasil lama begitu kolom pencarian dikosongkan.
  $("jelajah-kata").addEventListener("input", (e) => {
    if (e.target.value.trim() || mencari) return;
    hasilOnline = [];
    statusJelajah(() => "");
    tampilkanJelajah();
  });
  for (const peristiwa of ["online", "offline"]) {
    window.addEventListener(peristiwa, () => {
      tampilkanKoneksi();
      tampilkanJelajah();
      if (rekomendasi) tampilkanModel();
    });
  }
  try {
    await listen("progres-unduh", ({ payload }) => {
      const { id, diterima, total } = payload;
      const u = unduhan.get(`${id}.gguf`);
      if (!u) return;
      u.diterima = diterima;
      u.persen = total ? (diterima / total) * 100 : null;
      if (total) u.gb = total / 1024 ** 3;
      tampilkanUnduhan();
    });
    [rekomendasi, terpasang] = await Promise.all([
      invoke("rekomendasi_model"),
      invoke("daftar_model"),
    ]);
    tampilkanPerangkat();
    siapkanGpu();
    tampilkanModel();
    $("btn-impor").addEventListener("click", () => impor().catch((e) => status(() => dariRust(e))));
    status(() => t("status.siap"));
  } catch (e) {
    status(() => t("status.gagal_memuat", { e: dariRust(e) }));
  }
}

mulai();

// ---- Cegah halaman dimuat ulang ----
// F5, Ctrl+R, dan menu klik kanan "Refresh" dimatikan.
window.addEventListener(
  "keydown",
  (e) => {
    const muatUlang =
      e.key === "F5" || e.key === "BrowserRefresh" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r");
    if (muatUlang) e.preventDefault();
  },
  true,
);

// Menu klik kanan tetap ada di kolom ketik dan saat ada teks terpilih (untuk salin).
window.addEventListener("contextmenu", (e) => {
  const kolomKetik = e.target.closest?.("input, textarea");
  if (!kolomKetik && !String(window.getSelection())) e.preventDefault();
});
