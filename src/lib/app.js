// Logika antarmuka OrcheFlow Desktop.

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

const status = (teks) => ($("status").textContent = teks);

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
    ? "GPU tidak terdeteksi. Model berjalan di CPU."
    : `Terdeteksi: ${daftar.join(", ")}.${lemah ? " GPU bawaan ini mungkin tidak lebih cepat daripada CPU." : ""}`;

  kotak.onchange = () => {
    pakaiGpu = kotak.checked;
    try {
      localStorage.setItem("orcheflow-gpu", pakaiGpu ? "ya" : "tidak");
    } catch {}
    if (berjalan) status("Jalankan ulang model untuk menerapkan pilihan GPU.");
  };
}

function tampilkanPerangkat() {
  const hw = rekomendasi.hardware;

  for (const li of $("tangga-kelas").children) {
    li.setAttribute("aria-current", li.dataset.kelas === rekomendasi.kelas);
  }

  const data = [
    ["Prosesor", `${hw.cpu} (${hw.core_fisik} core, ${hw.thread} thread)`],
    ["RAM", `${hw.ram_total_gb} GB, kosong ${hw.ram_kosong_gb} GB`],
    ["GPU", hw.gpu.join(", ") || "Tidak terdeteksi"],
    ["Sisa disk", hw.disk_kosong_gb === null ? "Tidak terdeteksi" : `${hw.disk_kosong_gb} GB`],
  ];
  $("info-hardware").replaceChildren(
    ...data.flatMap(([nama, nilai]) => [buat("dt", nama, "opacity-70"), buat("dd", nilai)]),
  );
  $("fitur").textContent = `Fitur offline: ${rekomendasi.fitur.join(", ")}.`;
}

const LABEL_STATUS = {
  disarankan: "Disarankan",
  lambat: "Bisa, tapi lambat",
  tidak_cocok: "Tidak cocok",
};

// Semua model boleh diunduh saat online. RAM hanya jadi peringatan.
function barisKatalog(m, nama) {
  const ada = nama.includes(`${m.id}.gguf`);
  const online = navigator.onLine;
  let label = "Unduh";
  if (ada) label = "Terpasang";
  else if (!m.disk_cukup) label = "Disk penuh";
  else if (!online) label = "Perlu internet";

  const btn = tombol(label, (el) => {
    // Model yang tidak cocok perlu dua kali klik.
    if (m.status === "tidak_cocok" && el.dataset.yakin !== "ya") {
      el.dataset.yakin = "ya";
      el.textContent = "Tetap unduh?";
      setTimeout(() => {
        el.dataset.yakin = "";
        el.textContent = "Unduh";
      }, 4000);
      return;
    }
    unduh(m);
  });
  btn.disabled ||= ada || !online || !m.disk_cukup;

  const li = baris(m.nama, `${m.ukuran_gb} GB, lisensi ${m.lisensi}`, btn);
  li.firstElementChild.append(
    buat("p", `${LABEL_STATUS[m.status]}. ${m.alasan}`, "text-sm font-semibold"),
  );
  if (m.status === "tidak_cocok" && m.disk_cukup) {
    li.firstElementChild.append(
      buat("p", "Bisa diunduh, tetapi mungkin gagal atau membuat perangkat macet saat dijalankan.", "text-sm opacity-70"),
    );
  }
  return li;
}

