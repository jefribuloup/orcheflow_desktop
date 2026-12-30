// Obrolan OrcheFlow Desktop. Riwayat hanya disimpan di memori.

import { t, bahasa, dariRust } from "./i18n.js";

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const $ = (id) => document.getElementById(id);

// Konteks model 4096 token, jadi riwayat dibatasi agar tersisa ruang untuk jawaban.
const BATAS_HURUF = 6000;
const BATAS_HURUF_CLOUD = 20000; // Model cloud punya konteks lebih besar.
const SISTEM = {
  role: "system",
  content: "Anda asisten OrcheFlow. Jawab singkat dan jelas dalam bahasa pengguna. Balas sapaan dengan satu kalimat.",
};

let riwayat = [];
let jawaban = null; // { el, teks } selama model menjawab
let memuat = false; // true saat model offline sedang dimuat
let menunggu = null; // model cloud yang menunggu persetujuan

// Status disimpan sebagai fungsi agar ikut berganti saat bahasa diubah.
let statusKini = () => "";
const status = (teks) => {
  statusKini = teks;
  $("status-chat").textContent = teks();
  btnOffline.hidden = true;
};

// ---- Kuota cloud habis: tawarkan model offline ----
// Pengguna yang memutuskan, aplikasi tidak berpindah sendiri.
const btnOffline = document.createElement("button");
btnOffline.type = "button";
btnOffline.className = "tombol mb-3 self-start";
btnOffline.hidden = true;
$("status-chat").after(btnOffline);

const labelOffline = () => (bahasa === "en" ? "Use offline model" : "Pakai model offline");

function tawarkanOffline(galat) {
  if (!/^(Batas pemakaian tercapai|Saldo di penyedia tidak cukup)/.test(galat)) return;
  btnOffline.textContent = labelOffline();
  btnOffline.hidden = false;
}

btnOffline.addEventListener("click", () => {
  const opsi = [...$("pilih-model").options].find((o) => o.value.startsWith("lokal:"));
  if (opsi) return gantiModel(opsi.value);
  // Belum ada model offline: buka tab Model untuk mengunduh.
  $("tab-model").checked = true;
});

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

function tampilkanPesan(peran, teks, model = "") {
  const li = document.createElement("li");
  const nama = document.createElement("p");
  const isi = document.createElement("div");
  nama.textContent = peran === "user" ? t("chat.anda") : model ? `OrcheFlow · ${model}` : "OrcheFlow";
  nama.className = "text-sm font-semibold";
  if (peran === "user") nama.dataset.i18n = "chat.anda";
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
    const pesan = riwayat[i];
    const sisa = batas - total;
    total += pesan.content.length;
    if (total > batas && hasil.length) {
      // Jawaban terakhir terlalu panjang: kirim ujungnya agar bisa diteruskan.
      if (hasil.length === 1 && pesan.role === "assistant" && i > 0 && sisa > 0) {
        const tanya = riwayat[i - 1];
        const ujung = pesan.content.slice(-Math.max(sisa - tanya.content.length, 1000));
        hasil.unshift(tanya, { role: "assistant", content: ujung });
      }
      break;
    }
    hasil.unshift(pesan);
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
  $("pilih-model").disabled = sibuk;
  $("btn-stop").hidden = !sibuk;
}

async function kirim() {
  const teks = $("input-chat").value.trim();
  if (!teks || jawaban || memuat) return;
  // Diisi oleh cloud.js saat pengguna memilih model cloud.
  const cloud = window.modelCloud;
  const batas = cloud ? BATAS_HURUF_CLOUD : BATAS_HURUF;
  if (teks.length > batas) {
    status(() => t("chat.terlalu_panjang", { batas }));
    return;
  }

  // Pesan dikirim ke model yang aktif: batalkan pilihan cloud yang belum disetujui.
  if (menunggu) tutupKonfirmasi();
  const namaModel = cloud ? cloud.model : (window.lokalBerjalan ?? "").replace(/\.gguf$/i, "");

  $("input-chat").value = "";
  riwayat.push({ role: "user", content: teks });
  tampilkanPesan("user", teks);
  jawaban = { el: tampilkanPesan("assistant", "…", namaModel), teks: "" };
  setSibuk(true);
  status(() => t("chat.memproses"));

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
    status(() => dariRust(galat));
  } else {
    // Tidak ada jawaban: batalkan giliran ini dan kembalikan teks ke kotak isian.
    riwayat.pop();
    jawaban.el.textContent = t("chat.tanpa_jawaban");
    jawaban.el.dataset.i18n = "chat.tanpa_jawaban";
    $("input-chat").value = teks;
    status(() => dariRust(galat));
  }
  if (cloud) tawarkanOffline(galat);
  jawaban = null;
  setSibuk(false);
  $("input-chat").focus();
}

