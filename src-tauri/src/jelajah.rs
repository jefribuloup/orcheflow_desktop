// Mencari model GGUF di Hugging Face yang sesuai dengan spesifikasi perangkat.

use std::time::Duration;

use futures_util::future::join_all;
use serde::Serialize;
use serde_json::Value;

use crate::hardware::cek_hardware;

const API: &str = "https://huggingface.co/api/models";
// Hanya penerbit yang dikenal, agar pengguna tidak mengunduh file sembarangan.
pub const PENERBIT: [&str; 5] = ["unsloth", "ggml-org", "Qwen", "google", "LiquidAI"];
const MAKS_PERIKSA: usize = 30;

#[derive(Serialize)]
pub struct ModelOnline {
    repo: String,
    file: String,
    nama: String,
    ukuran_gb: f64,
    ram_min_gb: f64,
    lisensi: String,
    unduhan: u64,
    /// "disarankan" atau "lambat". Model yang tidak muat tidak ditampilkan.
    status: &'static str,
}

fn bulat(angka: f64) -> f64 {
    (angka * 10.0).round() / 10.0
}

// Jumlah parameter (miliar) dari nama repo, misalnya "2B", "1.7B", atau "350M".
fn parameter_miliar(repo: &str) -> Option<f64> {
    repo.split(['/', '-', '_']).find_map(|bagian| {
        let b = bagian.to_ascii_uppercase();
        let b = b.trim_start_matches('E');
        if let Some(n) = b.strip_suffix('B') {
            n.parse::<f64>().ok()
        } else {
            b.strip_suffix('M')?.parse::<f64>().ok().map(|n| n / 1000.0)
        }
    })
}

async fn ambil(klien: &reqwest::Client, url: &str, query: &[(&str, &str)]) -> Result<Value, String> {
    klien
        .get(url)
        .query(query)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Gagal menghubungi Hugging Face: {e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cari_model_online(kata: String) -> Result<Vec<ModelOnline>, String> {
    let hw = cek_hardware().await;
    let klien = reqwest::Client::new();
    let kata = kata.trim();

    let daftar = join_all(PENERBIT.iter().map(|penerbit| {
        let klien = &klien;
        async move {
            let query = [
                ("author", *penerbit),
                ("search", kata),
                ("filter", "gguf"),
                ("sort", "downloads"),
                ("limit", "30"),
                ("full", "true"),
            ];
            ambil(klien, API, &query).await
        }
    }))
    .await;

    if let Some(Err(pesan)) = daftar.iter().find(|r| r.is_err()) {
        if daftar.iter().all(|r| r.is_err()) {
            return Err(pesan.clone());
        }
    }

    // Saring lebih awal model yang jelas terlalu besar (sekitar 0,6 GB per miliar parameter).
    let mut calon: Vec<Value> = daftar
        .into_iter()
        .filter_map(Result::ok)
        .filter_map(|v| v.as_array().cloned())
        .flatten()
        .filter(|m| {
            let repo = m["id"].as_str().unwrap_or("");
            let terkunci = !matches!(m["gated"], Value::Null | Value::Bool(false));
            !terkunci && parameter_miliar(repo).is_some_and(|p| p * 0.6 + 1.5 <= hw.ram_total_gb)
        })
        .collect();
    calon.sort_by_key(|m| std::cmp::Reverse(m["downloads"].as_u64().unwrap_or(0)));
    calon.truncate(MAKS_PERIKSA);

    let hasil = join_all(calon.iter().map(|m| {
        let (klien, hw) = (&klien, &hw);
        async move {
            let repo = m["id"].as_str()?;
            let pohon = ambil(klien, &format!("{API}/{repo}/tree/main"), &[]).await.ok()?;
            // Ambil satu file Q4_K_M atau Q4_0 yang utuh.
            let file = pohon.as_array()?.iter().find(|f| {
                let p = f["path"].as_str().unwrap_or("").to_ascii_lowercase();
                p.ends_with(".gguf")
                    && (p.contains("q4_k_m") || p.contains("q4_0"))
                    && !p.contains("mmproj")
                    && !p.contains("-of-")
                    && !p.contains('/')
            })?;
            let nama = file["path"].as_str()?.to_string();
            let ukuran = file["size"].as_u64()? as f64 / 1024f64.powi(3);
            let ram_min = ukuran + 1.5;
            if hw.ram_total_gb < ram_min {
                return None;
            }
            let lisensi = m["tags"]
                .as_array()
                .and_then(|t| t.iter().filter_map(Value::as_str).find_map(|t| t.strip_prefix("license:")))
                .unwrap_or("?")
                .to_string();
            Some(ModelOnline {
                repo: repo.to_string(),
                nama: nama.trim_end_matches(".gguf").to_string(),
                file: nama,
                ukuran_gb: (ukuran * 100.0).round() / 100.0,
                ram_min_gb: bulat(ram_min),
                lisensi,
                unduhan: m["downloads"].as_u64().unwrap_or(0),
                status: if hw.ram_kosong_gb < ukuran + 0.5 { "lambat" } else { "disarankan" },
            })
        }
    }))
    .await;

    let mut hasil: Vec<ModelOnline> = hasil.into_iter().flatten().collect();
    hasil.sort_by_key(|m| (m.status != "disarankan", std::cmp::Reverse(m.unduhan)));
    Ok(hasil)
}
