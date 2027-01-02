// Unduh, impor, daftar, dan hapus model GGUF.
// Dependensi: reqwest 0.12 (fitur "stream"), futures-util 0.3,
// tokio (fitur "fs", "io-util"), sha2 0.10.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use futures_util::StreamExt;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::jelajah::PENERBIT;
use crate::recommend::Model;

const KATALOG: &str = include_str!("../../catalog/models.json");

const MAKS_UNDUHAN: usize = 3;

// Nama file yang sedang diunduh.
static SEDANG_UNDUH: Mutex<Vec<String>> = Mutex::new(Vec::new());
// Permintaan berhenti per nama file: true = batalkan, false = jeda.
static PERMINTAAN: Mutex<Vec<(String, bool)>> = Mutex::new(Vec::new());

// Ambil permintaan untuk file ini, jika ada.
fn permintaan(nama_file: &str) -> Option<bool> {
    let mut daftar = PERMINTAAN.lock().ok()?;
    let i = daftar.iter().position(|(n, _)| n == nama_file)?;
    Some(daftar.remove(i).1)
}

#[derive(Debug, Serialize)]
pub struct ModelTerpasang {
    pub nama_file: String,
    pub ukuran_byte: u64,
}

#[derive(Clone, Serialize)]
struct Progres {
    id: String,
    diterima: u64,
    total: Option<u64>,
}

// Melepas tempat unduhan saat fungsi selesai, termasuk saat gagal.
struct KunciUnduh(String);

impl KunciUnduh {
    fn ambil(nama_file: &str) -> Result<Self, String> {
        let mut daftar = SEDANG_UNDUH.lock().map_err(|e| e.to_string())?;
        if daftar.iter().any(|n| n == nama_file) {
            return Err("Model ini sedang diunduh".into());
        }
        if daftar.len() >= MAKS_UNDUHAN {
            return Err("Maksimal 3 unduhan sekaligus".into());
        }
        daftar.push(nama_file.to_string());
        permintaan(nama_file); // buang sisa permintaan lama
        Ok(Self(nama_file.to_string()))
    }
}

impl Drop for KunciUnduh {
    fn drop(&mut self) {
        if let Ok(mut daftar) = SEDANG_UNDUH.lock() {
            daftar.retain(|n| n != &self.0);
        }
    }
}

// Pilihan folder pengguna disimpan dalam file kecil di folder data aplikasi.
const FILE_LOKASI: &str = "lokasi-model.txt";

fn folder_data(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Ok(folder)
}

fn lokasi_pilihan(app: &AppHandle) -> Option<PathBuf> {
    let isi = std::fs::read_to_string(folder_data(app).ok()?.join(FILE_LOKASI)).ok()?;
    let isi = isi.trim();
    (!isi.is_empty()).then(|| PathBuf::from(isi))
}

pub fn folder_model(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = match lokasi_pilihan(app) {
        Some(folder) => folder,
        None => folder_data(app)?.join("models"),
    };
    std::fs::create_dir_all(&folder)
        .map_err(|_| "Folder model tidak bisa diakses. Periksa lokasinya di Pengaturan.".to_string())?;
    Ok(folder)
}

#[derive(Serialize)]
pub struct Lokasi {
    pub path: String,
    pub bawaan: bool,
}

#[tauri::command]
pub async fn lokasi_model(app: AppHandle) -> Result<Lokasi, String> {
    let pilihan = lokasi_pilihan(&app);
    let bawaan = pilihan.is_none();
    let path = match pilihan {
        Some(p) => p,
        None => folder_data(&app)?.join("models"),
    };
    Ok(Lokasi {
        path: path.to_string_lossy().into_owned(),
        bawaan,
    })
}

// Pindah satu file. Antar-drive tidak bisa rename, jadi disalin lalu dihapus.
async fn pindah_file(asal: &Path, tujuan: &Path) -> Result<(), String> {
    if tokio::fs::rename(asal, tujuan).await.is_ok() {
        return Ok(());
    }
    if let Err(e) = tokio::fs::copy(asal, tujuan).await {
        let _ = tokio::fs::remove_file(tujuan).await;
        return Err(format!("Gagal memindahkan model: {e}"));
    }
    tokio::fs::remove_file(asal).await.map_err(|e| e.to_string())
}

// Daftar file model (termasuk mmproj dan unduhan yang dijeda) relatif terhadap folder.
fn file_model(folder: &Path) -> Vec<PathBuf> {
    ["", "mmproj"]
        .iter()
        .filter_map(|sub| Some((sub, std::fs::read_dir(folder.join(sub)).ok()?)))
        .flat_map(|(sub, isi)| {
            isi.filter_map(Result::ok)
                .filter(|e| e.path().is_file())
                .filter(|e| {
                    let n = e.file_name().to_string_lossy().to_ascii_lowercase();
                    n.ends_with(".gguf") || n.ends_with(".part")
                })
                .map(move |e| Path::new(sub).join(e.file_name()))
        })
        .collect()
}

