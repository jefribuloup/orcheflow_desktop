// Menjalankan model lewat llama-server (llama.cpp) di komputer pengguna.
// Binary dan DLL-nya diletakkan di src-tauri/binaries/ dan dibundel sebagai resource.
// Dependensi: reqwest 0.12 (fitur "json"), serde_json, tokio (fitur "time").

use std::net::TcpListener;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};

use crate::models::path_model;

#[derive(Default)]
pub struct Runtime(Mutex<Option<Server>>);

struct Server {
    proses: Child,
    url: String,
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

    fn url(&self) -> Result<String, String> {
        let server = self.0.lock().map_err(|e| e.to_string())?;
        server
            .as_ref()
            .map(|s| s.url.clone())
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

fn port_kosong() -> Result<u16, String> {
    TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn jalankan_model(
    app: AppHandle,
    runtime: State<'_, Runtime>,
    nama_file: String,
) -> Result<String, String> {
    let model = path_model(&app, &nama_file)?;
    if !model.exists() {
        return Err("File model tidak ditemukan".into());
    }

    let program = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("binaries")
        .join(if cfg!(windows) {
            "llama-server.exe"
        } else {
            "llama-server"
        });

    runtime.matikan();

    let port = port_kosong()?;
    let url = format!("http://127.0.0.1:{port}");

    let mut perintah = Command::new(program);
    perintah
        .arg("-m")
        .arg(model)
        .args(["--host", "127.0.0.1", "--port", &port.to_string()])
        .args(["-c", "4096"])
        .stdout(Stdio::null())
        .stderr(Stdio::null());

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
    });

    // Tunggu model selesai dimuat, maksimal 3 menit.
    let klien = reqwest::Client::new();
    for _ in 0..360 {
        runtime.cek_hidup(&url)?;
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

/// Mengembalikan kecepatan dalam token per detik.
#[tauri::command]
pub async fn uji_kecepatan(runtime: State<'_, Runtime>) -> Result<f64, String> {
    let url = runtime.url()?;
    let hasil: Value = reqwest::Client::new()
        .post(format!("{url}/completion"))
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
