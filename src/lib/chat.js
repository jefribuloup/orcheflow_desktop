// Obrolan OrcheFlow Desktop. Riwayat hanya disimpan di memori.

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const $ = (id) => document.getElementById(id);

// Konteks model hanya 2048 token, jadi riwayat yang dikirim dibatasi.
const BATAS_HURUF = 3000;
const BATAS_HURUF_CLOUD = 20000; // Model cloud punya konteks lebih besar.
const SISTEM = {
  role: "system",
  content: "Anda asisten OrcheFlow. Jawab singkat dan jelas dalam bahasa pengguna. Balas sapaan dengan satu kalimat.",
};

let riwayat = [];
let jawaban = null; // { el, teks } selama model menjawab

const status = (teks) => ($("status-chat").textContent = teks);

// ---- Format Markdown sederhana ----
// Teks model selalu dipasang lewat textContent, tidak pernah sebagai HTML.

function elemen(tag, teks, kelas = "") {
  const el = document.createElement(tag);
  el.textContent = teks;
  el.className = kelas;
  return el;
}

// **tebal**, `kode`, dan *miring*.
const POLA_INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*(?![\s*])[^*\n]*[^\s*]\*)/;

function formatBaris(wadah, baris) {
  baris.split(POLA_INLINE).forEach((bagian, i) => {
    if (i % 2 === 0) {
      // Buang ** yang tidak berpasangan, tetapi biarkan pangkat seperti 2**3.
      wadah.append(bagian.replace(/(?<!\d)\*\*|\*\*(?!\d)/g, ""));
    } else if (bagian.startsWith("**")) {
      wadah.append(elemen("strong", bagian.slice(2, -2), "font-semibold"));
    } else if (bagian.startsWith("`")) {
      wadah.append(elemen("code", bagian.slice(1, -1), "font-mono text-sm"));
    } else {
      wadah.append(elemen("em", bagian.slice(1, -1)));
    }
  });
}

function formatTeks(wadah, teks) {
  wadah.replaceChildren();
  teks.split("```").forEach((blok, i) => {
    // Bagian ganjil adalah blok kode.
    if (i % 2 === 1) {
      const kode = blok.replace(/^[\w+-]*\n/, "").replace(/\n$/, "");
      wadah.append(elemen("pre", kode, "my-2 overflow-x-auto rounded-lg bg-black/40 p-3 font-mono text-sm text-white"));
      return;
    }
    blok.split("\n").forEach((baris, n) => {
      if (n > 0) wadah.append("\n");
      const judul = baris.match(/^\s*#{1,6}\s+(.*)/);
      if (judul) {
        wadah.append(elemen("strong", judul[1].replaceAll("**", ""), "font-semibold"));
        return;
      }
      formatBaris(wadah, baris.replace(/^(\s*)[*-]\s+/, "$1• "));
    });
  });
}

function tampilkanPesan(peran, teks) {
  const li = document.createElement("li");
  const nama = document.createElement("p");
  const isi = document.createElement("div");
  nama.textContent = peran === "user" ? "Anda" : "OrcheFlow";
  nama.className = "text-sm font-semibold";
  isi.textContent = teks;
  isi.className = "whitespace-pre-wrap break-words";
  li.append(nama, isi);
  $("daftar-chat").append(li);
  gulirKeBawah();
  return isi;
}

function gulirKeBawah() {
  const daftar = $("daftar-chat");
  daftar.scrollTop = daftar.scrollHeight;
}

// Ambil pesan terbaru yang masih muat. Pesan terakhir selalu ikut.
function riwayatRingkas(batas) {
  const hasil = [];
  let total = 0;
  for (let i = riwayat.length - 1; i >= 0; i--) {
    total += riwayat[i].content.length;
    if (total > batas && hasil.length) break;
    hasil.unshift(riwayat[i]);
  }
  // Percakapan yang dikirim harus diawali pesan pengguna.
  while (hasil.length > 1 && hasil[0].role !== "user") hasil.shift();
  return [SISTEM, ...hasil];
}

function setSibuk(sibuk) {
  // cloud.js membaca tanda ini agar sumber tidak diganti saat model menjawab.
  window.sedangMenjawab = sibuk;
  $("btn-kirim").disabled = sibuk;
  $("btn-baru").disabled = sibuk;
  $("btn-stop").hidden = !sibuk;
}

async function kirim() {
  const teks = $("input-chat").value.trim();
  if (!teks || jawaban) return;
  // Diisi oleh cloud.js saat pengguna memilih model cloud.
  const cloud = window.modelCloud;
  const batas = cloud ? BATAS_HURUF_CLOUD : BATAS_HURUF;
  if (teks.length > batas) {
    status(`Pesan terlalu panjang. Maksimal ${batas} huruf.`);
    return;
  }

  $("input-chat").value = "";
  riwayat.push({ role: "user", content: teks });
  tampilkanPesan("user", teks);
  jawaban = { el: tampilkanPesan("assistant", "…"), teks: "" };
  setSibuk(true);
  status("Sedang memproses, mohon tunggu…");

  let galat = "";
  try {
    if (cloud) {
      await invoke("kirim_pesan_cloud", { ...cloud, pesan: riwayatRingkas(batas) });
    } else {
      await invoke("kirim_pesan", { pesan: riwayatRingkas(batas) });
    }
  } catch (e) {
    galat = String(e);
  }

  if (jawaban.teks) {
    riwayat.push({ role: "assistant", content: jawaban.teks });
    status(galat);
  } else {
    // Tidak ada jawaban: batalkan giliran ini dan kembalikan teks ke kotak isian.
    riwayat.pop();
    jawaban.el.textContent = "(tidak ada jawaban)";
    $("input-chat").value = teks;
    status(galat);
  }
  jawaban = null;
  setSibuk(false);
  $("input-chat").focus();
}

async function mulai() {
  await listen("potongan-chat", ({ payload }) => {
    if (!jawaban) return;
    jawaban.teks += payload;
    formatTeks(jawaban.el, jawaban.teks);
    status("Sedang menjawab…");
    gulirKeBawah();
  });

  $("form-chat").addEventListener("submit", (e) => {
    e.preventDefault();
    kirim();
  });

  // Enter mengirim pesan, Shift+Enter membuat baris baru.
  $("input-chat").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      kirim();
    }
  });

  $("btn-stop").addEventListener("click", () => {
    status("Menghentikan…");
    invoke(window.modelCloud ? "hentikan_jawaban_cloud" : "hentikan_jawaban").catch((e) => status(String(e)));
  });

  const kosongkan = () => {
    riwayat = [];
    $("daftar-chat").replaceChildren();
    status("");
  };
  $("btn-baru").addEventListener("click", kosongkan);

  // Ganti sumber model = obrolan baru, agar obrolan lokal tidak ikut terkirim ke cloud.
  window.addEventListener("sumber-berubah", kosongkan);
}

mulai().catch((e) => status(`Obrolan gagal dimuat: ${e}`));