// ---- Penjelasan saat model gagal dimuat ----

// [pola penyebab, saran Indonesia, saran English]
const SARAN = [
  [/GPU/, "Matikan pilihan GPU di menu Perangkat, lalu jalankan lagi.", "Turn off the GPU option in the Device menu, then run it again."],
  [/RAM|memor|habis|timed out/i, "Tutup aplikasi lain, atau pilih model yang lebih kecil di menu Model.", "Close other apps, or pick a smaller model in the Models menu."],
  [/tidak ditemukan|not found/i, "Hapus model ini di menu Model, lalu unduh atau impor ulang.", "Delete this model in the Models menu, then download or import it again."],
  [/llama-server/, "Komponen aplikasi bermasalah. Pasang ulang OrcheFlow dan periksa antivirus.", "An app component is broken. Reinstall OrcheFlow and check your antivirus."],
];
const SARAN_UMUM = [
  null,
  "Coba jalankan lagi, pilih model yang lebih kecil, atau pakai model cloud.",
  "Try again, pick a smaller model, or use a cloud model.",
];

// Popup detail: ringkasan di obrolan, penjelasan lengkap dibuka lewat tombol Detail.
const popup = elemen("dialog", "", "m-auto w-full max-w-md rounded-2xl border border-garis bg-white p-5 text-neutral-900 backdrop:bg-black/50 dark:border-white/10 dark:bg-neutral-900 dark:text-neutral-100");
const popupJudul = elemen("h3", "", "text-base font-semibold");
const popupSebab = elemen("p", "", "mt-3 text-sm break-words");
const popupSaran = elemen("p", "", "mt-3 text-sm break-words");
const popupTutup = elemen("button", "", "tombol mt-4");
popupTutup.type = "button";
popupTutup.addEventListener("click", () => popup.close());
popup.append(popupJudul, popupSebab, popupSaran, popupTutup);
document.body.append(popup);

const btnDetail = elemen("button", "Detail", "ml-2 cursor-pointer font-semibold underline");
btnDetail.type = "button";
let sebabGagal = "";

function isiPopup() {
  const en = bahasa === "en";
  const [, id, inggris] = SARAN.find(([pola]) => pola.test(sebabGagal)) ?? SARAN_UMUM;
  // Buang kalimat pembuka yang sama dengan judul popup.
  const sebab = dariRust(sebabGagal).replace(/^(Model gagal dimuat|Model failed to load)\.\s*/, "");
  popupJudul.textContent = en ? "The model could not be loaded" : "Model gagal dimuat";
  popupSebab.textContent = `${en ? "Cause" : "Penyebab"}: ${sebab || (en ? "unknown" : "tidak diketahui")}`;
  popupSaran.textContent = `${en ? "What to do" : "Solusi"}: ${en ? inggris : id}`;
  popupTutup.textContent = en ? "Close" : "Tutup";
}

btnDetail.addEventListener("click", () => {
  isiPopup();
  popup.showModal();
});

// ---- Ganti model di obrolan yang sama ----

