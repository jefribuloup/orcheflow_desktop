// Model cloud siap pakai. API key hanya disimpan di memori.

import { t, bahasa, dariRust } from "./i18n.js";

const { invoke } = window.__TAURI__.core;

const $ = (id) => document.getElementById(id);
const NAMA_PENYEDIA = { openrouter: "OpenRouter", gemini: "Google Gemini", nvidia: "NVIDIA" };
const BATAS_TAMPIL = 100;

let daftar = [];
let sumber = null; // { penyedia, kunci } dari daftar yang sedang tampil
let memuat = false;

// Status disimpan sebagai fungsi agar ikut berganti saat bahasa diubah.
let statusKini = () => "";
const status = (teks) => {
  statusKini = teks;
  $("cloud-status").textContent = teks();
};

// Teks di halaman Cloud yang tidak ditangani i18n.js.
function labelTetap() {
  document.querySelector('option[value="nvidia"]').textContent =
    bahasa === "en" ? "NVIDIA (trial only)" : "NVIDIA (hanya uji coba)";
  document.querySelector('label[for="cloud-cari"]').textContent = t("cloud.cari");
}

// ---- API key milik pengguna dan filter gratis ----

const HALAMAN_KUNCI = {
  openrouter: "https://openrouter.ai/keys",
  gemini: "https://aistudio.google.com/apikey",
  nvidia: "https://build.nvidia.com",
};

function buat(tag, kelas) {
  const el = document.createElement(tag);
  el.className = kelas;
  return el;
}

const info = buat("div", "mt-3 rounded-xl border border-garis px-4 py-3 text-sm dark:border-white/10");
const infoBiaya = buat("p", "font-medium");
const infoKunci = buat("p", "mt-1 opacity-70 select-text break-all");
info.append(infoBiaya, infoKunci);
$("form-cloud").before(info);

const labelGratis = buat("label", "mt-3 flex cursor-pointer items-center gap-2 text-sm");
const cekGratis = buat("input", "size-4");
cekGratis.type = "checkbox";
cekGratis.checked = true;
const teksGratis = buat("span", "");
labelGratis.append(cekGratis, teksGratis);
$("form-cloud").after(labelGratis);

// OpenRouter menandai model gratis di id. Gemini tidak memberi data harga, jadi diperkirakan dari nama.
function gratis({ id }) {
  if (sumber.penyedia === "openrouter") return id.endsWith(":free") || id === "openrouter/free";
  if (sumber.penyedia === "gemini") return /flash|gemma/.test(id) && !/image|tts|live|audio/.test(id);
  return true; // NVIDIA: hanya uji coba, tidak disaring
}

const tersaring = () => (cekGratis.checked ? daftar.filter(gratis) : daftar);

function tampilkanInfo() {
  const penyedia = $("cloud-penyedia").value;
  infoBiaya.textContent = pilih(
    "Sebagai tahap awal pengembangan, akses model berbayar saat ini menggunakan sistem Bring Your Own Key (API key pribadi dengan tagihan langsung ke penyedia). Dukungan Anda sangat berarti membantu kami mewujudkan fitur paket API bawaan di masa depan.",
    "In this early stage of development, paid models use a Bring Your Own Key system (your personal API key, billed directly by the provider). Your support means a lot and helps us bring built-in API plans in the future.",
  );

  // Tautan dibuka di browser bawaan lewat Rust, bukan di dalam aplikasi.
  const tautan = buat("button", "cursor-pointer break-all text-left font-semibold underline");
  tautan.type = "button";
  tautan.textContent = HALAMAN_KUNCI[penyedia];
  tautan.addEventListener("click", () =>
    invoke("buka_halaman_kunci", { penyedia }).catch((e) => status(() => dariRust(e))),
  );
  infoKunci.replaceChildren(pilih("Buat API key di: ", "Create an API key at: "), tautan);
  teksGratis.textContent =
    penyedia === "gemini"
      ? pilih("Gratis saja (perkiraan, cek halaman harga Google)", "Free only (estimate, check Google pricing)")
      : pilih("Gratis saja (kuota terbatas)", "Free only (limited quota)");
  labelGratis.hidden = penyedia === "nvidia";
}

// ---- Narasi fungsi model ----
// Disusun dari data API. Nama model dipakai sebagai petunjuk tambahan.

const pilih = (id, en) => (bahasa === "en" ? en : id);

