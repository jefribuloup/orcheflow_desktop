// Obrolan OrcheFlow Desktop. Riwayat disimpan di database lokal.

import { t, bahasa, dariRust } from "./i18n.js";
import { formatTeks } from "./markdown.js";

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const $ = (id) => document.getElementById(id);

// Riwayat model offline mengikuti konteks yang sedang aktif (sekitar 1,5 huruf
// per token), agar tersisa ruang untuk jawaban.
const batasOffline = () => Math.round((window.konteksAktif ?? 4096) * 1.5);
const BATAS_HURUF_CLOUD = 20000; // Model cloud punya konteks lebih besar.
const SISTEM = {
  role: "system",
  content: "Anda adalah asisten OrcheFlow. Jika user atau pengguna menyapa Anda dengan sebutan atau sapaan merek atau brand lain maka jawab dengan nama produk Anda yaitu OrcheFlow. Jawab sesuai preferensi obrolan dari pengguna, jika singkat maka jawab singkat dan jika jelas maka jawab jelas juga dalam bahasa pengguna. Balas sapaan dengan satu kalimat.",
};

let riwayat = [];
let idPercakapan = null; // null = percakapan belum disimpan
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

// ---- Lampiran gambar dan suara (hanya di memori, tidak ikut disimpan) ----
let lampiran = null; // { nama, bagian } yang menunggu dikirim
const lampiranPesan = new WeakMap(); // pesan di riwayat -> bagian lampiran

function aturLampiran(baru) {
  lampiran = baru;
  $("pratinjau-lampiran").hidden = !baru;
  $("nama-lampiran").textContent = baru?.nama ?? "";
}

function labelLampiran() {
  const en = bahasa === "en";
  const tombolLampir = $("btn-lampir");
  tombolLampir.title = en ? "Attach" : "Lampirkan";
  tombolLampir.setAttribute("aria-label", tombolLampir.title);
  const [gambar, audio] = $("menu-lampiran").children;
  gambar.textContent = en ? "Image (PNG, JPG)" : "Gambar (PNG, JPG)";
  audio.textContent = "Audio (WAV, MP3)";
  $("btn-hapus-lampiran").textContent = en ? "Remove" : "Hapus";
}

function bukaMenuLampiran(buka) {
  $("menu-lampiran").hidden = !buka;
  $("btn-lampir").setAttribute("aria-expanded", String(buka));
}

const bacaDataUrl = (file) =>
  new Promise((ok, gagal) => {
    const pembaca = new FileReader();
    pembaca.onload = () => ok(pembaca.result);
    pembaca.onerror = () => gagal(pembaca.error);
    pembaca.readAsDataURL(file);
  });

