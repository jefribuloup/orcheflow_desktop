// Menjalankan model lewat llama-server (llama.cpp) di komputer pengguna.
// Binary dan DLL-nya diletakkan di src-tauri/binaries/ dan dibundel sebagai resource.
// Dependensi: reqwest 0.12 (fitur "json"), serde_json, tokio (fitur "time").

use std::fs;
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use futures_util::StreamExt;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::models::{path_model, path_mmproj};

// Penanda saat pengguna menekan tombol berhenti.
static BATALKAN: AtomicBool = AtomicBool::new(false);

// Panjang konteks (token): bawaan dan batas yang diterima.
const KONTEKS_BAWAAN: u32 = 4096;
const KONTEKS_MIN: u32 = 1024;
const KONTEKS_MAKS: u32 = 131_072;

// Port tetap agar pengaturan di aplikasi lain tidak perlu diubah-ubah.
const PORT: u16 = 11535;
// Nama model yang dipakai aplikasi lain saat menyambung.
const ALIAS: &str = "orcheflow";

#[derive(Default)]
pub struct Runtime(Mutex<Option<Server>>);

struct Server {
    proses: Child,
    url: String,
    kunci: String,
    model: String,
    konteks: u32,
}

// Proses server ikut dimatikan saat datanya dibuang.
impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.proses.kill();
        let _ = self.proses.wait();
    }
}

impl Runtime {
    pub fn matikan(&self) {
        if let Ok(mut server) = self.0.lock() {
            *server = None;
        }
    }

    // Alamat dan API key server yang sedang berjalan.
    fn akses(&self) -> Result<(String, String), String> {
        let server = self.0.lock().map_err(|e| e.to_string())?;
        server
            .as_ref()
            .map(|s| (s.url.clone(), s.kunci.clone()))
            .ok_or_else(|| "Belum ada model yang berjalan".into())
    }

    // Err jika server sudah dihentikan atau prosesnya mati.
    fn cek_hidup(&self, url: &str) -> Result<(), String> {
        let mut server = self.0.lock().map_err(|e| e.to_string())?;
        match server.as_mut() {
            Some(s) if s.url == url => match s.proses.try_wait() {
                Ok(None) => Ok(()),
                _ => {
                    *server = None;
                    Err("Model gagal dimuat. RAM mungkin tidak cukup.".into())
                }
            },
            _ => Err("Pemuatan model dibatalkan".into()),
        }
    }
}

// API key dibuat sekali, lalu dipakai terus.
fn kunci_api(app: &AppHandle) -> Result<String, String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let jalur = folder.join("kunci-api.txt");
    if let Ok(isi) = fs::read_to_string(&jalur) {
        if !isi.trim().is_empty() {
            return Ok(isi.trim().to_string());
        }
    }
    let mut acak = [0u8; 24];
    getrandom::getrandom(&mut acak).map_err(|e| e.to_string())?;
    let kunci: String = acak.iter().map(|b| format!("{b:02x}")).collect();
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    fs::write(&jalur, &kunci).map_err(|e| e.to_string())?;
    Ok(kunci)
}

fn program_llama(app: &AppHandle) -> Result<PathBuf, String> {
    let nama = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };
    let folder = app.path().resource_dir().map_err(|e| e.to_string())?;
    Ok(folder.join("binaries").join(nama))
}

