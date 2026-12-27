// Obrolan OrcheFlow Desktop. Riwayat hanya disimpan di memori.

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const $ = (id) => document.getElementById(id);

// Konteks model hanya 2048 token, jadi riwayat yang dikirim dibatasi.
const BATAS_HURUF = 3000;
const SISTEM = {
  role: "system",
  content: "Anda asisten OrcheFlow. Jawab dengan singkat dan jelas dalam bahasa pengguna.",
};

let riwayat = [];
let jawaban = null; // { el, teks } selama model menjawab

const status = (teks) => ($("status-chat").textContent = teks);

function tampilkanPesan(peran, teks) {
  const li = document.createElement("li");
  const nama = document.createElement("p");
  const isi = document.createElement("p");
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
function riwayatRingkas() {
  const hasil = [];
  let total = 0;
  for (let i = riwayat.length - 1; i >= 0; i--) {
    total += riwayat[i].content.length;
    if (total > BATAS_HURUF && hasil.length) break;
    hasil.unshift(riwayat[i]);
  }
  // Percakapan yang dikirim harus diawali pesan pengguna.
  while (hasil.length > 1 && hasil[0].role !== "user") hasil.shift();
  return [SISTEM, ...hasil];
}

function setSibuk(sibuk) {
  $("btn-kirim").disabled = sibuk;
  $("btn-baru").disabled = sibuk;
  $("btn-stop").hidden = !sibuk;
}

async function kirim() {
  const teks = $("input-chat").value.trim();
  if (!teks || jawaban) return;
  if (teks.length > BATAS_HURUF) {
    status(`Pesan terlalu panjang. Maksimal ${BATAS_HURUF} huruf.`);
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
    await invoke("kirim_pesan", { pesan: riwayatRingkas() });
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
    jawaban.el.textContent = jawaban.teks;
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
    invoke("hentikan_jawaban").catch((e) => status(String(e)));
  });

  $("btn-baru").addEventListener("click", () => {
    riwayat = [];
    $("daftar-chat").replaceChildren();
    status("");
  });
}

mulai().catch((e) => status(`Obrolan gagal dimuat: ${e}`));
