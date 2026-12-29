// Model cloud siap pakai. API key hanya disimpan di memori.

const { invoke } = window.__TAURI__.core;

const $ = (id) => document.getElementById(id);
const NAMA_PENYEDIA = { openrouter: "OpenRouter", gemini: "Google Gemini", nvidia: "NVIDIA" };
const BATAS_TAMPIL = 100;

let daftar = [];
let sumber = null; // { penyedia, kunci } dari daftar yang sedang tampil
let memuat = false;

const status = (teks) => ($("cloud-status").textContent = teks);

// Kosongkan daftar, misalnya saat penyedia atau API key diganti.
function reset() {
  daftar = [];
  sumber = null;
  $("daftar-cloud").replaceChildren();
  $("cloud-cari").value = "";
  $("cloud-cari").hidden = true;
  status("");
  isiDropdownOnline();
}

function tampilkanKoneksi() {
  const online = navigator.onLine;
  $("btn-muat-cloud").disabled = !online || memuat;
  if (!online) status("Offline. Model cloud butuh internet, gunakan model perangkat.");
  else if ($("cloud-status").textContent.startsWith("Offline")) status("");
  tampilkanDaftar();
  if (sumber) isiDropdownOnline();
}

function tampilkanSumber() {
  const aktif = window.modelCloud;
  $("model-aktif").textContent = aktif
    ? `Sumber jawaban: ${aktif.model} (${NAMA_PENYEDIA[aktif.penyedia]}, cloud)`
    : "Sumber jawaban: model di perangkat";
  $("btn-pakai-lokal").disabled = !aktif;
}

// Isi kelompok Online di dropdown obrolan, lalu beri tahu chat.js.
function isiDropdownOnline() {
  $("grup-online").replaceChildren(
    ...daftar.map((id) => {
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

function barisModel(id) {
  const aktif = window.modelCloud?.model === id && window.modelCloud?.penyedia === sumber.penyedia;

  const li = document.createElement("li");
  li.className = "flex items-center justify-between gap-4 rounded-xl border border-garis px-4 py-3 dark:border-white/10";

  const nama = document.createElement("span");
  nama.className = "min-w-0 break-all";
  nama.textContent = id.endsWith(":free") ? `${id} (gratis, dibatasi)` : id;

  const tombol = document.createElement("button");
  tombol.type = "button";
  tombol.className = "tombol";
  tombol.textContent = aktif ? "Dipakai" : "Pakai";
  tombol.disabled = aktif || !navigator.onLine;
  tombol.addEventListener("click", () => minta(`cloud:${id}`));

  li.append(nama, tombol);
  return li;
}

function tampilkanDaftar() {
  if (!sumber) return;
  const cari = $("cloud-cari").value.trim().toLowerCase();
  const cocok = daftar.filter((id) => id.toLowerCase().includes(cari));
  $("daftar-cloud").replaceChildren(...cocok.slice(0, BATAS_TAMPIL).map(barisModel));
  if (!navigator.onLine) return;
  status(
    cocok.length > BATAS_TAMPIL
      ? `Menampilkan ${BATAS_TAMPIL} dari ${cocok.length} model. Ketik untuk mencari.`
      : `${cocok.length} model.`,
  );
}

async function muat() {
  const penyedia = $("cloud-penyedia").value;
  const kunci = $("cloud-kunci").value.trim();
  if (!kunci || memuat) return;

  reset();
  memuat = true;
  $("btn-muat-cloud").disabled = true;
  status("Memuat daftar model…");
  try {
    const hasil = await invoke("daftar_model_cloud", { penyedia, kunci });
    // Model gratis ditampilkan lebih dulu.
    daftar = hasil.sort((a, b) => b.endsWith(":free") - a.endsWith(":free"));
    sumber = { penyedia, kunci };
    $("cloud-cari").hidden = false;
    tampilkanDaftar();
    isiDropdownOnline();
  } catch (e) {
    status(String(e));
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
});
$("cloud-cari").addEventListener("input", tampilkanDaftar);
$("btn-pakai-lokal").addEventListener("click", () => minta(""));
window.addEventListener("sumber-berubah", () => {
  tampilkanSumber();
  tampilkanDaftar();
});
window.addEventListener("online", tampilkanKoneksi);
window.addEventListener("offline", tampilkanKoneksi);
tampilkanKoneksi();
