// Mengubah Markdown jawaban model menjadi elemen halaman.
// Semua teks dimasukkan sebagai teks biasa (tanpa innerHTML), jadi aman dari HTML sisipan.

function el(tag, teks = "", kelas = "") {
  const e = document.createElement(tag);
  if (teks) e.textContent = teks;
  if (kelas) e.className = kelas;
  return e;
}

// `kode`, **tebal**, *miring*, dan [teks](alamat).
const SEBARIS = /`([^`\n]+)`|\*\*(.+?)\*\*|\*([^*\s](?:[^*\n]*[^*\s])?)\*|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;

function sebaris(wadah, teks) {
  let akhir = 0;
  for (const m of teks.matchAll(SEBARIS)) {
    wadah.append(teks.slice(akhir, m.index));
    const [, kode, tebal, miring, label, alamat] = m;
    if (kode) wadah.append(el("code", kode));
    else if (tebal) sebaris(wadah.appendChild(el("strong")), tebal);
    else if (miring) sebaris(wadah.appendChild(el("em")), miring);
    // Tautan tidak dibuat bisa diklik, alamatnya ditampilkan agar bisa diperiksa.
    else wadah.append(`${label} (${alamat})`);
    akhir = m.index + m[0].length;
  }
  wadah.append(teks.slice(akhir));
}

function blokKode(bahasaKode, isi) {
  const en = document.documentElement.lang === "en";
  const kotak = el("div", "", "md-kode");
  const kepala = el("div", "", "md-kode-kepala");
  const salin = el("button", en ? "Copy" : "Salin", "md-salin");
  salin.type = "button";
  salin.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(isi);
      salin.textContent = en ? "Copied" : "Tersalin";
    } catch {
      salin.textContent = en ? "Failed" : "Gagal";
    }
    setTimeout(() => (salin.textContent = en ? "Copy" : "Salin"), 1500);
  });
  kepala.append(el("span", bahasaKode || (en ? "code" : "kode")), salin);
  const pre = el("pre");
  pre.append(el("code", isi));
  kotak.append(kepala, pre);
  return kotak;
}

const selTabel = (baris) => baris.trim().replace(/^\||\|$/g, "").split("|").map((s) => s.trim());
const PEMISAH_TABEL = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const GARIS = /^\s*([-*_])(\s*\1){2,}\s*$/;
const DAFTAR = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;

function tabel(judul, isi) {
  const bungkus = el("div", "", "md-tabel");
  const t = el("table");
  const baris = (data, tag) => {
    const tr = el("tr");
    for (const sel of data) sebaris(tr.appendChild(el(tag)), sel);
    return tr;
  };
  t.appendChild(el("thead")).append(baris(judul, "th"));
  t.appendChild(el("tbody")).append(...isi.map((b) => baris(b, "td")));
  bungkus.append(t);
  return bungkus;
}

export function formatTeks(wadah, teks) {
  wadah.replaceChildren();
  wadah.classList.add("md");
  const baris = teks.replace(/\r\n/g, "\n").split("\n");
  let daftar = []; // tumpukan daftar terbuka: { indent, el }
  let paragraf = null;
  let m;

  const tutup = () => {
    daftar = [];
    paragraf = null;
  };

  for (let i = 0; i < baris.length; i++) {
    const b = baris[i];

    if ((m = b.match(/^\s*```\s*([\w+#.-]*)/))) {
      const isi = [];
      // Blok yang belum ditutup (masih dialirkan) tetap ditampilkan.
      while (++i < baris.length && !/^\s*```\s*$/.test(baris[i])) isi.push(baris[i]);
      tutup();
      wadah.append(blokKode(m[1], isi.join("\n")));
    } else if (!b.trim()) {
      paragraf = null;
    } else if (GARIS.test(b)) {
      tutup();
      wadah.append(el("hr"));
    } else if ((m = b.match(/^\s*(#{1,6})\s+(.*)/))) {
      tutup();
      sebaris(wadah.appendChild(el(m[1].length < 3 ? "h3" : "h4")), m[2]);
    } else if (b.includes("|") && PEMISAH_TABEL.test(baris[i + 1] ?? "")) {
      const judul = selTabel(b);
      const isi = [];
      i++;
      while (baris[i + 1]?.includes("|")) isi.push(selTabel(baris[++i]));
      tutup();
      wadah.append(tabel(judul, isi));
    } else if ((m = b.match(/^\s*>\s?(.*)/))) {
      tutup();
      sebaris(wadah.appendChild(el("blockquote")), m[1]);
    } else if ((m = b.match(DAFTAR))) {
      const [, spasi, tanda, isi] = m;
      const indent = spasi.length;
      const jenis = /\d/.test(tanda) ? "ol" : "ul";
      paragraf = null;
      while (daftar.length && daftar.at(-1).indent > indent) daftar.pop();
      let atas = daftar.at(-1);
      // Jenis berbeda di tingkat yang sama: mulai daftar baru.
      if (atas && atas.indent === indent && atas.el.localName !== jenis) {
        daftar.pop();
        atas = daftar.at(-1);
      }
      if (!atas || atas.indent < indent) {
        const baru = el(jenis);
        if (jenis === "ol") baru.start = parseInt(tanda, 10);
        (atas?.el.lastElementChild ?? wadah).append(baru);
        atas = { indent, el: baru };
        daftar.push(atas);
      }
      sebaris(atas.el.appendChild(el("li")), isi);
    } else if (daftar.length && /^\s/.test(b)) {
      // Lanjutan butir daftar.
      const butir = daftar.at(-1).el.lastElementChild;
      butir.append(el("br"));
      sebaris(butir, b.trim());
    } else {
      daftar = [];
      if (paragraf) paragraf.append(el("br"));
      else paragraf = wadah.appendChild(el("p"));
      sebaris(paragraf, b.trim());
    }
  }
}
