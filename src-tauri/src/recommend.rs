// Aturan kelas perangkat dan rekomendasi model.
// Daftar model dibaca dari catalog/models.json (ditanam saat kompilasi).

use serde::{Deserialize, Serialize};

use crate::hardware::{cek_hardware, HardwareInfo};

const KATALOG: &str = include_str!("../../catalog/models.json");

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kelas {
    Lite,
    Standar,
    Menengah,
    Pro,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Model {
    pub id: String,
    pub nama: String,
    pub kelas: Vec<Kelas>,
    pub ukuran_gb: f64,
    pub ram_min_gb: f64,
    pub lisensi: String,
    pub url: String,
}

#[derive(Debug, Serialize)]
pub struct ModelRekomendasi {
    #[serde(flatten)]
    pub model: Model,
    pub disk_cukup: bool,
}

#[derive(Debug, Serialize)]
pub struct Rekomendasi {
    pub kelas: Kelas,
    pub fitur: Vec<&'static str>,
    pub model: Vec<ModelRekomendasi>,
    pub hardware: HardwareInfo,
}

// Ambang sedikit di bawah angka nominal karena RAM terbaca lebih kecil.
fn tentukan_kelas(hw: &HardwareInfo) -> Kelas {
    if hw.vram_gb.is_some_and(|v| v >= 23.0) {
        Kelas::Pro
    } else if hw.ram_total_gb >= 15.0 {
        Kelas::Menengah
    } else if hw.ram_total_gb >= 7.5 {
        Kelas::Standar
    } else {
        Kelas::Lite
    }
}

fn fitur_offline(kelas: Kelas) -> Vec<&'static str> {
    match kelas {
        Kelas::Lite => vec!["Kelola berkas", "OCR", "Pencarian kata kunci"],
        Kelas::Standar => vec!["Chat", "Ringkasan dokumen", "Transkripsi"],
        Kelas::Menengah => vec![
            "Chat",
            "Ringkasan dokumen",
            "Transkripsi",
            "Penalaran dan analisis dokumen lanjutan",
        ],
        Kelas::Pro => vec!["Agen penuh", "Analisis gambar"],
    }
}

#[tauri::command]
pub async fn rekomendasi_model() -> Result<Rekomendasi, String> {
    let hardware = cek_hardware().await;
    let kelas = tentukan_kelas(&hardware);

    let katalog: Vec<Model> =
        serde_json::from_str(KATALOG).map_err(|e| format!("Katalog model rusak: {e}"))?;

    let model = katalog
        .into_iter()
        .filter(|m| m.kelas.contains(&kelas) && hardware.ram_total_gb >= m.ram_min_gb)
        .map(|model| {
            // Jika sisa disk tidak terdeteksi, jangan blokir pengguna.
            let disk_cukup = hardware
                .disk_kosong_gb
                .map_or(true, |sisa| sisa >= model.ukuran_gb + 1.0);
            ModelRekomendasi { model, disk_cukup }
        })
        .collect();

    Ok(Rekomendasi {
        kelas,
        fitur: fitur_offline(kelas),
        model,
        hardware,
    })
}