// [pola nama, Indonesia, English, bisa dipakai di obrolan teks]
const JENIS = [
  [/embed/, "Mengubah teks menjadi vektor untuk pencarian dokumen.", "Turns text into vectors for document search.", false],
  [/rerank/, "Mengurutkan ulang hasil pencarian menurut relevansi.", "Reorders search results by relevance.", false],
  [/guard|safety|moderation/, "Memeriksa apakah suatu teks aman atau melanggar aturan.", "Checks whether text is safe or breaks rules.", false],
  [/whisper|transcri|\basr\b|parakeet/, "Mengubah suara menjadi teks.", "Turns speech into text.", false],
  [/\btts\b/, "Mengubah teks menjadi suara.", "Turns text into speech.", false],
  [/imagen|\bveo\b|lyria|flux|stable-diffusion|-image/, "Membuat gambar, video, atau audio dari perintah.", "Creates images, video, or audio from prompts.", false],
  [/code|coder|codestral|devstral/, "Menulis, menjelaskan, dan memperbaiki kode program.", "Writes, explains, and fixes code.", true],
  [/reason|think|\br1\b|\bo[134]\b/, "Penalaran bertahap: matematika, logika, dan analisis rumit.", "Step-by-step reasoning: math, logic, and complex analysis.", true],
  [/vision|\bvl\b|-vl-/, "Memahami gambar sekaligus teks.", "Understands images and text.", true],
];

const UMUM = [null, "Tanya jawab, menulis, meringkas, dan menerjemahkan.", "Q&A, writing, summarizing, and translating.", true];
const MEDIA = { image: ["gambar", "images"], audio: ["audio", "audio"], video: ["video", "video"], file: ["dokumen", "files"] };

function narasi(m) {
  const id = m.id.toLowerCase();
  let jenis = JENIS.find(([pola]) => pola.test(id));
  // Data penyedia lebih dipercaya daripada tebakan dari nama.
  const bukanTeks = m.keluaran.length && !m.keluaran.includes("text");
  const bukanObrolan = sumber.penyedia === "gemini" && !m.kemampuan.includes("generateContent");
  jenis ??= UMUM;

  const bagian = [pilih(jenis[1], jenis[2])];
  const media = m.masukan.filter((x) => MEDIA[x]).map((x) => pilih(...MEDIA[x]));
  if (media.length) bagian.push(pilih(`Bisa menerima ${media.join(", ")}.`, `Accepts ${media.join(", ")}.`));
  if (m.kemampuan.includes("tools")) bagian.push(pilih("Mendukung pemanggilan alat (agen).", "Supports tool calling (agents)."));
  if (m.kemampuan.includes("reasoning") && jenis === UMUM) bagian.push(pilih("Punya mode penalaran.", "Has a reasoning mode."));
  if (m.konteks) {
    const k = Math.round(m.konteks / 1000).toLocaleString(bahasa === "en" ? "en-US" : "id-ID");
    bagian.push(pilih(`Konteks sampai ${k} ribu token.`, `Context up to ${k}K tokens.`));
  }
  if (!jenis[3] || bukanTeks || bukanObrolan) {
    bagian.push(pilih("Kemungkinan tidak cocok untuk obrolan di aplikasi ini.", "Likely not suited to chat in this app."));
  }
  if (!m.deskripsi && !m.masukan.length && !m.kemampuan.length) {
    bagian.push(pilih("(Perkiraan dari nama model.)", "(Guessed from the model name.)"));
  }
  return bagian.join(" ");
}

// Kosongkan daftar, misalnya saat penyedia atau API key diganti.
function reset() {
  daftar = [];
  sumber = null;
  $("daftar-cloud").replaceChildren();
  $("cloud-cari").value = "";
  $("cloud-cari").hidden = true;
  status(() => "");
  isiDropdownOnline();
}

function tampilkanKoneksi() {
  const online = navigator.onLine;
  $("btn-muat-cloud").disabled = !online || memuat;
  if (!online) status(() => t("cloud.offline"));
  else if ($("cloud-status").textContent.startsWith("Offline")) status(() => "");
  tampilkanDaftar();
  if (sumber) isiDropdownOnline();
}

function tampilkanSumber() {
  const aktif = window.modelCloud;
  $("model-aktif").textContent = aktif
    ? t("chat.sumber_cloud", { model: aktif.model, penyedia: NAMA_PENYEDIA[aktif.penyedia] })
    : t("chat.sumber_lokal");
  $("btn-pakai-lokal").disabled = !aktif;
}

// Isi kelompok Online di dropdown obrolan, lalu beri tahu chat.js.
function isiDropdownOnline() {
  $("grup-online").replaceChildren(
    ...daftar
      .filter((m) => !cekGratis.checked || gratis(m) || window.modelCloud?.model === m.id)
      .map(({ id }) => {
      const opsi = document.createElement("option");
      opsi.value = `cloud:${id}`;
      opsi.textContent = `${id} (${NAMA_PENYEDIA[sumber.penyedia]})`;
      opsi.disabled = !navigator.onLine;
      return opsi;
    }),
  );
  window.dispatchEvent(new Event("model-berubah"));
}

