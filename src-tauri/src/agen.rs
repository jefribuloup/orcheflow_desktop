// Menjalankan agent coding (OpenCode) dengan model lokal yang sedang aktif.
// Pengaturan dikirim lewat environment, jadi file milik pengguna tidak diubah
// dan API key tidak ditulis ke disk. OpenCode dipasang sendiri oleh pengguna.

use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::State;

use crate::runtime::{info_sambungan, Runtime};

const KONTEKS_MIN_AGEN: u64 = 32_768;
const KELUARAN_MAKS: u64 = 8192;

// `cmd` dipakai karena OpenCode dari npm berbentuk opencode.cmd.
fn cmd() -> Command {
    let mut perintah = Command::new("cmd");
    // Jangan jalankan "opencode" palsu yang ada di dalam folder proyek.
    perintah.env("NoDefaultCurrentDirectoryInExePath", "1");
    perintah
}

/// Versi OpenCode yang terpasang. None jika belum ada.
#[tauri::command]
pub async fn cek_agen() -> Result<Option<String>, String> {
    let tugas = tauri::async_runtime::spawn_blocking(|| {
        let mut perintah = cmd();
        perintah.args(["/C", "opencode", "--version"]).stdin(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            perintah.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        perintah.output()
    });
    let keluaran = tokio::time::timeout(Duration::from_secs(20), tugas)
        .await
        .map_err(|_| "Pemeriksaan OpenCode terlalu lama")?
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    Ok(keluaran
        .status
        .success()
        .then(|| String::from_utf8_lossy(&keluaran.stdout).trim().to_string()))
}

// Hanya penyedia lokal yang diaktifkan; tindakan berisiko harus disetujui pengguna.
fn pengaturan(info: &Value) -> Value {
    let konteks = info["konteks"].as_u64().unwrap_or(KONTEKS_MIN_AGEN);
    json!({
        "$schema": "https://opencode.ai/config.json",
        "enabled_providers": ["orcheflow"],
        "provider": {
            "orcheflow": {
                "npm": "@ai-sdk/openai-compatible",
                "name": "OrcheFlow",
                "options": {
                    "baseURL": format!("{}/v1", info["url"].as_str().unwrap_or("")),
                    "apiKey": info["kunci"]
                },
                "models": {
                    "orcheflow": {
                        "name": info["model"],
                        "tool_call": true,
                        "limit": { "context": konteks, "output": (konteks / 4).min(KELUARAN_MAKS) }
                    }
                }
            }
        },
        "model": "orcheflow/orcheflow",
        "small_model": "orcheflow/orcheflow",
        "share": "disabled",
        "permission": { "edit": "ask", "bash": "ask", "webfetch": "ask" }
    })
}

/// Buka OpenCode di jendela terminal baru pada folder proyek pilihan pengguna.
#[tauri::command]
pub async fn jalankan_agen(runtime: State<'_, Runtime>, folder: String) -> Result<(), String> {
    if !cfg!(windows) {
        return Err("Menjalankan agent baru didukung di Windows".into());
    }
    if !Path::new(&folder).is_dir() {
        return Err("Folder proyek tidak ditemukan".into());
    }
    let info = info_sambungan(runtime).await?.ok_or("Belum ada model yang berjalan")?;
    let info = serde_json::to_value(info).map_err(|e| e.to_string())?;
    if info["alat"] == false {
        return Err("Model ini tidak mendukung pemanggilan alat".into());
    }
    if info["konteks"].as_u64().unwrap_or(0) < KONTEKS_MIN_AGEN {
        return Err("Konteks minimal 32.768. Naikkan di Pengaturan lalu jalankan ulang model.".into());
    }

    let mut perintah = cmd();
    perintah
        .args(["/K", "opencode"])
        .current_dir(&folder)
        .env("OPENCODE_CONFIG_CONTENT", pengaturan(&info).to_string());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        perintah.creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE
    }
    perintah
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("OpenCode tidak bisa dijalankan: {e}"))
}
