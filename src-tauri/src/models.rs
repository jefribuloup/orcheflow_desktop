// Unduh, impor, daftar, dan hapus model GGUF.
// Dependensi: reqwest 0.12 (fitur "stream"), futures-util 0.3,
// tokio (fitur "fs", "io-util").

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use futures_util::StreamExt;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::jelajah::PENERBIT;
use crate::recommend::Model;

const KATALOG: &str = include_str!("../../catalog/models.json");

const MAKS_UNDUHAN: usize = 3;

// Nama file yang sedang diunduh.
static SEDANG_UNDUH: Mutex<Vec<String>> = Mutex::new(Vec::new());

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

pub fn folder_model(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("models");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Ok(folder)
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

    simpan_model(app, model).await
}

// Unduh hasil pencarian. URL disusun di sini, hanya dari penerbit yang dikenal.
#[tauri::command]
pub async fn unduh_model_online(app: AppHandle, repo: String, file: String) -> Result<String, String> {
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

    let model = Model {
        id: nama.to_string(),
        nama: nama.to_string(),
        kelas: Vec::new(),
        ukuran_gb: 0.0,
        ram_min_gb: 0.0,
        lisensi: String::new(),
        url: format!("https://huggingface.co/{repo}/resolve/main/{file}"),
    };
    simpan_model(app, model).await
}

async fn simpan_model(app: AppHandle, model: Model) -> Result<String, String> {
    if !model.url.starts_with("https://") {
        return Err("URL model harus HTTPS".into());
    }

    let nama_file = format!("{}.gguf", model.id);
    let tujuan = path_model(&app, &nama_file)?;
    if tujuan.exists() {
        return Ok(nama_file);
    }

    let _kunci = KunciUnduh::ambil(&nama_file)?;

    let sementara = tujuan.with_extension("part");
    let hasil = unduh_ke(&app, &model, &sementara).await;
    if let Err(pesan) = hasil {
        let _ = tokio::fs::remove_file(&sementara).await;
        return Err(pesan);
    }

    tokio::fs::rename(&sementara, &tujuan)
        .await
        .map_err(|e| e.to_string())?;
    Ok(nama_file)
}

async fn unduh_ke(app: &AppHandle, model: &Model, tujuan: &Path) -> Result<(), String> {
    let respons = reqwest::get(&model.url)
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Gagal mengunduh: {e}"))?;
    let total = respons.content_length();

    let mut file = tokio::fs::File::create(tujuan)
        .await
        .map_err(|e| e.to_string())?;
    let mut aliran = respons.bytes_stream();
    let mut diterima = 0u64;
    let mut dilaporkan = 0u64;

    while let Some(potongan) = aliran.next().await {
        let potongan = potongan.map_err(|e| format!("Unduhan terputus: {e}"))?;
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
    cek_gguf(tujuan).await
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
    tokio::fs::remove_file(path)
        .await
        .map_err(|e| e.to_string())
}
