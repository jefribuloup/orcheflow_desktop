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

function tombol(teks, aksi) {
  const el = buat("button", teks, "tombol");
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
function siapkanGpu() {
  const daftar = rekomendasi.hardware.gpu.filter((nama) => !/basic (display|render)/i.test(nama));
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
    if (berjalan) status(() => t("gpu.ulang"));
  };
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
  btn.disabled ||= ada || !online || !m.disk_cukup;

  const li = baris(m.nama, t("model.lisensi", { gb: angka(m.ukuran_gb), lisensi: m.lisensi }), btn);
  li.firstElementChild.append(
    buat("p", `${t(`label.${m.status}`)}. ${dariRust(m.alasan)}`, "text-sm font-semibold"),
  );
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

  isiDropdownOffline();
  $("btn-impor").disabled = sibuk;
  $("pakai-gpu").disabled = sibuk || !rekomendasi.hardware.gpu.some((n) => !/basic (display|render)/i.test(n));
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
    $("progres").hidden = true;
    try {
      terpasang = await invoke("daftar_model");
    } catch (e) {
      status(() => dariRust(e));
    }
    tampilkanModel();
  }
}

const unduh = (model) =>
  kerjakan(() => t("proses.mengunduh", { nama: model.nama }), async () => {
    $("progres-bar").removeAttribute("value");
    $("progres-teks").textContent = t("proses.menghubungi");
    $("progres").hidden = false;
    await invoke("unduh_model", { id: model.id });
    return () => t("proses.selesai_unduh", { nama: model.nama });
  });

// Hasil uji kecepatan per model dan alat, berlaku selama aplikasi terbuka.
const hasilUji = new Map();

const jalankan = (namaFile) =>
  kerjakan(() => t("proses.memuat"), async () => {
    berjalan = null;
    await invoke("jalankan_model", { namaFile, gpu: pakaiGpu });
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

// Gambar ulang teks buatan skrip saat bahasa diganti.
window.addEventListener("bahasa-berubah", () => {
  tampilkanKoneksi();
  status(statusKini);
  if (!rekomendasi) return;
  tampilkanPerangkat();
  siapkanGpu();
  tampilkanModel();
});

async function mulai() {
  tampilkanKoneksi();
  for (const peristiwa of ["online", "offline"]) {
    window.addEventListener(peristiwa, () => {
      tampilkanKoneksi();
      if (rekomendasi) tampilkanModel();
    });
  }
  try {
    await listen("progres-unduh", ({ payload }) => {
      const { diterima, total } = payload;
      const mb = (diterima / 1024 ** 2).toFixed(0);
      if (total) {
        const persen = (diterima / total) * 100;
        $("progres-bar").value = persen;
        $("progres-teks").textContent = `${persen.toFixed(0)}% (${mb} MB)`;
      } else {
        $("progres-teks").textContent = t("proses.diunduh", { mb });
      }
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