// Keterangan koneksi di atas status pada menu samping.
function tampilkanKoneksi() {
  let el = $("koneksi");
  if (!el) {
    el = buat("p", "", "mt-auto px-3 text-xs font-semibold");
    el.id = "koneksi";
    $("status").before(el);
    $("status").style.marginTop = "4px";
  }
  el.textContent = navigator.onLine
    ? "● Online: unduhan tersedia"
    : "○ Offline: gunakan model terpasang atau impor";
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

  $("judul-rekomendasi").textContent = "Semua model";
  const saran = rekomendasi.model.map((m) => barisKatalog(m, nama));
  if (rekomendasi.model.every((m) => m.status === "tidak_cocok")) {
    saran.unshift(
      buat("li", "Belum ada model katalog yang cocok. Anda bisa mengimpor file GGUF yang lebih kecil.", "py-3"),
    );
  }
  $("daftar-model").replaceChildren(...saran);

  const milik = terpasang.map((m) => {
    const aktif = berjalan === m.nama_file;
    return baris(
      m.nama_file,
      `${(m.ukuran_byte / 1024 ** 3).toFixed(2)} GB${aktif ? ", sedang berjalan" : ""}`,
      tombol(aktif ? "Hentikan" : "Jalankan", () => (aktif ? hentikan() : jalankan(m.nama_file))),
      tombol("Hapus", (el) => hapus(el, m.nama_file)),
    );
  });
  $("model-terpasang").replaceChildren(
    ...(milik.length ? milik : [buat("li", "Belum ada model. Unduh atau impor satu model.", "py-3")]),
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
    status((await tugas()) ?? "Siap");
  } catch (e) {
    status(String(e));
  } finally {
    sibuk = false;
    $("progres").hidden = true;
    try {
      terpasang = await invoke("daftar_model");
    } catch (e) {
      status(String(e));
    }
    tampilkanModel();
  }
}

const unduh = (model) =>
  kerjakan(`Mengunduh ${model.nama}…`, async () => {
    $("progres-bar").removeAttribute("value");
    $("progres-teks").textContent = "Menghubungi server…";
    $("progres").hidden = false;
    await invoke("unduh_model", { id: model.id });
    return `${model.nama} selesai diunduh`;
  });

const jalankan = (namaFile) =>
  kerjakan("Memuat model…", async () => {
    berjalan = null;
    await invoke("jalankan_model", { namaFile, gpu: pakaiGpu });
    berjalan = namaFile;
    status("Menguji kecepatan…");
    const kecepatan = await invoke("uji_kecepatan");
    // Ambang awal, perlu disesuaikan setelah diuji di perangkat nyata.
    const saran = kecepatan < 5 ? ". Terasa lambat, coba model yang lebih kecil" : "";
    return `Model berjalan di ${pakaiGpu ? "GPU" : "CPU"}: ${kecepatan.toFixed(1)} token/detik${saran}`;
  });

const hentikan = () =>
  kerjakan("Menghentikan model…", async () => {
    await invoke("hentikan_model");
    berjalan = null;
    return "Model dihentikan";
  });

// Klik pertama meminta konfirmasi, klik kedua menghapus.
function hapus(el, namaFile) {
  if (el.dataset.yakin !== "ya") {
    el.dataset.yakin = "ya";
    el.textContent = "Yakin hapus?";
    setTimeout(() => {
      el.dataset.yakin = "";
      el.textContent = "Hapus";
    }, 4000);
    return;
  }
  kerjakan("Menghapus model…", async () => {
    if (berjalan === namaFile) {
      await invoke("hentikan_model");
      berjalan = null;
    }
    await invoke("hapus_model", { namaFile });
    return "Model dihapus";
  });
}

async function impor() {
  const sumber = await open({
    multiple: false,
    filters: [{ name: "Model GGUF", extensions: ["gguf"] }],
  });
  if (!sumber) return;
  await kerjakan("Mengimpor model…", async () => {
    await invoke("impor_model", { sumber });
    return "Model diimpor";
  });
}

// Dipakai chat.js saat pengguna memilih model offline dari dropdown.
window.jalankanLokal = async (namaFile) => {
  if (berjalan === namaFile) return true;
  await jalankan(namaFile);
  return berjalan === namaFile;
};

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
        $("progres-teks").textContent = `${mb} MB diunduh`;
      }
    });
    [rekomendasi, terpasang] = await Promise.all([
      invoke("rekomendasi_model"),
      invoke("daftar_model"),
    ]);
    tampilkanPerangkat();
    siapkanGpu();
    tampilkanModel();
    $("btn-impor").addEventListener("click", () => impor().catch((e) => status(String(e))));
    status("Siap");
  } catch (e) {
    status(`Gagal memuat: ${e}`);
  }
}

mulai();
