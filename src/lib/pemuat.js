// Menutup preloader setelah aplikasi selesai memeriksa perangkat.

const pemuat = document.getElementById("pemuat");
const status = document.getElementById("status");
const MINIMAL_MS = 800; // agar animasi tidak sekadar berkedip
const MAKSIMAL_MS = 8000; // pengaman: preloader tidak boleh menahan aplikasi
const mulai = performance.now();
let ditutup = false;

if (document.documentElement.lang === "en") {
  document.getElementById("pemuat-teks").textContent = "Loading Page...";
}

function tutup() {
  if (ditutup) return;
  ditutup = true;
  pengamat.disconnect();
  setTimeout(() => {
    pemuat.classList.add("selesai");
    setTimeout(() => pemuat.remove(), 400);
  }, Math.max(0, MINIMAL_MS - (performance.now() - mulai)));
}

// app.js mengganti teks status begitu siap (atau gagal memuat).
const siap = () => !/^(Memeriksa|Checking)/.test(status.textContent.trim());

const pengamat = new MutationObserver(() => siap() && tutup());
pengamat.observe(status, { childList: true, characterData: true, subtree: true });

if (siap()) tutup();
setTimeout(tutup, MAKSIMAL_MS);