#[tauri::command]
pub async fn jalankan_model(
    app: AppHandle,
    runtime: State<'_, Runtime>,
    nama_file: String,
    gpu: Option<bool>,
    konteks: Option<u32>,
) -> Result<String, String> {
    let model = path_model(&app, &nama_file)?;
    if !model.exists() {
        return Err("File model tidak ditemukan".into());
    }

    let program = program_llama(&app)?;

    // mmproj (jika ada) membuat model bisa menerima gambar atau suara.
    let mmproj = path_mmproj(&app, &nama_file)?;

    runtime.matikan();

    // Pastikan port tidak sedang dipakai program lain.
    TcpListener::bind(("127.0.0.1", PORT))
        .map_err(|_| format!("Port {PORT} sedang dipakai program lain. Tutup program itu lalu coba lagi."))?;
    let url = format!("http://127.0.0.1:{PORT}");
    let kunci = kunci_api(&app)?;
    let konteks = konteks.unwrap_or(KONTEKS_BAWAAN).clamp(KONTEKS_MIN, KONTEKS_MAKS);

    let mut perintah = Command::new(program);
    perintah
        .arg("-m")
        .arg(model)
        .args(["--host", "127.0.0.1", "--port", &PORT.to_string()])
        // -np 1: seluruh konteks dipakai satu percakapan.
        .args(["-c", &konteks.to_string()])
        .args(["-np", "1"])
        // --jinja diperlukan untuk tool calling.
        .args(["--jinja", "--alias", ALIAS])
        // Lewat environment agar key tidak terlihat di daftar proses.
        .env("LLAMA_API_KEY", &kunci)
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    let pakai_mmproj = mmproj.exists();
    if pakai_mmproj {
        perintah.arg("--mmproj").arg(&mmproj);
    }

    // GPU: pindahkan semua lapisan ke GPU. CPU: jangan sentuh GPU sama sekali.
    let pakai_gpu = gpu.unwrap_or(false);
    if pakai_gpu {
        perintah.args(["-ngl", "99"]);
    } else {
        perintah.args(["--device", "none", "-ngl", "0"]);
        if pakai_mmproj {
            perintah.arg("--no-mmproj-offload");
        }
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        perintah.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }

    let proses = perintah
        .spawn()
        .map_err(|e| format!("llama-server tidak bisa dijalankan: {e}"))?;

    *runtime.0.lock().map_err(|e| e.to_string())? = Some(Server {
        proses,
        url: url.clone(),
        kunci,
        model: nama_file,
        konteks,
    });

    // Tunggu model selesai dimuat, maksimal 3 menit.
    let klien = reqwest::Client::new();
    for _ in 0..360 {
        if let Err(pesan) = runtime.cek_hidup(&url) {
            return Err(if pakai_gpu {
                format!("{pesan} Coba matikan pilihan GPU.")
            } else {
                pesan
            });
        }
        let siap = klien
            .get(format!("{url}/health"))
            .timeout(Duration::from_secs(2))
            .send()
            .await
            .is_ok_and(|r| r.status().is_success());
        if siap {
            return Ok(url);
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }

    runtime.matikan();
    Err("Waktu memuat model habis. Coba model yang lebih kecil.".into())
}

#[tauri::command]
pub async fn hentikan_model(runtime: State<'_, Runtime>) -> Result<(), String> {
    runtime.matikan();
    Ok(())
}

/// GPU yang benar-benar bisa dipakai llama-server. Kosong = hanya CPU.
#[tauri::command]
pub async fn daftar_gpu_llama(app: AppHandle) -> Result<Vec<String>, String> {
    let program = program_llama(&app)?;
    let tugas = tauri::async_runtime::spawn_blocking(move || {
        let mut perintah = Command::new(program);
        perintah.arg("--list-devices").stdin(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            perintah.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        perintah.output()
    });
    let keluaran = tokio::time::timeout(Duration::from_secs(20), tugas)
        .await
        .map_err(|_| "Deteksi GPU terlalu lama")?
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    if !keluaran.status.success() {
        return Err("Deteksi GPU gagal".into());
    }

    // Baris perangkat ada di bawah "Available devices:".
    let teks = String::from_utf8_lossy(&keluaran.stdout);
    Ok(teks
        .lines()
        .skip_while(|b| !b.starts_with("Available devices"))
        .skip(1)
        .filter_map(|b| b.trim().split_once(": ").map(|(_, nama)| nama.to_string()))
        .collect())
}

#[derive(Serialize)]
pub struct Sambungan {
    url: String,
    kunci: String,
    alias: &'static str,
    model: String,
    konteks: u32,
    /// None = server tidak memberi tahu apakah model mendukung tool calling.
    alat: Option<bool>,
}

/// Data untuk menyambungkan aplikasi lain. None jika belum ada model berjalan.
#[tauri::command]
pub async fn info_sambungan(runtime: State<'_, Runtime>) -> Result<Option<Sambungan>, String> {
    let info = {
        let mut server = runtime.0.lock().map_err(|e| e.to_string())?;
        let Some(s) = server.as_mut() else {
            return Ok(None);
        };
        if !matches!(s.proses.try_wait(), Ok(None)) {
            return Ok(None);
        }
        (s.url.clone(), s.kunci.clone(), s.model.clone(), s.konteks)
    };
    let (url, kunci, model, konteks) = info;

    let props: Option<Value> = match reqwest::Client::new()
        .get(format!("{url}/props"))
        .bearer_auth(&kunci)
        .timeout(Duration::from_secs(5))
        .send()
        .await
    {
        Ok(r) => r.json().await.ok(),
        Err(_) => None,
    };
    let alat = props.and_then(|p| p["chat_template_caps"]["supports_tool_calls"].as_bool());

    Ok(Some(Sambungan { url, kunci, alias: ALIAS, model, konteks, alat }))
}

/// Mengembalikan kecepatan dalam token per detik.
#[tauri::command]
pub async fn uji_kecepatan(runtime: State<'_, Runtime>) -> Result<f64, String> {
    let (url, kunci) = runtime.akses()?;
    let hasil: Value = reqwest::Client::new()
        .post(format!("{url}/completion"))
        .bearer_auth(&kunci)
        .timeout(Duration::from_secs(120))
        .json(&json!({ "prompt": "Jelaskan apa itu komputer.", "n_predict": 48 }))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Uji kecepatan gagal: {e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    hasil["timings"]["predicted_per_second"]
        .as_f64()
        .ok_or_else(|| "Data kecepatan tidak tersedia".into())
}

/// Kirim riwayat percakapan ke model. Jawaban dikirim bertahap
/// ke antarmuka lewat event "potongan-chat".
#[tauri::command]
pub async fn kirim_pesan(
    app: AppHandle,
    runtime: State<'_, Runtime>,
    pesan: Vec<Value>,
) -> Result<(), String> {
    let (url, kunci) = runtime.akses()?;
    BATALKAN.store(false, Ordering::SeqCst);

    let respons = reqwest::Client::new()
        .post(format!("{url}/v1/chat/completions"))
        .bearer_auth(&kunci)
        .json(&json!({
            "messages": pesan,
            "stream": true,
            // -1 = tanpa batas; jawaban berhenti saat selesai atau konteks penuh.
            "max_tokens": -1,
            "temperature": 0.7,
            "chat_template_kwargs": { "enable_thinking": false }
        }))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Pesan gagal dikirim: {e}"))?;

    // Data dikumpulkan sebagai byte agar karakter UTF-8 tidak terpotong.
    let mut aliran = respons.bytes_stream();
    let mut penampung: Vec<u8> = Vec::new();

    while let Some(potongan) = aliran.next().await {
        if BATALKAN.load(Ordering::SeqCst) {
            break;
        }
        penampung.extend_from_slice(&potongan.map_err(|e| e.to_string())?);

        while let Some(akhir) = penampung.iter().position(|&b| b == b'\n') {
            let baris: Vec<u8> = penampung.drain(..=akhir).collect();
            let baris = String::from_utf8_lossy(&baris);
            let Some(data) = baris.trim().strip_prefix("data: ") else {
                continue;
            };
            if data == "[DONE]" {
                return Ok(());
            }
            let Ok(nilai) = serde_json::from_str::<Value>(data) else {
                continue;
            };
            if let Some(teks) = nilai["choices"][0]["delta"]["content"].as_str() {
                app.emit("potongan-chat", teks).map_err(|e| e.to_string())?;
            }
            // "length" berarti konteks model penuh sebelum jawaban selesai.
            if nilai["choices"][0]["finish_reason"] == "length" {
                return Err("Memori model penuh. Ketik \"lanjutkan\" untuk meneruskan.".into());
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn hentikan_jawaban() {
    BATALKAN.store(true, Ordering::SeqCst);
}
