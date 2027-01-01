// Mencari model GGUF di Hugging Face yang sesuai dengan spesifikasi perangkat.

use std::time::Duration;

use futures_util::future::join_all;
use serde::Serialize;
use serde_json::Value;

use crate::hardware::cek_hardware;

const API: &str = "https://huggingface.co/api/models";
// Hanya penerbit yang dikenal, agar pengguna tidak mengunduh file sembarangan.
pub const PENERBIT: [&str; 6] = ["unsloth", "ggml-org", "Qwen", "google", "LiquidAI", "nvidia"];
const MAKS_PERIKSA: usize = 60;

#[derive(Serialize)]
pub struct ModelOnline {
    repo: String,
    file: String,
    nama: String,
    ukuran_gb: f64,
    ram_min_gb: f64,
    lisensi: String,
    unduhan: u64,
    /// "disarankan", "lambat", atau "tidak_cocok" (hanya saat memakai kata kunci).
    status: &'static str,
    /// Kemampuan asli model: "teks", "gambar", "suara", "video", "kode", "penalaran".
    kemampuan: Vec<&'static str>,
    /// File pendamping untuk membaca gambar/suara/video. Diunduh bersama model.
    mmproj: Option<String>,
}

// File pendamping tidak bisa dipakai mengobrol sendiri.
fn file_pendamping(nama: &str) -> bool {
    let n = nama.to_ascii_lowercase();
    ["mmproj", "dflash", "draft", "eagle3", "mtp-"].iter().any(|k| n.contains(k))
}

// Hanya model yang bisa diajak mengobrol (bukan embedding, pembuat gambar, dll).
fn bisa_obrolan(m: &Value) -> bool {
    matches!(
        m["pipeline_tag"].as_str(),
        None | Some(
            "text-generation"
                | "image-text-to-text"
                | "audio-text-to-text"
                | "video-text-to-text"
                | "any-to-any"
        )
    )
}

// Disimpulkan dari label Hugging Face, jadi sifatnya perkiraan.
fn kemampuan(m: &Value) -> Vec<&'static str> {
    let jenis = m["pipeline_tag"].as_str().unwrap_or("");
    let repo = m["id"].as_str().unwrap_or("").to_ascii_lowercase();
    let label: Vec<String> = m["tags"]
        .as_array()
        .map(|t| t.iter().filter_map(Value::as_str).map(str::to_ascii_lowercase).collect())
        .unwrap_or_default();
    let ada = |cari: &[&str]| label.iter().any(|l| cari.contains(&l.as_str()));
    let semua = jenis == "any-to-any";

    let mut hasil = vec!["teks"];
    if semua || jenis == "image-text-to-text" || ada(&["vision", "image-text-to-text"]) {
        hasil.push("gambar");
    }
    if semua || jenis == "audio-text-to-text" || ada(&["audio", "audio-text-to-text"]) {
        hasil.push("suara");
    }
    if semua || jenis == "video-text-to-text" || ada(&["video", "video-text-to-text"]) {
        hasil.push("video");
    }
    if repo.contains("coder") || repo.contains("code") {
        hasil.push("kode");
    }
    if ada(&["reasoning"]) || repo.contains("reason") || repo.contains("think") {
        hasil.push("penalaran");
    }
    hasil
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
    // Dengan kata kunci, semua hasil ditampilkan. Tanpa kata kunci, hanya yang muat.
    let tampil_semua = !kata.is_empty();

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

    // Tanpa kata kunci, saring lebih awal model yang jelas terlalu besar.
    let mut calon: Vec<Value> = daftar
        .into_iter()
        .filter_map(Result::ok)
        .filter_map(|v| v.as_array().cloned())
        .flatten()
        .filter(|m| {
            let repo = m["id"].as_str().unwrap_or("");
            let terkunci = !matches!(m["gated"], Value::Null | Value::Bool(false));
            !terkunci
                && !file_pendamping(repo)
                && bisa_obrolan(m)
                && (tampil_semua || parameter_miliar(repo).is_some_and(|p| p * 0.6 + 1.5 <= hw.ram_total_gb))
        })
        .collect();
    calon.sort_by_key(|m| std::cmp::Reverse(m["downloads"].as_u64().unwrap_or(0)));
    calon.truncate(MAKS_PERIKSA);

    let hasil = join_all(calon.iter().map(|m| {
        let (klien, hw) = (&klien, &hw);
        async move {
            let repo = m["id"].as_str()?;
            let pohon = ambil(klien, &format!("{API}/{repo}/tree/main"), &[]).await.ok()?;
            // Ambil satu file utuh, utamakan Q4_K_M.
            let file = ["q4_k_m", "q4_0", "q4_k_s", "q5_k_m", "q8_0"].iter().find_map(|jenis| {
                pohon.as_array()?.iter().find(|f| {
                    let p = f["path"].as_str().unwrap_or("").to_ascii_lowercase();
                    p.ends_with(".gguf")
                        && p.contains(*jenis)
                        && !file_pendamping(&p)
                        && !p.contains("-of-")
                        && !p.contains('/')
                })
            })?;
            let nama = file["path"].as_str()?.to_string();
            // Pilih mmproj terkecil di repo yang sama, jika ada.
            let pendamping = pohon.as_array()?.iter()
                .filter(|f| {
                    let p = f["path"].as_str().unwrap_or("").to_ascii_lowercase();
                    p.contains("mmproj") && p.ends_with(".gguf") && !p.contains('/')
                })
                .min_by_key(|f| f["size"].as_u64().unwrap_or(u64::MAX));
            let mmproj = pendamping.and_then(|f| f["path"].as_str()).map(str::to_string);
            let ukuran_mmproj = pendamping.and_then(|f| f["size"].as_u64()).unwrap_or(0);
            // Ukuran total yang diunduh: model ditambah mmproj.
            let ukuran = (file["size"].as_u64()? + ukuran_mmproj) as f64 / 1024f64.powi(3);
            // Tanpa mmproj, model tidak bisa menerima gambar, suara, atau video.
            let mut bisa = kemampuan(m);
            if mmproj.is_none() {
                bisa.retain(|k| !matches!(*k, "gambar" | "suara" | "video"));
            } else if !bisa.iter().any(|k| matches!(*k, "gambar" | "suara" | "video")) {
                bisa.push("gambar");
            }
            let ram_min = ukuran + 1.5;
            let muat = hw.ram_total_gb >= ram_min;
            if !muat && !tampil_semua {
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
                kemampuan: bisa,
                mmproj,
                unduhan: m["downloads"].as_u64().unwrap_or(0),
                status: if !muat {
                    "tidak_cocok"
                } else if hw.ram_kosong_gb < ukuran + 0.5 {
                    "lambat"
                } else {
                    "disarankan"
                },
            })
        }
    }))
    .await;

    let mut hasil: Vec<ModelOnline> = hasil.into_iter().flatten().collect();
    hasil.sort_by_key(|m| {
        let urutan = match m.status {
            "disarankan" => 0,
            "lambat" => 1,
            _ => 2,
        };
        (urutan, std::cmp::Reverse(m.unduhan))
    });
    Ok(hasil)
}