// Samakan dropdown dengan model yang sedang dipakai.
function selaraskan() {
  if (memuat || menunggu) return;
  const pilihan = $("pilih-model");
  const ada = (nilai) => [...pilihan.options].some((o) => o.value === nilai);

  // Daftar cloud diganti: kembali ke model perangkat.
  if (window.modelCloud && !ada(`cloud:${window.modelCloud.model}`)) {
    window.modelCloud = null;
    window.dispatchEvent(new Event("sumber-berubah"));
  }
  const nilai = window.modelCloud
    ? `cloud:${window.modelCloud.model}`
    : window.lokalBerjalan ? `lokal:${window.lokalBerjalan}` : "";
  pilihan.value = ada(nilai) ? nilai : "";
}

function tutupKonfirmasi() {
  menunggu = null;
  $("konfirmasi-cloud").hidden = true;
  selaraskan();
}

function pakaiCloud(cloud) {
  window.modelCloud = cloud;
  tutupKonfirmasi();
  window.dispatchEvent(new Event("sumber-berubah"));
  status(() => t("chat.diganti", { model: cloud.model }));
}

async function gantiModel(nilai) {
  $("tab-chat").checked = true;
  if (jawaban || memuat) {
    status(() => t("chat.tunggu"));
    if (!memuat) selaraskan();
    return;
  }
  menunggu = null;
  $("konfirmasi-cloud").hidden = true;

  if (nilai.startsWith("cloud:")) {
    const cloud = window.sumberCloud?.(nilai.slice(6));
    if (!cloud) return selaraskan();
    // Minta persetujuan jika riwayat akan dikirim ke penyedia yang baru.
    if (riwayat.length && window.modelCloud?.penyedia !== cloud.penyedia) {
      menunggu = cloud;
      $("pilih-model").value = nilai;
      $("konfirmasi-cloud").hidden = false;
      return;
    }
    return pakaiCloud(cloud);
  }

  window.modelCloud = null;
  window.dispatchEvent(new Event("sumber-berubah"));
  if (!nilai.startsWith("lokal:")) return selaraskan();

  memuat = true;
  $("pilih-model").disabled = true;
  $("btn-kirim").disabled = true;
  status(() => t("chat.memuat_lokal"));
  const berhasil = await window.jalankanLokal(nilai.slice(6));
  memuat = false;
  $("pilih-model").disabled = false;
  $("btn-kirim").disabled = false;
  // Penyebab kegagalan ditulis app.js di status menu samping.
  const sebab = berhasil ? "" : $("status").textContent;
  sebabGagal = sebab;
  status(() =>
    berhasil ? t("chat.model_siap") : bahasa === "en" ? "Model failed to load." : "Model gagal dimuat.",
  );
  if (!berhasil) $("status-chat").append(btnDetail);
  selaraskan();
}

async function mulai() {
  await listen("potongan-chat", ({ payload }) => {
    if (!jawaban) return;
    jawaban.teks += payload;
    formatTeks(jawaban.el, jawaban.teks);
    status(() => t("chat.menjawab"));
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
    status(() => t("chat.menghentikan"));
    invoke(window.modelCloud ? "hentikan_jawaban_cloud" : "hentikan_jawaban").catch((e) => status(() => dariRust(e)));
  });

  $("pilih-model").addEventListener("change", (e) => gantiModel(e.target.value));
  window.addEventListener("minta-model", (e) => gantiModel(e.detail));
  window.addEventListener("model-berubah", selaraskan);
  $("btn-setuju-cloud").addEventListener("click", () => menunggu && pakaiCloud(menunggu));
  $("btn-batal-cloud").addEventListener("click", tutupKonfirmasi);
  selaraskan();

  const kosongkan = () => {
    riwayat = [];
    $("daftar-chat").replaceChildren();
    status(() => "");
    tutupKonfirmasi();
  };
  $("btn-baru").addEventListener("click", kosongkan);

}

window.addEventListener("bahasa-berubah", () => {
  const tampil = !btnOffline.hidden;
  const adaDetail = btnDetail.isConnected;
  status(statusKini);
  if (adaDetail) $("status-chat").append(btnDetail);
  if (popup.open) isiPopup();
  btnOffline.textContent = labelOffline();
  btnOffline.hidden = !tampil;
});

mulai().catch((e) => status(() => t("chat.gagal", { e: dariRust(e) })));