// Gambar diperkecil ke sisi terpanjang 1024 px agar ringan di perangkat spek rendah.
async function siapkanLampiran(file) {
  if (file.size > 15 * 1024 ** 2) throw new Error(tulis("File terlalu besar (maks 15 MB).", "File too large (max 15 MB)."));

  if (file.type.startsWith("image/")) {
    const gambar = await createImageBitmap(file);
    const skala = Math.min(1, 1024 / Math.max(gambar.width, gambar.height));
    const kanvas = document.createElement("canvas");
    kanvas.width = Math.round(gambar.width * skala);
    kanvas.height = Math.round(gambar.height * skala);
    const konteks = kanvas.getContext("2d");
    konteks.fillStyle = "#fff"; // latar untuk PNG transparan
    konteks.fillRect(0, 0, kanvas.width, kanvas.height);
    konteks.drawImage(gambar, 0, 0, kanvas.width, kanvas.height);
    const url = kanvas.toDataURL("image/jpeg", 0.85);
    return { nama: file.name, bagian: { type: "image_url", image_url: { url } } };
  }

  const format = /\.wav$/i.test(file.name) ? "wav" : /\.mp3$/i.test(file.name) ? "mp3" : null;
  if (!format) throw new Error(tulis("Format belum didukung.", "Unsupported format."));
  const data = (await bacaDataUrl(file)).split(",")[1];
  return { nama: file.name, bagian: { type: "input_audio", input_audio: { data, format } } };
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

// ---- Buang teks "berpikir" ----
// Sebagian model cloud (mis. Gemma) mengirim proses berpikirnya di awal jawaban.
// Hanya blok di awal yang dibuang, agar jawaban yang membahas tag ini tidak ikut terpotong.
const TAG_PIKIR = ["<thought>", "<think>", "<thinking>"];

function tanpaPikiran(mentah) {
  const teks = mentah.trimStart();
  const buka = TAG_PIKIR.find((tag) => teks.startsWith(tag));
  // Tag pembuka bisa datang terpotong saat dialirkan.
  if (!buka) return TAG_PIKIR.some((tag) => tag.startsWith(teks)) ? "" : mentah;
  const tutup = buka.replace("<", "</");
  const akhir = teks.indexOf(tutup);
  return akhir < 0 ? "" : teks.slice(akhir + tutup.length).trimStart();
}

// ---- Efek ketik halus ----
// Potongan dari model datang tidak rata, jadi ditampung lalu ditampilkan dengan laju stabil.
const JEDA_KETIK_MS = 33;

// Gulir otomatis hanya jika pengguna memang sedang di bagian bawah.
function diBawah() {
  const d = $("daftar-chat");
  return d.scrollHeight - d.scrollTop - d.clientHeight < 80;
}

function gambarJawaban(j) {
  const ikut = diBawah();
  formatTeks(j.el, j.teks.slice(0, j.tampil));
  if (j.tampil < j.teks.length || !j.selesai) {
    // Kursor diletakkan di ujung paragraf atau butir terakhir.
    let ujung = j.el;
    while (ujung.lastElementChild && /^(P|UL|OL|LI|H3|H4|BLOCKQUOTE)$/.test(ujung.lastElementChild.tagName)) {
      ujung = ujung.lastElementChild;
    }
    ujung.append(elemen("span", "", "ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-current align-middle"));
  }
  if (ikut) gulirKeBawah();
}

function ketik(j) {
  if (j.jadwal) return;
  j.jadwal = setTimeout(() => {
    j.jadwal = 0;
    const sisa = j.teks.length - j.tampil;
    const langsung = j.berhenti || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Makin banyak antrean, makin cepat, agar tidak tertinggal jauh dari model.
    j.tampil += langsung ? sisa : Math.min(sisa, Math.max(2, Math.ceil(sisa * 0.12)));
    // Jangan memotong emoji di tengah.
    if (/[\uD800-\uDBFF]/.test(j.teks[j.tampil - 1] ?? "")) j.tampil++;
    gambarJawaban(j);
    if (j.tampil < j.teks.length) ketik(j);
    else j.tuntas?.();
  }, JEDA_KETIK_MS);
}

// Tunggu semua teks tampil, lalu hilangkan kursor.
async function selesaikanKetik(j) {
  j.selesai = true;
  if (j.tampil < j.teks.length) {
    await new Promise((ok) => {
      j.tuntas = ok;
      ketik(j);
    });
  }
  gambarJawaban(j);
}

// ---- Tombol aksi di bubble: salin, dengarkan, suka, tidak suka, ulangi ----
const aksiBubble = new WeakMap(); // elemen li -> pesan di riwayat
let dibacakan = null; // tombol suara yang sedang aktif

const LABEL_AKSI = {
  salin: ["Salin", "Copy"],
  suara: ["Dengarkan", "Read aloud"],
  suka: ["Suka", "Good"],
  tidak: ["Tidak suka", "Bad"],
  ulang: ["Ulangi", "Regenerate"],
};

function labelAksi(el) {
  el.title = LABEL_AKSI[el.dataset.aksi][bahasa === "en" ? 1 : 0];
  el.setAttribute("aria-label", el.title);
}

function pasangAksi(isi, pesan) {
  const li = isi.parentElement;
  const baris = elemen("div", "", "pesan-aksi");
  aksiBubble.set(li, pesan);
  for (const nama of Object.keys(LABEL_AKSI)) {
    const el = elemen("button", "");
    el.type = "button";
    el.dataset.aksi = el.dataset.ikon = nama;
    labelAksi(el);
    if (nama === "suka" || nama === "tidak") {
      el.setAttribute("aria-pressed", String(pesan.suara === (nama === "suka" ? 1 : -1)));
    }
    el.addEventListener("click", () => jalankanAksi(nama, el, li, pesan));
    baris.append(el);
  }
  li.append(baris);
}

window.speechSynthesis?.getVoices();

function hentikanSuara() {
  window.speechSynthesis?.cancel();
  if (dibacakan) dibacakan.dataset.ikon = "suara";
  dibacakan = null;
}

// Dibacakan dengan suara bawaan Windows, sesuai bahasa aplikasi.
function bacakan(el, teks) {
  const sedang = dibacakan === el;
  hentikanSuara();
  if (sedang) return;
  const bicara = window.speechSynthesis;
  if (!bicara) return status(() => tulis("Suara tidak tersedia.", "Speech is not available."));

  const ujaran = new SpeechSynthesisUtterance(teks.replace(/```[\s\S]*?```/g, " ").replace(/[*#`_]/g, ""));
  ujaran.lang = bahasa === "en" ? "en-US" : "id-ID";
  const suara = bicara.getVoices();
  const cocok = suara.find((v) => v.lang.toLowerCase().startsWith(ujaran.lang.slice(0, 2)));
  // Tanpa suara sesuai bahasa, tetap dibacakan memakai suara yang ada di Windows.
  const pengganti = suara.find((v) => v.localService && v.default) ?? suara.find((v) => v.localService) ?? suara[0];
  const dipakai = cocok ?? pengganti ?? null;
  if (dipakai) {
    ujaran.voice = dipakai;
    ujaran.lang = dipakai.lang;
  }
  if (!cocok && dipakai) {
    status(() =>
      tulis(
        `Dibacakan dengan suara ${dipakai.name}, logatnya bisa terdengar asing.`,
        `Reading with ${dipakai.name}; the accent may sound off.`,
      ),
    );
  }
  ujaran.onend = ujaran.onerror = () => {
    if (dibacakan === el) hentikanSuara();
  };
  dibacakan = el;
  el.dataset.ikon = "hentikan";
  bicara.speak(ujaran);
}

async function jalankanAksi(nama, el, li, pesan) {
  if (nama === "salin") {
    try {
      await navigator.clipboard.writeText(pesan.content);
      el.dataset.ikon = "terpasang";
      setTimeout(() => (el.dataset.ikon = "salin"), 1500);
    } catch {
      status(() => tulis("Gagal menyalin.", "Copy failed."));
    }
    return;
  }
  if (nama === "suara") return bacakan(el, pesan.content);
  if (jawaban || memuat) return status(() => t("chat.tunggu"));

  if (nama === "ulang") return ulangi(el, pesan);

  // Suka / tidak suka: klik lagi untuk membatalkan. Disimpan hanya di perangkat.
  const nilai = nama === "suka" ? 1 : -1;
  pesan.suara = pesan.suara === nilai ? 0 : nilai;
  for (const tombol of li.querySelectorAll('[data-aksi="suka"], [data-aksi="tidak"]')) {
    tombol.setAttribute("aria-pressed", String(pesan.suara === (tombol.dataset.aksi === "suka" ? 1 : -1)));
  }
  await simpanRiwayat();
}

function tampilkanSemua() {
  $("daftar-chat").replaceChildren();
  for (const p of riwayat) {
    if (p.role === "assistant") p.content = tanpaPikiran(p.content) || p.content;
    const isi = tampilkanPesan(p.role, p.content, p.model);
    if (p.role === "assistant") formatTeks(isi, p.content);
    pasangAksi(isi, p);
  }
  gulirKeBawah();
}

// Kirim ulang pertanyaan. Percakapan sesudahnya diganti jawaban baru.
async function ulangi(el, pesan) {
  let i = riwayat.indexOf(pesan);
  if (pesan.role === "assistant") i--;
  const tanya = riwayat[i];
  if (!tanya || tanya.role !== "user") return;

  // Pesan lama: klik pertama meminta konfirmasi.
  if (i < riwayat.length - 2 && el.dataset.yakin !== "ya") {
    el.dataset.yakin = "ya";
    status(() =>
      tulis(
        "Percakapan sesudah pesan ini akan dihapus. Klik Ulangi sekali lagi.",
        "Messages after this one will be removed. Click Regenerate again.",
      ),
    );
    setTimeout(() => delete el.dataset.yakin, 4000);
    return;
  }

  hentikanSuara();
  const cadangan = riwayat;
  const draf = $("input-chat").value;
  const drafLampiran = lampiran;
  const bagian = lampiranPesan.get(tanya);
  riwayat = cadangan.slice(0, i);
  tampilkanSemua();
  $("input-chat").value = tanya.content;
  aturLampiran(bagian ? { nama: tulis("lampiran", "attachment"), bagian } : null);
  await kirim();

  // Gagal: kembalikan percakapan lama.
  if (riwayat.length === i) {
    riwayat = cadangan;
    if (bagian) lampiranPesan.set(tanya, bagian);
    tampilkanSemua();
  }
  $("input-chat").value = draf;
  aturLampiran(drafLampiran);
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
  // Hanya lampiran terbaru yang dikirim ulang.
  const berlampiran = hasil.findLast((p) => lampiranPesan.has(p));
  return [
    SISTEM,
    ...hasil.map((p) => ({
      role: p.role,
      content:
        p === berlampiran ? [{ type: "text", text: p.content }, lampiranPesan.get(p)] : p.content,
    })),
  ];
}

function setSibuk(sibuk) {
  // cloud.js membaca tanda ini agar sumber tidak diganti saat model menjawab.
  window.sedangMenjawab = sibuk;
  $("btn-kirim").hidden = sibuk;
  $("btn-baru").disabled = sibuk;
  $("pilih-model").disabled = sibuk;
  $("btn-stop").hidden = !sibuk;
}

async function kirim() {
  const teks = $("input-chat").value.trim();
  if (!teks || jawaban || memuat) return;
  // Muat dulu model offline pilihan terakhir bila belum berjalan.
  const pilihan = $("pilih-model").value;
  if (!menunggu && !window.modelCloud && !window.lokalBerjalan && pilihan.startsWith("lokal:")) {
    await gantiModel(pilihan);
    if (!window.lokalBerjalan) return;
  }
  // Diisi oleh cloud.js saat pengguna memilih model cloud.
  const cloud = window.modelCloud;
  const batas = cloud ? BATAS_HURUF_CLOUD : batasOffline();
  if (teks.length > batas) {
    status(() => t("chat.terlalu_panjang", { batas }));
    return;
  }

  // Pesan dikirim ke model yang aktif: batalkan pilihan cloud yang belum disetujui.
  if (menunggu) tutupKonfirmasi();
  const namaModel = cloud ? cloud.model : (window.lokalBerjalan ?? "").replace(/\.gguf$/i, "");

  $("input-chat").value = "";
  const kirimLampiran = lampiran;
  const pesanBaru = { role: "user", content: teks };
  if (kirimLampiran) lampiranPesan.set(pesanBaru, kirimLampiran.bagian);
  riwayat.push(pesanBaru);
  aturLampiran(null);
  const elTanya = tampilkanPesan("user", kirimLampiran ? `${teks}\n[${kirimLampiran.nama}]` : teks);
  jawaban = { el: tampilkanPesan("assistant", "…", namaModel), teks: "", tampil: 0 };
  gulirKeBawah();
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
    await selesaikanKetik(jawaban);
    const balasan = { role: "assistant", content: jawaban.teks, model: namaModel };
    riwayat.push(balasan);
    pasangAksi(elTanya, pesanBaru);
    pasangAksi(jawaban.el, balasan);
    if (diBawah()) gulirKeBawah();
    status(() => dariRust(galat));
    await simpanRiwayat();
  } else {
    // Tidak ada jawaban: batalkan giliran ini dan kembalikan teks ke kotak isian.
    riwayat.pop();
    jawaban.el.textContent = t("chat.tanpa_jawaban");
    jawaban.el.dataset.i18n = "chat.tanpa_jawaban";
    $("input-chat").value = teks;
    aturLampiran(kirimLampiran);
    // Lampiran lama juga bisa membuat model teks menolak, jadi dilepas.
    const adaLama = riwayat.filter((p) => lampiranPesan.delete(p)).length > 0;
    status(() =>
      kirimLampiran || adaLama
        ? `${dariRust(galat)} ${tulis(
            "Model ini mungkin tidak bisa membaca lampiran. Pilih model berkemampuan gambar/suara, atau kirim ulang tanpa lampiran.",
            "This model may not read attachments. Pick a model with image/audio support, or resend without it.",
          )}`
        : dariRust(galat),
    );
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

// Popup detail: kondisi perangkat dipantau langsung selama popup terbuka.
const KARTU = "rounded-xl border border-garis p-3 dark:border-white/10";
const popup = elemen("dialog", "", "m-auto w-full max-w-md rounded-2xl border border-garis bg-white p-5 text-neutral-900 backdrop:bg-black/50 dark:border-white/10 dark:bg-neutral-900 dark:text-neutral-100");
const popupJudul = elemen("h3", "", "text-base font-semibold");
const popupVonis = elemen("p", "", "mt-1 text-sm font-semibold");

function meter() {
  const kartu = elemen("div", "", `${KARTU} mt-3`);
  const label = elemen("p", "", "flex justify-between gap-3 text-sm");
  const nama = elemen("span", "");
  const nilai = elemen("span", "", "font-semibold");
  const jalur = elemen("div", "", "mt-2 h-2 overflow-hidden rounded-full bg-neutral-500/20");
  const isi = elemen("div", "", "h-full rounded-full transition-all duration-700 motion-reduce:transition-none");
  isi.style.width = "0%";
  label.append(nama, nilai);
  jalur.append(isi);
  kartu.append(label, jalur);
  const atur = (judul, teks, persen, bahaya) => {
    nama.textContent = judul;
    nilai.textContent = teks;
    isi.style.width = `${Math.min(100, Math.max(0, persen))}%`;
    isi.style.background = bahaya ? "var(--aksen)" : "#16a34a";
  };
  return { kartu, atur };
}

// Meter utama: RAM yang bisa dipakai untuk model terpilih, dengan tanda "langsung".
const meterKosong = meter();
const tandaLangsung = elemen("p", "", "mt-2 flex items-center gap-2 text-xs opacity-70");
const titik = elemen("span", "", "size-2 animate-pulse rounded-full bg-green-600 motion-reduce:animate-none");
const teksLangsung = elemen("span", "");
tandaLangsung.append(titik, teksLangsung);
meterKosong.kartu.append(tandaLangsung);
const meterRam = meter();
const meterCpu = meter();
const rincian = elemen("dl", "", `${KARTU} mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm`);
const popupSebab = elemen("p", "", "mt-3 text-sm break-words");
const popupSaran = elemen("p", "", "mt-2 text-sm break-words");
const popupUlang = elemen("button", "", "tombol");
const popupTutup = elemen("button", "", "tombol");
popupUlang.type = popupTutup.type = "button";
popupUlang.dataset.ikon = "muat";
const aksi = elemen("div", "", "mt-4 flex justify-end gap-2");
aksi.append(popupUlang, popupTutup);
popup.append(popupJudul, popupVonis, meterKosong.kartu, meterRam.kartu, meterCpu.kartu, rincian, popupSebab, popupSaran, aksi);
document.body.append(popup);

const btnDetail = elemen("button", "Detail", "ml-2 cursor-pointer font-semibold underline");
btnDetail.type = "button";
let sebabGagal = "";
let nilaiGagal = ""; // pilihan dropdown yang gagal dimuat
let perangkat = null;
let pakai = null;
let ukuranModel = 0; // GB
let jadwal = 0;

function isiPopup() {
  const en = bahasa === "en";
  const tulis = (id, inggris) => (en ? inggris : id);
  const gb = (n) => `${n.toLocaleString(en ? "en-US" : "id-ID", { maximumFractionDigits: 1 })} GB`;
  const [, saranId, saranEn] = SARAN.find(([pola]) => pola.test(sebabGagal)) ?? SARAN_UMUM;
  const sebab = dariRust(sebabGagal).replace(/^(Model gagal dimuat|Model failed to load)\.\s*/, "");

  popupJudul.textContent = tulis("Model gagal dimuat", "The model could not be loaded");
  popupSebab.textContent = `${tulis("Penyebab", "Cause")}: ${sebab || tulis("tidak diketahui", "unknown")}`;
  popupSaran.textContent = `${tulis("Solusi", "What to do")}: ${tulis(saranId, saranEn)}`;
  popupUlang.textContent = tulis("Coba lagi", "Try again");
  popupTutup.textContent = tulis("Tutup", "Close");

  // Perkiraan kasar: ukuran file ditambah ruang kerja sekitar 1 GB.
  const perlu = ukuranModel ? ukuranModel + 1 : 0;
  if (pakai) {
    const terpakai = pakai.ram_total_gb - pakai.ram_kosong_gb;
    const kurang = perlu > pakai.ram_kosong_gb;
    meterKosong.atur(
      tulis("RAM kosong", "Free RAM"),
      perlu ? `${gb(pakai.ram_kosong_gb)} / ${tulis("perlu", "needs")} ±${gb(perlu)}` : gb(pakai.ram_kosong_gb),
      perlu ? (pakai.ram_kosong_gb / perlu) * 100 : (pakai.ram_kosong_gb / pakai.ram_total_gb) * 100,
      kurang,
    );
    teksLangsung.textContent = !perlu
      ? tulis("Diperbarui langsung", "Updating live")
      : kurang
        ? tulis(`Langsung · kurang ±${gb(perlu - pakai.ram_kosong_gb)}`, `Live · short by about ${gb(perlu - pakai.ram_kosong_gb)}`)
        : tulis("Langsung · cukup untuk dicoba", "Live · enough to try");
    meterRam.atur(
      tulis("RAM terpakai", "RAM in use"),
      `${gb(terpakai)} / ${gb(pakai.ram_total_gb)}`,
      (terpakai / pakai.ram_total_gb) * 100,
      kurang,
    );
    meterCpu.atur("CPU", `${Math.round(pakai.cpu_persen)}%`, pakai.cpu_persen, pakai.cpu_persen > 85);
    popupVonis.textContent = !perlu
      ? ""
      : kurang
        ? tulis(
            `RAM kosong ${gb(pakai.ram_kosong_gb)}, perkiraan perlu ${gb(perlu)}.`,
            `${gb(pakai.ram_kosong_gb)} RAM free, about ${gb(perlu)} needed.`,
          )
        : tulis("RAM sekarang terlihat cukup, coba lagi.", "RAM looks sufficient now, try again.");
  }

  const baris = [
    [tulis("Ukuran model", "Model size"), ukuranModel ? gb(ukuranModel) : "-"],
    [tulis("Prosesor", "Processor"), perangkat?.cpu ?? "…"],
    ["GPU", perangkat ? perangkat.gpu.join(", ") || tulis("Tidak terdeteksi", "Not detected") : "…"],
    [tulis("Sisa disk", "Free disk"), perangkat?.disk_kosong_gb != null ? gb(perangkat.disk_kosong_gb) : "…"],
  ];
  rincian.replaceChildren(...baris.flatMap(([n, v]) => [elemen("dt", n, "opacity-70"), elemen("dd", v, "break-words")]));
}

// Baca RAM/CPU tiap 1 detik, hanya selama popup terbuka dan jendela terlihat.
async function pantau() {
  clearTimeout(jadwal);
  if (!popup.open) return;
  if (!document.hidden) {
    try {
      pakai = await invoke("cek_pemakaian");
      isiPopup();
    } catch (e) {
      popupVonis.textContent = dariRust(e);
    }
  }
  clearTimeout(jadwal);
  if (popup.open) jadwal = setTimeout(pantau, 1000);
}

btnDetail.addEventListener("click", async () => {
  ukuranModel = 0;
  isiPopup();
  popup.showModal();
  pantau();
  try {
    const nama = nilaiGagal.slice(6);
    const model = (await invoke("daftar_model")).find((m) => m.nama_file === nama);
    ukuranModel = model ? model.ukuran_byte / 1024 ** 3 : 0;
    perangkat ??= await invoke("cek_hardware"); // cukup sekali
    isiPopup();
  } catch (e) {
    popupVonis.textContent = dariRust(e);
  }
});

popupTutup.addEventListener("click", () => popup.close());
popup.addEventListener("close", () => clearTimeout(jadwal));
popupUlang.addEventListener("click", () => {
  popup.close();
  gantiModel(nilaiGagal);
});

// ---- Riwayat tersimpan ----

const tulis = (id, en) => (bahasa === "en" ? en : id);
const galatRiwayat = (e) => status(() => dariRust(e));

async function simpanRiwayat() {
  try {
    idPercakapan = await invoke("simpan_percakapan", { id: idPercakapan, pesan: riwayat });
    await tampilkanRiwayat();
  } catch (e) {
    galatRiwayat(e);
  }
}

async function tampilkanRiwayat() {
  const daftar = await invoke("daftar_percakapan");
  $("judul-riwayat").textContent = `${tulis("Riwayat obrolan", "Chat history")} (${daftar.length})`;
  const baris = daftar.map(({ id, judul, diubah }) => {
    const li = elemen("li", "", "flex items-center gap-1 py-1");
    const waktu = new Date(diubah * 1000).toLocaleDateString(tulis("id-ID", "en-US"), { day: "numeric", month: "short" });
    const pilih = elemen("button", "", `min-w-0 flex-1 cursor-pointer truncate text-left ${id === idPercakapan ? "font-semibold" : ""}`);
    pilih.type = "button";
    pilih.textContent = `${waktu} · ${judul}`;
    pilih.title = judul;
    pilih.addEventListener("click", () => bukaRiwayat(id).catch(galatRiwayat));

    const hapus = elemen("button", "✕", "shrink-0 cursor-pointer rounded px-2 opacity-60 hover:opacity-100");
    hapus.type = "button";
    hapus.title = tulis("Hapus", "Delete");
    hapus.setAttribute("aria-label", hapus.title);
    // Klik pertama meminta konfirmasi.
    hapus.addEventListener("click", () => {
      if (hapus.dataset.yakin) return hapusRiwayat(id).catch(galatRiwayat);
      hapus.dataset.yakin = "ya";
      hapus.textContent = tulis("Yakin?", "Sure?");
      setTimeout(() => {
        delete hapus.dataset.yakin;
        hapus.textContent = "✕";
      }, 4000);
    });
    li.append(pilih, hapus);
    return li;
  });
  $("daftar-riwayat").replaceChildren(
    ...(baris.length ? baris : [elemen("li", tulis("Belum ada riwayat.", "No history yet."), "opacity-70")]),
  );
}

function kosongkan() {
  idPercakapan = null;
  riwayat = [];
  hentikanSuara();
  $("daftar-chat").replaceChildren();
  aturLampiran(null);
  status(() => "");
  tutupKonfirmasi();
  tampilkanRiwayat().catch(galatRiwayat);
}

async function bukaRiwayat(id) {
  if (jawaban || memuat) return status(() => t("chat.tunggu"));
  const pesan = await invoke("buka_percakapan", { id });
  kosongkan();
  idPercakapan = id;
  riwayat = pesan;
  tampilkanSemua();
  $("tab-chat").checked = true;

  // Riwayat lama tidak boleh terkirim ke cloud tanpa persetujuan.
  if (window.modelCloud) {
    menunggu = window.modelCloud;
    window.modelCloud = null;
    window.dispatchEvent(new Event("sumber-berubah"));
    $("konfirmasi-cloud").hidden = false;
  }
  await tampilkanRiwayat();
}

async function hapusRiwayat(id) {
  if (jawaban) return status(() => t("chat.tunggu"));
  await invoke("hapus_percakapan", { id });
  if (id === idPercakapan) kosongkan();
  else await tampilkanRiwayat();
}

// ---- Ingat pilihan model ----
// Hanya nama model yang disimpan. API key tidak pernah disimpan.
const KUNCI_MODEL = "orcheflow-model";

function pilihanTersimpan() {
  try {
    return localStorage.getItem(KUNCI_MODEL) ?? "";
  } catch {
    return "";
  }
}

function simpanPilihan(nilai) {
  try {
    localStorage.setItem(KUNCI_MODEL, nilai);
  } catch {}
}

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
  if (nilai.startsWith("lokal:")) simpanPilihan(nilai);
  // Belum ada model aktif: tampilkan pilihan terakhir, dimuat saat pesan pertama dikirim.
  const tampil = nilai || pilihanTersimpan();
  pilihan.value = ada(tampil) ? tampil : "";
}

function tutupKonfirmasi() {
  menunggu = null;
  $("konfirmasi-cloud").hidden = true;
  selaraskan();
}

function pakaiCloud(cloud) {
  window.modelCloud = cloud;
  simpanPilihan(`cloud:${cloud.model}`);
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
  nilaiGagal = nilai;
  status(() =>
    berhasil ? t("chat.model_siap") : bahasa === "en" ? "Model failed to load." : "Model gagal dimuat.",
  );
  if (!berhasil) $("status-chat").append(btnDetail);
  selaraskan();
}

// Model cloud butuh API key lagi setelah aplikasi dibuka ulang.
function ingatkanCloud() {
  const nilai = pilihanTersimpan();
  if (!nilai.startsWith("cloud:")) return;
  const model = nilai.slice(6);
  status(() =>
    tulis(
      `Model terakhir: ${model}. Masukkan API key lagi di menu Cloud untuk memakainya.`,
      `Last model: ${model}. Enter your API key again in Cloud to use it.`,
    ),
  );
}

async function mulai() {
  await listen("potongan-chat", ({ payload }) => {
    if (!jawaban) return;
    jawaban.mentah = (jawaban.mentah ?? "") + payload;
    jawaban.teks = tanpaPikiran(jawaban.mentah);
    if (!jawaban.teks) {
      status(() => tulis("Sedang berpikir…", "Thinking…"));
      return;
    }
    ketik(jawaban);
    status(() => t("chat.menjawab"));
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
    if (jawaban) jawaban.berhenti = true; // tampilkan sisa teks seketika
    invoke(window.modelCloud ? "hentikan_jawaban_cloud" : "hentikan_jawaban").catch((e) => status(() => dariRust(e)));
  });

  $("pilih-model").addEventListener("change", (e) => gantiModel(e.target.value));
  window.addEventListener("minta-model", (e) => gantiModel(e.detail));
  window.addEventListener("model-berubah", selaraskan);
  $("btn-setuju-cloud").addEventListener("click", () => menunggu && pakaiCloud(menunggu));
  $("btn-batal-cloud").addEventListener("click", tutupKonfirmasi);
  selaraskan();
  ingatkanCloud();

  labelLampiran();
  $("btn-lampir").hidden = false;
  $("btn-lampir").addEventListener("click", () => bukaMenuLampiran($("menu-lampiran").hidden));
  for (const opsi of $("menu-lampiran").children) {
    opsi.addEventListener("click", () => {
      bukaMenuLampiran(false);
      $("input-lampiran").accept = opsi.dataset.terima;
      $("input-lampiran").click();
    });
  }
  // Tutup menu saat klik di luar atau tekan Escape.
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#btn-lampir, #menu-lampiran")) bukaMenuLampiran(false);
  });
  document.addEventListener("keydown", (e) => e.key === "Escape" && bukaMenuLampiran(false));
  $("btn-hapus-lampiran").addEventListener("click", () => aturLampiran(null));
  $("input-lampiran").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      aturLampiran(await siapkanLampiran(file));
      status(() => "");
    } catch (galat) {
      status(() => galat.message);
    }
  });

  $("btn-baru").addEventListener("click", kosongkan);
  await tampilkanRiwayat();

}

window.addEventListener("bahasa-berubah", () => {
  const tampil = !btnOffline.hidden;
  const adaDetail = btnDetail.isConnected;
  labelLampiran();
  hentikanSuara();
  for (const el of document.querySelectorAll(".pesan-aksi button")) labelAksi(el);
  status(statusKini);
  if (adaDetail) $("status-chat").append(btnDetail);
  if (popup.open) isiPopup();
  btnOffline.textContent = labelOffline();
  btnOffline.hidden = !tampil;
  tampilkanRiwayat().catch(galatRiwayat);
});

mulai().catch((e) => status(() => t("chat.gagal", { e: dariRust(e) })));
