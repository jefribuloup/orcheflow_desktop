// Menjalankan agent di terminal dengan model lokal (offline) atau cloud milik pengguna (online).
// Semua pengaturan dikirim lewat environment: file pengguna tidak diubah dan
// API key tidak ditulis ke disk. Tiap agent dipasang sendiri oleh pengguna.

use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::State;

use crate::runtime::{info_sambungan, Runtime};

const KONTEKS_MIN_AGEN: u64 = 32_768;
const KELUARAN_MAKS: u64 = 8192;

#[derive(Deserialize)]
pub struct Cloud {
    penyedia: String,
    model: String,
    kunci: String,
}

// Sambungan model yang dipakai agent.
struct Sumber {
    url: String, // berakhiran /v1 atau sejenisnya
    kunci: String,
    model: String,
    konteks: Option<u64>, // hanya diketahui untuk model lokal
}

// Nama perintah di terminal. Hanya daftar ini yang boleh dijalankan.
fn perintah_agen(aplikasi: &str) -> Result<&'static str, String> {
    match aplikasi {
        "opencode" => Ok("opencode"),
        "aider" => Ok("aider"),
        "goose" => Ok("goose"),
        "qwen" => Ok("qwen"),
        _ => Err("Aplikasi tidak dikenal".into()),
    }
}

// `cmd` dipakai karena paket npm berbentuk file .cmd.
fn cmd() -> Command {
    let mut perintah = Command::new("cmd");
    // Jangan jalankan program palsu bernama sama yang ada di folder proyek.
    perintah.env("NoDefaultCurrentDirectoryInExePath", "1");
    perintah
}

