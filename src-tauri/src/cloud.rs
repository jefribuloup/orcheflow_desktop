// Model cloud siap pakai lewat API yang kompatibel dengan format OpenAI.
// API key milik pengguna hanya diteruskan ke penyedia, tidak disimpan di disk.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use futures_util::StreamExt;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

static BATALKAN: AtomicBool = AtomicBool::new(false);

// Alamat dikunci di sini agar API key tidak bisa dikirim ke server lain.
fn alamat(penyedia: &str) -> Result<&'static str, String> {
    match penyedia {
        "openrouter" => Ok("https://openrouter.ai/api/v1"),
        "gemini" => Ok("https://generativelanguage.googleapis.com/v1beta/openai"),
        // Hanya untuk prototipe, bukan produksi.
        "nvidia" => Ok("https://integrate.api.nvidia.com/v1"),
        _ => Err("Penyedia tidak dikenal".into()),
    }
}

fn pesan_galat(status: reqwest::StatusCode) -> String {
    match status.as_u16() {
        401 | 403 => "API key ditolak. Periksa kembali key Anda.".into(),
        402 => "Saldo di penyedia tidak cukup.".into(),
        404 => "Model tidak tersedia. Pilih model lain.".into(),
        429 => "Batas pemakaian tercapai. Coba lagi nanti.".into(),
        kode => format!("Penyedia menolak permintaan (kode {kode})."),
    }
}

#[tauri::command]
pub async fn daftar_model_cloud(penyedia: String, kunci: String) -> Result<Vec<String>, String> {
    let respons = reqwest::Client::new()
        .get(format!("{}/models", alamat(&penyedia)?))
        .bearer_auth(kunci.trim())
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| format!("Gagal terhubung: {e}"))?;
    if !respons.status().is_success() {
        return Err(pesan_galat(respons.status()));
    }

    let data: Value = respons.json().await.map_err(|e| e.to_string())?;
    let mut hasil: Vec<String> = data["data"]
        .as_array()
        .ok_or("Daftar model tidak terbaca")?
        .iter()
        .filter_map(|m| m["id"].as_str())
        .map(|id| id.trim_start_matches("models/").to_string())
        .collect();
    hasil.sort();
    Ok(hasil)
}

#[tauri::command]
pub async fn kirim_pesan_cloud(
    app: AppHandle,
    penyedia: String,
    kunci: String,
    model: String,
    pesan: Vec<Value>,
) -> Result<(), String> {
    BATALKAN.store(false, Ordering::SeqCst);

    let respons = reqwest::Client::new()
        .post(format!("{}/chat/completions", alamat(&penyedia)?))
        .bearer_auth(kunci.trim())
        .json(&json!({
            "model": model,
            "messages": pesan,
            "stream": true,
            "max_tokens": 1024
        }))
        .send()
        .await
        .map_err(|e| format!("Gagal terhubung: {e}"))?;
    if !respons.status().is_success() {
        return Err(pesan_galat(respons.status()));
    }

    // Dikumpulkan sebagai byte agar karakter UTF-8 tidak terpotong.
    let mut aliran = respons.bytes_stream();
    let mut penampung: Vec<u8> = Vec::new();

    while let Some(potongan) = aliran.next().await {
        if BATALKAN.load(Ordering::SeqCst) {
            break;
        }
        penampung.extend_from_slice(&potongan.map_err(|e| format!("Koneksi terputus: {e}"))?);

        while let Some(akhir) = penampung.iter().position(|&b| b == b'\n') {
            let baris: Vec<u8> = penampung.drain(..=akhir).collect();
            let baris = String::from_utf8_lossy(&baris);
            let Some(data) = baris.trim().strip_prefix("data:") else {
                continue;
            };
            let data = data.trim();
            if data == "[DONE]" {
                return Ok(());
            }
            let Ok(nilai) = serde_json::from_str::<Value>(data) else {
                continue;
            };
            if let Some(teks) = nilai["choices"][0]["delta"]["content"].as_str() {
                app.emit("potongan-chat", teks).map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn hentikan_jawaban_cloud() {
    BATALKAN.store(true, Ordering::SeqCst);
}