/// folder = None mengembalikan ke lokasi bawaan. Model yang berjalan harus dihentikan dulu.
#[tauri::command]
pub async fn atur_lokasi_model(
    app: AppHandle,
    folder: Option<String>,
    pindahkan: bool,
) -> Result<(), String> {
    if !SEDANG_UNDUH.lock().map_err(|e| e.to_string())?.is_empty() {
        return Err("Tunggu atau jeda unduhan sebelum mengubah lokasi".into());
    }
    let bawaan = folder_data(&app)?.join("models");
    let baru = folder.map(PathBuf::from).unwrap_or_else(|| bawaan.clone());
    if !baru.is_absolute() {
        return Err("Lokasi folder tidak valid".into());
    }

    // Pastikan folder baru bisa ditulisi.
    let uji = baru.join(".uji-tulis");
    std::fs::create_dir_all(baru.join("mmproj"))
        .and_then(|_| std::fs::write(&uji, b"ok"))
        .map_err(|_| "Folder ini tidak bisa ditulisi. Pilih folder lain.".to_string())?;
    let _ = std::fs::remove_file(uji);

    let lama = lokasi_pilihan(&app).unwrap_or_else(|| bawaan.clone());
    if pindahkan && lama.canonicalize().ok() != baru.canonicalize().ok() {
        let mut selesai: Vec<PathBuf> = Vec::new();
        for relatif in file_model(&lama) {
            let tujuan = baru.join(&relatif);
            if tujuan.exists() {
                continue;
            }
            if let Err(pesan) = pindah_file(&lama.join(&relatif), &tujuan).await {
                // Gagal di tengah jalan: kembalikan yang sudah dipindah.
                for r in selesai {
                    let _ = pindah_file(&baru.join(&r), &lama.join(&r)).await;
                }
                return Err(pesan);
            }
            selesai.push(relatif);
        }
    }

    let catatan = folder_data(&app)?.join(FILE_LOKASI);
    if baru == bawaan {
        let _ = std::fs::remove_file(catatan);
    } else {
        std::fs::write(catatan, baru.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

// Hanya menerima nama file .gguf tanpa path, agar tidak keluar dari folder model.
pub fn path_model(app: &AppHandle, nama_file: &str) -> Result<PathBuf, String> {
    let aman = Path::new(nama_file).file_name().and_then(|n| n.to_str()) == Some(nama_file)
        && nama_file.to_ascii_lowercase().ends_with(".gguf");
    if !aman {
        return Err("Nama file model tidak valid".into());
    }
    Ok(folder_model(app)?.join(nama_file))
}

// File mmproj disimpan di subfolder dengan nama sama seperti modelnya,
// sehingga tidak ikut tampil di daftar model.
pub fn path_mmproj(app: &AppHandle, nama_file: &str) -> Result<PathBuf, String> {
    path_model(app, nama_file)?; // validasi nama
    let folder = folder_model(app)?.join("mmproj");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Ok(folder.join(nama_file))
}

// SHA256 resmi file, diambil dari daftar file repo di Hugging Face.
async fn sha_resmi(url: &str) -> Result<String, String> {
    let gagal = || "Checksum model tidak bisa diambil. Coba lagi.".to_string();
    let (repo, file) = url
        .strip_prefix("https://huggingface.co/")
        .and_then(|sisa| sisa.split_once("/resolve/main/"))
        .ok_or_else(gagal)?;
    let daftar: Value = reqwest::Client::new()
        .get(format!("https://huggingface.co/api/models/{repo}/tree/main"))
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| gagal())?
        .json()
        .await
        .map_err(|_| gagal())?;
    cari_sha(&daftar, file).ok_or_else(gagal)
}

fn cari_sha(daftar: &Value, file: &str) -> Option<String> {
    daftar
        .as_array()?
        .iter()
        .find(|f| f["path"] == file)?["lfs"]["oid"]
        .as_str()
        .map(str::to_ascii_lowercase)
}

// File model besar, jadi dibaca bertahap di thread terpisah.
async fn hitung_sha(path: &Path) -> Result<String, String> {
    let path = path.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        let mut file = std::fs::File::open(path)?;
        let mut sha = Sha256::new();
        std::io::copy(&mut file, &mut sha)?;
        Ok::<_, std::io::Error>(sha.finalize().iter().map(|b| format!("{b:02x}")).collect())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

async fn cek_gguf(path: &Path) -> Result<(), String> {
    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|e| e.to_string())?;
    let mut magic = [0u8; 4];
    file.read_exact(&mut magic)
        .await
        .map_err(|_| "File terlalu kecil".to_string())?;
    if &magic != b"GGUF" {
        return Err("File bukan model GGUF".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn daftar_model(app: AppHandle) -> Result<Vec<ModelTerpasang>, String> {
    let mut hasil = Vec::new();
    for entri in std::fs::read_dir(folder_model(&app)?).map_err(|e| e.to_string())? {
        let entri = entri.map_err(|e| e.to_string())?;
        let nama_file = entri.file_name().to_string_lossy().into_owned();
        if nama_file.to_ascii_lowercase().ends_with(".gguf") {
            let ukuran_byte = entri.metadata().map_err(|e| e.to_string())?.len();
            hasil.push(ModelTerpasang {
                nama_file,
                ukuran_byte,
            });
        }
    }
    Ok(hasil)
}

#[tauri::command]
pub async fn unduh_model(app: AppHandle, id: String) -> Result<String, String> {
    let katalog: Vec<Model> =
        serde_json::from_str(KATALOG).map_err(|e| format!("Katalog model rusak: {e}"))?;
    let model = katalog
        .into_iter()
        .find(|m| m.id == id)
        .ok_or("Model tidak ada di katalog")?;

    simpan_model(app, model, None).await
}

// Unduh hasil pencarian. URL disusun di sini, hanya dari penerbit yang dikenal.
#[tauri::command]
pub async fn unduh_model_online(
    app: AppHandle,
    repo: String,
    file: String,
    mmproj: Option<String>,
) -> Result<String, String> {
    let aman = |s: &str| {
        !s.is_empty()
            && !s.starts_with('.')
            && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    };
    let (penerbit, nama_repo) = repo.split_once('/').ok_or("Repo model tidak valid")?;
    let nama = file.strip_suffix(".gguf").ok_or("Nama file model tidak valid")?;
    if !PENERBIT.contains(&penerbit) || !aman(nama_repo) || !aman(&file) {
        return Err("Sumber model tidak diizinkan".into());
    }
    if let Some(m) = &mmproj {
        if !aman(m) || !m.ends_with(".gguf") {
            return Err("Sumber model tidak diizinkan".into());
        }
    }
    let url_mmproj = mmproj.map(|m| format!("https://huggingface.co/{repo}/resolve/main/{m}"));

    let model = Model {
        id: nama.to_string(),
        nama: nama.to_string(),
        kelas: Vec::new(),
        ukuran_gb: 0.0,
        ram_min_gb: 0.0,
        lisensi: String::new(),
        url: format!("https://huggingface.co/{repo}/resolve/main/{file}"),
    };
    simpan_model(app, model, url_mmproj).await
}

async fn simpan_model(app: AppHandle, model: Model, url_mmproj: Option<String>) -> Result<String, String> {
    if !model.url.starts_with("https://") {
        return Err("URL model harus HTTPS".into());
    }

    let nama_file = format!("{}.gguf", model.id);
    let tujuan = path_model(&app, &nama_file)?;
    // mmproj yang belum ada tetap diunduh, walau modelnya sudah terpasang.
    let pendamping = match url_mmproj {
        Some(url) => Some((url, path_mmproj(&app, &nama_file)?)).filter(|(_, p)| !p.exists()),
        None => None,
    };
    if tujuan.exists() && pendamping.is_none() {
        return Ok(nama_file);
    }

    let _kunci = KunciUnduh::ambil(&nama_file)?;

    // mmproj diunduh lebih dulu, agar model baru muncul setelah semuanya lengkap.
    if let Some((url, akhir)) = pendamping {
        let bagian = akhir.with_extension("part");
        let info = Model {
            id: model.id.clone(),
            nama: model.nama.clone(),
            kelas: Vec::new(),
            ukuran_gb: 0.0,
            ram_min_gb: 0.0,
            lisensi: String::new(),
            url,
        };
        unduh_ke(&app, &info, &nama_file, &bagian).await?;
        tokio::fs::rename(&bagian, &akhir)
            .await
            .map_err(|e| e.to_string())?;
        if tujuan.exists() {
            return Ok(nama_file);
        }
    }

    // File .part dibiarkan saat dijeda atau terputus, agar bisa dilanjutkan.
    let sementara = tujuan.with_extension("part");
    unduh_ke(&app, &model, &nama_file, &sementara).await?;

    tokio::fs::rename(&sementara, &tujuan)
        .await
        .map_err(|e| e.to_string())?;
    Ok(nama_file)
}

/// Jeda (hapus = false) atau batalkan (hapus = true) sebuah unduhan.
#[tauri::command]
pub async fn hentikan_unduhan(app: AppHandle, nama_file: String, hapus: bool) -> Result<(), String> {
    let tujuan = path_model(&app, &nama_file)?;
    let aktif = SEDANG_UNDUH.lock().map_err(|e| e.to_string())?.contains(&nama_file);
    if aktif {
        let mut daftar = PERMINTAAN.lock().map_err(|e| e.to_string())?;
        daftar.retain(|(n, _)| n != &nama_file);
        daftar.push((nama_file, hapus));
    } else if hapus {
        // Unduhan sedang dijeda: cukup buang file sebagiannya.
        let _ = tokio::fs::remove_file(tujuan.with_extension("part")).await;
        let mmproj = path_mmproj(&app, &nama_file)?;
        let _ = tokio::fs::remove_file(mmproj.with_extension("part")).await;
        if !tujuan.exists() {
            let _ = tokio::fs::remove_file(mmproj).await;
        }
    }
    Ok(())
}

async fn unduh_ke(app: &AppHandle, model: &Model, nama_file: &str, tujuan: &Path) -> Result<(), String> {
    // Diambil sebelum mengunduh, agar file .part tetap utuh jika ini gagal.
    let sha = sha_resmi(&model.url).await?;
    let ada = tokio::fs::metadata(tujuan).await.map_or(0, |m| m.len());
    let mut kirim = reqwest::Client::new().get(&model.url);
    if ada > 0 {
        kirim = kirim.header("Range", format!("bytes={ada}-"));
    }
    let respons = kirim.send().await.map_err(|e| format!("Gagal mengunduh: {e}"))?;
    if respons.status().as_u16() == 416 {
        // File sebagian tidak cocok lagi: buang, unduh berikutnya mulai dari awal.
        let _ = tokio::fs::remove_file(tujuan).await;
    }
    let respons = respons.error_for_status().map_err(|e| format!("Gagal mengunduh: {e}"))?;

    // 206 = server melanjutkan dari posisi terakhir. Selain itu mulai dari nol.
    let lanjut = respons.status().as_u16() == 206;
    let mut diterima = if lanjut { ada } else { 0 };
    let total = respons.content_length().map(|sisa| sisa + diterima);

    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(lanjut)
        .truncate(!lanjut)
        .open(tujuan)
        .await
        .map_err(|e| e.to_string())?;
    let mut aliran = respons.bytes_stream();
    let mut dilaporkan = diterima;

    loop {
        if let Some(batal) = permintaan(nama_file) {
            file.flush().await.map_err(|e| e.to_string())?;
            drop(file);
            if batal {
                let _ = tokio::fs::remove_file(tujuan).await;
                return Err("Unduhan dibatalkan".into());
            }
            return Err("Unduhan dijeda".into());
        }

        // Batas 1 detik agar jeda tetap direspons saat koneksi macet.
        let potongan = match tokio::time::timeout(Duration::from_secs(1), aliran.next()).await {
            Err(_) => continue,
            Ok(None) => break,
            Ok(Some(p)) => p.map_err(|e| format!("Unduhan terputus: {e}"))?,
        };
        file.write_all(&potongan).await.map_err(|e| e.to_string())?;
        diterima += potongan.len() as u64;

        // Lapor tiap 1 MB agar antarmuka tidak kebanjiran event.
        if diterima - dilaporkan >= 1_048_576 || Some(diterima) == total {
            dilaporkan = diterima;
            let _ = app.emit(
                "progres-unduh",
                Progres {
                    id: model.id.clone(),
                    diterima,
                    total,
                },
            );
        }
    }

    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);
    if let Err(pesan) = cek_gguf(tujuan).await {
        let _ = tokio::fs::remove_file(tujuan).await;
        return Err(pesan);
    }
    if hitung_sha(tujuan).await? != sha {
        let _ = tokio::fs::remove_file(tujuan).await;
        return Err("File unduhan rusak (checksum tidak cocok). Unduh ulang.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn impor_model(app: AppHandle, sumber: String) -> Result<String, String> {
    let sumber = PathBuf::from(sumber);
    let nama_file = sumber
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Path file tidak valid")?
        .to_string();
    let tujuan = path_model(&app, &nama_file)?;
    if tujuan.exists() {
        return Err("Model dengan nama ini sudah ada".into());
    }

    cek_gguf(&sumber).await?;

    let sementara = tujuan.with_extension("part");
    if let Err(e) = tokio::fs::copy(&sumber, &sementara).await {
        let _ = tokio::fs::remove_file(&sementara).await;
        return Err(format!("Gagal menyalin: {e}"));
    }
    tokio::fs::rename(&sementara, &tujuan)
        .await
        .map_err(|e| e.to_string())?;
    Ok(nama_file)
}

#[tauri::command]
pub async fn hapus_model(app: AppHandle, nama_file: String) -> Result<(), String> {
    let path = path_model(&app, &nama_file)?;
    let _ = tokio::fs::remove_file(path_mmproj(&app, &nama_file)?).await;
    tokio::fs::remove_file(path)
        .await
        .map_err(|e| e.to_string())
}