/// Versi aplikasi yang terpasang. None jika belum ada.
#[tauri::command]
pub async fn cek_agen(aplikasi: String) -> Result<Option<String>, String> {
    let nama = perintah_agen(&aplikasi)?;
    let tugas = tauri::async_runtime::spawn_blocking(move || {
        let mut perintah = cmd();
        perintah.args(["/C", nama, "--version"]).stdin(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            perintah.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        perintah.output()
    });
    let keluaran = tokio::time::timeout(Duration::from_secs(20), tugas)
        .await
        .map_err(|_| "Pemeriksaan aplikasi terlalu lama")?
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    Ok(keluaran
        .status
        .success()
        .then(|| String::from_utf8_lossy(&keluaran.stdout).trim().to_string()))
}

async fn sumber_lokal(runtime: State<'_, Runtime>) -> Result<Sumber, String> {
    let info = info_sambungan(runtime).await?.ok_or("Belum ada model yang berjalan")?;
    let info = serde_json::to_value(info).map_err(|e| e.to_string())?;
    if info["alat"] == false {
        return Err("Model ini tidak mendukung pemanggilan alat".into());
    }
    let konteks = info["konteks"].as_u64().unwrap_or(0);
    if konteks < KONTEKS_MIN_AGEN {
        return Err("Konteks minimal 32.768. Naikkan di Pengaturan lalu jalankan ulang model.".into());
    }
    let teks = |v: &Value| v.as_str().unwrap_or_default().to_string();
    Ok(Sumber {
        url: format!("{}/v1", teks(&info["url"])),
        kunci: teks(&info["kunci"]),
        model: teks(&info["model"]),
        konteks: Some(konteks),
    })
}

// Alamat dikunci di sini agar API key tidak bisa dikirim ke server lain.
fn sumber_cloud(cloud: Cloud) -> Result<Sumber, String> {
    let url = match cloud.penyedia.as_str() {
        "openrouter" => "https://openrouter.ai/api/v1",
        "gemini" => "https://generativelanguage.googleapis.com/v1beta/openai",
        "nvidia" => "https://integrate.api.nvidia.com/v1",
        _ => return Err("Penyedia tidak dikenal".into()),
    };
    let kunci = cloud.kunci.trim().to_string();
    if kunci.is_empty() || cloud.model.is_empty() {
        return Err("Isi API key dan pilih model di menu Cloud dulu".into());
    }
    Ok(Sumber {
        url: url.into(),
        kunci,
        model: cloud.model,
        konteks: None,
    })
}

// OpenCode: hanya penyedia ini yang aktif, tindakan berisiko harus disetujui.
fn pengaturan_opencode(s: &Sumber) -> Value {
    let mut model = json!({ "name": s.model, "tool_call": true });
    if let Some(konteks) = s.konteks {
        model["limit"] = json!({ "context": konteks, "output": (konteks / 4).min(KELUARAN_MAKS) });
    }
    // Model lokal memakai nama tetap, model cloud memakai id aslinya.
    let id = if s.konteks.is_some() { "orcheflow" } else { s.model.as_str() };
    let mut models = serde_json::Map::new();
    models.insert(id.to_string(), model);
    json!({
        "$schema": "https://opencode.ai/config.json",
        "enabled_providers": ["orcheflow"],
        "provider": {
            "orcheflow": {
                "npm": "@ai-sdk/openai-compatible",
                "name": "OrcheFlow",
                "options": { "baseURL": s.url, "apiKey": s.kunci },
                "models": models
            }
        },
        "model": format!("orcheflow/{id}"),
        "small_model": format!("orcheflow/{id}"),
        "share": "disabled",
        "permission": { "edit": "ask", "bash": "ask", "webfetch": "ask" }
    })
}

// Nama model dikirim lewat environment, tidak lewat baris perintah.
fn atur_environment(perintah: &mut Command, aplikasi: &str, s: &Sumber) {
    match aplikasi {
        "opencode" => {
            perintah.env("OPENCODE_CONFIG_CONTENT", pengaturan_opencode(s).to_string());
        }
        "aider" => {
            perintah
                .env("OPENAI_API_BASE", &s.url)
                .env("OPENAI_API_KEY", &s.kunci)
                .env("AIDER_MODEL", format!("openai/{}", s.model));
        }
        "goose" => {
            // Goose meminta host dan path terpisah.
            let mulai = s.url.find("://").map_or(0, |i| i + 3);
            let batas = s.url[mulai..].find('/').map_or(s.url.len(), |i| mulai + i);
            let path = s.url[batas..].trim_start_matches('/');
            perintah
                .env("GOOSE_PROVIDER", "openai")
                .env("GOOSE_MODEL", &s.model)
                .env("GOOSE_MODE", "approve") // minta izin sebelum bertindak
                .env("OPENAI_HOST", &s.url[..batas])
                .env("OPENAI_BASE_PATH", format!("{path}/chat/completions"))
                .env("OPENAI_API_KEY", &s.kunci);
        }
        _ => {
            perintah
                .env("OPENAI_BASE_URL", &s.url)
                .env("OPENAI_API_KEY", &s.kunci)
                .env("OPENAI_MODEL", &s.model);
        }
    }
}

/// Buka agent di jendela terminal baru pada folder proyek pilihan pengguna.
/// cloud kosong = pakai model lokal yang sedang berjalan.
#[tauri::command]
pub async fn jalankan_agen(
    runtime: State<'_, Runtime>,
    aplikasi: String,
    folder: String,
    cloud: Option<Cloud>,
) -> Result<(), String> {
    if !cfg!(windows) {
        return Err("Menjalankan agent baru didukung di Windows".into());
    }
    let nama = perintah_agen(&aplikasi)?;
    if !Path::new(&folder).is_dir() {
        return Err("Folder proyek tidak ditemukan".into());
    }
    let sumber = match cloud {
        Some(cloud) => sumber_cloud(cloud)?,
        None => sumber_lokal(runtime).await?,
    };

    let mut perintah = cmd();
    perintah.args(["/K", nama]).current_dir(&folder);
    atur_environment(&mut perintah, nama, &sumber);
    // Goose perlu subperintah "session".
    if nama == "goose" {
        perintah.arg("session");
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        perintah.creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE
    }
    perintah
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("{nama} tidak bisa dijalankan: {e}"))
}
