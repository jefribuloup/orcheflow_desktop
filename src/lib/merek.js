// Saran merek model saat pengguna mengetik di kolom pencarian.
//
// Logo TIDAK disertakan karena merek dagang. Jika sudah punya izin atau aturan
// pemiliknya membolehkan, simpan logo resmi (tanpa diubah) sebagai
// src/assets/merek/<id>.png. Selama file tidak ada, yang tampil huruf awal.
(() => {
  // cari = kata untuk Hugging Face (null = hanya tersedia di cloud).
  const MEREK = [
    { id: "qwen", nama: "Qwen", pemilik: "Alibaba", cari: "qwen" },
    { id: "gemma", nama: "Gemma", pemilik: "Google", cari: "gemma" },
    { id: "gemini", nama: "Gemini", pemilik: "Google", cari: null },
    { id: "llama", nama: "Llama", pemilik: "Meta", cari: "llama" },
    { id: "mistral", nama: "Mistral", pemilik: "Mistral AI", cari: "mistral" },
    { id: "deepseek", nama: "DeepSeek", pemilik: "DeepSeek", cari: "deepseek" },
    { id: "nemotron", nama: "Nemotron", pemilik: "NVIDIA", cari: "nemotron" },
    { id: "lfm", nama: "LFM", pemilik: "Liquid AI", cari: "lfm" },
    { id: "phi", nama: "Phi", pemilik: "Microsoft", cari: "phi" },
    { id: "gpt", nama: "GPT", pemilik: "OpenAI", cari: "gpt-oss", cloud: "gpt" },
    { id: "glm", nama: "GLM", pemilik: "Z.ai", cari: "glm" },
    { id: "claude", nama: "Claude", pemilik: "Anthropic", cari: null },
    { id: "kimi", nama: "Kimi", pemilik: "Moonshot AI", cari: "kimi" }
  ];

  const buat = (tag, kelas, teks) => {
    const el = document.createElement(tag);
    el.className = kelas;
    if (teks) el.textContent = teks;
    return el;
  };

  function lencana({ id, nama }) {
    const kotak = buat("span", "saran-logo", nama[0]);
    kotak.setAttribute("aria-hidden", "true");
    const gambar = new Image();
    gambar.alt = "";
    gambar.onload = () => kotak.replaceChildren(gambar);
    gambar.src = `assets/merek/${id}.png`;
    return kotak;
  }

  // Cocok jika awal nama merek atau pemiliknya sama dengan yang diketik.
  const cocok = (m, ketik) =>
    [m.nama, m.pemilik, m.cari ?? ""].some((teks) => teks.toLowerCase().startsWith(ketik));

  function pasang(idKolom, sesudah, offline) {
    const kolom = document.getElementById(idKolom);
    const daftar = buat("ul", "saran");
    daftar.hidden = true;
    document.querySelector(sesudah).after(daftar);
    let memilih = false;

    const perbarui = () => {
      const ketik = kolom.value.trim().toLowerCase();
      const hasil =
        ketik && !memilih ? MEREK.filter((m) => (!offline || m.cari) && cocok(m, ketik)).slice(0, 6) : [];
      daftar.replaceChildren(
        ...hasil.map((m) => {
          const tombol = buat("button", "saran-pilih");
          tombol.type = "button";
          tombol.append(lencana(m), buat("strong", "", m.nama), buat("span", "saran-pemilik", m.pemilik));
          // Jaga fokus tetap di kolom agar daftar tidak tertutup sebelum diklik.
          tombol.addEventListener("mousedown", (e) => e.preventDefault());
          tombol.addEventListener("click", () => {
            memilih = true;
            kolom.value = offline ? m.cari : (m.cloud ?? m.id);
            kolom.dispatchEvent(new Event("input", { bubbles: true }));
            memilih = false;
            if (offline) kolom.form.requestSubmit();
          });
          const li = document.createElement("li");
          li.append(tombol);
          return li;
        }),
      );
      daftar.hidden = !hasil.length;
    };

    kolom.addEventListener("input", perbarui);
    kolom.addEventListener("focus", perbarui);
    kolom.addEventListener("keydown", (e) => {
      if (e.key === "Escape" || e.key === "Enter") daftar.hidden = true;
    });
    const tutup = (e) => {
      if (e.relatedTarget !== kolom && !daftar.contains(e.relatedTarget)) daftar.hidden = true;
    };
    kolom.addEventListener("blur", tutup);
    daftar.addEventListener("focusout", tutup);
  }

  pasang("jelajah-kata", "#form-jelajah", true);
  pasang("cloud-cari", "#cloud-cari", false);
})();
