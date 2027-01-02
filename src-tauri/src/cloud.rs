// Model cloud siap pakai lewat API yang kompatibel dengan format OpenAI.
// API key milik pengguna hanya diteruskan ke penyedia, tidak disimpan di disk.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use futures_util::StreamExt;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

static BATALKAN: AtomicBool = AtomicBool::new(false);

// Berapa kali jawaban yang terpotong disambung otomatis.
const MAKS_SAMBUNG: usize = 3;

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

// Data model apa adanya dari penyedia. Narasinya disusun di antarmuka.
#[derive(Serialize)]
pub struct ModelCloud {
    id: String,
    nama: Option<String>,
    deskripsi: Option<String>,
    konteks: Option<u64>,
    masukan: Vec<String>,
    keluaran: Vec<String>,
    kemampuan: Vec<String>,
}

fn daftar_teks(nilai: &Value) -> Vec<String> {
    nilai
        .as_array()
        .map(|a| a.iter().filter_map(Value::as_str).map(String::from).collect())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn daftar_model_cloud(penyedia: String, kunci: String) -> Result<Vec<ModelCloud>, String> {
    let klien = reqwest::Client::new();
    periksa_kunci(&klien, &penyedia, kunci.trim()).await?;
    // Endpoint asli Gemini memberi deskripsi, endpoint format OpenAI tidak.
    let gemini = penyedia == "gemini";
    let permintaan = if gemini {
        klien
            .get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000")
            .header("x-goog-api-key", kunci.trim())
    } else {
        klien
            .get(format!("{}/models", alamat(&penyedia)?))
            .bearer_auth(kunci.trim())
    };
    let respons = permintaan
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| format!("Gagal terhubung: {e}"))?;
    // Gemini membalas 400 untuk API key yang salah.
    if gemini && respons.status().as_u16() == 400 {
        return Err("API key ditolak. Periksa kembali key Anda.".into());
    }
    if !respons.status().is_success() {
        return Err(pesan_galat(respons.status()));
    }

    let data: Value = respons.json().await.map_err(|e| e.to_string())?;
    let mut hasil: Vec<ModelCloud> = data[if gemini { "models" } else { "data" }]
        .as_array()
        .ok_or("Daftar model tidak terbaca")?
        .iter()
        .filter_map(|m| {
            let id = m[if gemini { "name" } else { "id" }].as_str()?;
            let teks = |kolom: &str| m[kolom].as_str().map(String::from);
            Some(ModelCloud {
                id: id.trim_start_matches("models/").to_string(),
                nama: teks(if gemini { "displayName" } else { "name" }),
                deskripsi: teks("description"),
                konteks: m[if gemini { "inputTokenLimit" } else { "context_length" }].as_u64(),
                masukan: daftar_teks(&m["architecture"]["input_modalities"]),
                keluaran: daftar_teks(&m["architecture"]["output_modalities"]),
                kemampuan: daftar_teks(&m[if gemini {
                    "supportedGenerationMethods"
                } else {
                    "supported_parameters"
                }]),
            })
        })
        .collect();
    hasil.sort_by(|a, b| a.id.cmp(&b.id));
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

    let klien = reqwest::Client::new();
    let url = format!("{}/chat/completions", alamat(&penyedia)?);
    let batas = if penyedia == "nvidia" { 4096 } else { 8192 };
    let mut pesan = pesan;

    for putaran in 0..=MAKS_SAMBUNG {
        let respons = klien
            .post(&url)
            .bearer_auth(kunci.trim())
            .json(&json!({
                "model": model,
                "messages": pesan,
                "stream": true,
                "max_tokens": batas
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
        let mut jawaban = String::new();
        let mut dikirim = 0;
        let mut terpotong = false;

        let mut tuntas = false;

        while let Some(potongan) = aliran.next().await {
            if BATALKAN.load(Ordering::SeqCst) {
                return Ok(());
            }
            penampung.extend_from_slice(&potongan.map_err(|e| format!("Koneksi terputus: {e}"))?);

            while let Some(akhir) = penampung.iter().position(|&b| b == b'\n') {
                let baris: Vec<u8> = penampung.drain(..=akhir).collect();
                let baris = String::from_utf8_lossy(&baris);
                let Some(data) = baris.trim().strip_prefix("data:") else {
                    continue;
                };
                if data.trim() == "[DONE]" {
                    tuntas = true;
                    break;
                }
                let Ok(nilai) = serde_json::from_str::<Value>(data.trim()) else {
                    continue;
                };
                let pilihan = &nilai["choices"][0];
                if pilihan["finish_reason"] == "length" {
                    terpotong = true;
                }
                let Some(teks) = pilihan["delta"]["content"].as_str() else {
                    continue;
                };
                jawaban.push_str(teks);
                // Sambungan: jangan teruskan blok berpikir yang muncul lagi di tengah jawaban.
                let bersih = if putaran == 0 { jawaban.as_str() } else { tanpa_pikiran(&jawaban) };
                if bersih.len() > dikirim {
                    app.emit("potongan-chat", &bersih[dikirim..]).map_err(|e| e.to_string())?;
                    dikirim = bersih.len();
                }
            }
            if tuntas {
                break;
            }
        }

        // Selesai, atau tidak ada kemajuan yang bisa disambung.
        if !terpotong || tanpa_pikiran(&jawaban).is_empty() {
            break;
        }
        pesan.push(json!({ "role": "assistant", "content": tanpa_pikiran(&jawaban) }));
        pesan.push(json!({
            "role": "user",
            "content": "Lanjutkan jawaban tepat dari kata terakhir, tanpa pembuka dan tanpa mengulang."
        }));
    }
    Ok(())
}

// Jawaban tanpa blok berpikir di awal. Kosong selama bloknya belum ditutup.
fn tanpa_pikiran(teks: &str) -> &str {
    let awal = teks.trim_start();
    for (buka, tutup) in [
        ("<thought>", "</thought>"),
        ("<think>", "</think>"),
        ("<thinking>", "</thinking>"),
    ] {
        if awal.starts_with(buka) {
            return awal.find(tutup).map_or("", |i| awal[i + tutup.len()..].trim_start());
        }
        if buka.starts_with(awal) {
            return "";
        }
    }
    teks
}

#[tauri::command]
pub fn hentikan_jawaban_cloud() {
    BATALKAN.store(true, Ordering::SeqCst);
}

/// Buka halaman pembuatan API key di browser bawaan.
/// Hanya alamat di daftar ini yang bisa dibuka.
#[tauri::command]
pub fn buka_halaman_kunci(penyedia: String) -> Result<(), String> {
    let alamat = match penyedia.as_str() {
        "openrouter" => "https://openrouter.ai/keys",
        "gemini" => "https://aistudio.google.com/apikey",
        "nvidia" => "https://build.nvidia.com",
        _ => return Err("Penyedia tidak dikenal".into()),
    };
    std::process::Command::new("explorer")
        .arg(alamat)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Gagal membuka browser: {e}"))
}

// Daftar model OpenRouter dan NVIDIA bisa dibuka tanpa key yang sah,
// jadi key diperiksa dulu. Gemini sudah menolak key salah saat memuat daftar.
async fn periksa_kunci(klien: &reqwest::Client, penyedia: &str, kunci: &str) -> Result<(), String> {
    match penyedia {
        "openrouter" => {
            if !kunci.starts_with("sk-or-") {
                return Err("API key ditolak. Ini bukan key OpenRouter (diawali sk-or-).".into());
            }
            let respons = klien
                .get(format!("{}/key", alamat(penyedia)?))
                .bearer_auth(kunci)
                .timeout(Duration::from_secs(30))
                .send()
                .await
                .map_err(|e| format!("Gagal terhubung: {e}"))?;
            if !respons.status().is_success() {
                return Err(pesan_galat(respons.status()));
            }
        }
        // NVIDIA hanya diperiksa formatnya. Keabsahannya baru diketahui saat obrolan.
        "nvidia" if !kunci.starts_with("nvapi-") => {
            return Err("API key ditolak. Ini bukan key NVIDIA (diawali nvapi-).".into());
        }
        _ => {}
    }
    Ok(())
}