// Penggantian model ditangani chat.js. Nilai kosong berarti model perangkat.
const minta = (nilai) => window.dispatchEvent(new CustomEvent("minta-model", { detail: nilai }));

// Data sambungan untuk model cloud yang dipilih di dropdown.
window.sumberCloud = (model) => (sumber ? { ...sumber, model } : null);

function barisModel(m) {
  const { id } = m;
  const aktif = window.modelCloud?.model === id && window.modelCloud?.penyedia === sumber.penyedia;

  const li = document.createElement("li");
  li.className = "flex items-center justify-between gap-4 rounded-xl border border-garis px-4 py-3 dark:border-white/10";

  const info = document.createElement("div");
  info.className = "min-w-0";
  const nama = document.createElement("p");
  nama.className = "font-medium break-all";
  nama.textContent = id.endsWith(":free") ? t("cloud.gratis", { model: id }) : id;
  const fungsi = document.createElement("p");
  fungsi.className = "text-sm opacity-70";
  fungsi.textContent = narasi(m);
  info.append(nama, fungsi);

  // Deskripsi asli penyedia (umumnya berbahasa Inggris).
  if (m.deskripsi) {
    const rinci = document.createElement("details");
    rinci.className = "mt-1 text-sm";
    const judul = document.createElement("summary");
    judul.className = "cursor-pointer";
    judul.textContent = pilih("Deskripsi dari penyedia", "Provider description");
    const isi = document.createElement("p");
    isi.className = "opacity-70";
    isi.textContent = m.deskripsi;
    rinci.append(judul, isi);
    info.append(rinci);
  }

  const tombol = document.createElement("button");
  tombol.type = "button";
  tombol.className = "tombol";
  tombol.textContent = t(aktif ? "cloud.dipakai" : "cloud.pakai");
  tombol.dataset.ikon = aktif ? "terpasang" : "jalankan";
  tombol.disabled = aktif || !navigator.onLine;
  tombol.addEventListener("click", () => minta(`cloud:${id}`));

  li.append(info, tombol);
  return li;
}

function tampilkanDaftar() {
  if (!sumber) return;
  const cari = $("cloud-cari").value.trim().toLowerCase();
  // Bisa dicari lewat nama maupun fungsinya, misalnya "kode" atau "gambar".
  const cocok = tersaring().filter((m) => `${m.id} ${m.nama ?? ""} ${narasi(m)}`.toLowerCase().includes(cari));
  $("daftar-cloud").replaceChildren(...cocok.slice(0, BATAS_TAMPIL).map(barisModel));
  if (!navigator.onLine) return;
  status(() =>
    cocok.length > BATAS_TAMPIL
      ? t("cloud.sebagian", { tampil: BATAS_TAMPIL, n: cocok.length })
      : t("cloud.jumlah", { n: cocok.length }),
  );
}

async function muat() {
  const penyedia = $("cloud-penyedia").value;
  const kunci = $("cloud-kunci").value.trim();
  if (!kunci || memuat) return;

  reset();
  memuat = true;
  $("btn-muat-cloud").disabled = true;
  status(() => t("cloud.memuat"));
  try {
    const hasil = await invoke("daftar_model_cloud", { penyedia, kunci });
    // Model gratis ditampilkan lebih dulu.
    daftar = hasil.sort((a, b) => b.id.endsWith(":free") - a.id.endsWith(":free"));
    sumber = { penyedia, kunci };
    $("cloud-cari").hidden = false;
    tampilkanDaftar();
    isiDropdownOnline();
  } catch (e) {
    status(() => dariRust(e));
  } finally {
    memuat = false;
    $("btn-muat-cloud").disabled = !navigator.onLine;
  }
}

$("form-cloud").addEventListener("submit", (e) => {
  e.preventDefault();
  muat();
});
$("cloud-penyedia").addEventListener("change", () => {
  $("cloud-kunci").value = "";
  reset();
  tampilkanInfo();
});
$("cloud-cari").addEventListener("input", tampilkanDaftar);
cekGratis.addEventListener("change", () => {
  tampilkanDaftar();
  if (sumber) isiDropdownOnline();
});
$("btn-pakai-lokal").addEventListener("click", () => minta(""));
window.addEventListener("sumber-berubah", () => {
  tampilkanSumber();
  tampilkanDaftar();
});
window.addEventListener("bahasa-berubah", () => {
  labelTetap();
  tampilkanInfo();
  tampilkanSumber();
  status(statusKini);
  tampilkanDaftar();
});
window.addEventListener("online", tampilkanKoneksi);
window.addEventListener("offline", tampilkanKoneksi);
labelTetap();
tampilkanInfo();
tampilkanSumber();
tampilkanKoneksi();
