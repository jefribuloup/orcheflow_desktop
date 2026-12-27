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

// Urutan varian menentukan urutan tampil.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Disarankan,
    Lambat,
    TidakCocok,
}

#[derive(Debug, Serialize)]
pub struct ModelRekomendasi {
    #[serde(flatten)]
    pub model: Model,
    pub disk_cukup: bool,
    pub status: Status,
    pub alasan: String,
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

// Cocokkan satu model dengan spesifikasi perangkat.
fn nilai_model(model: &Model, hw: &HardwareInfo, disk_cukup: bool) -> (Status, String) {
    if hw.ram_total_gb < model.ram_min_gb {
        return (
            Status::TidakCocok,
            format!(
                "Butuh RAM {} GB, perangkat ini {} GB.",
                model.ram_min_gb, hw.ram_total_gb
            ),
        );
    }
    if !disk_cukup {
        return (
            Status::TidakCocok,
            format!("Butuh ruang disk sekitar {:.1} GB.", model.ukuran_gb + 1.0),
        );
    }

    // Perkiraan: ukuran model ditambah 0,5 GB untuk menjalankannya.
    let butuh_ram = model.ukuran_gb + 0.5;
    if hw.ram_kosong_gb < butuh_ram {
        return (
            Status::Lambat,
            format!(
                "Tutup aplikasi lain. RAM kosong {} GB, perlu sekitar {:.1} GB.",
                hw.ram_kosong_gb, butuh_ram
            ),
        );
    }
    if hw.vram_gb.is_none() && hw.core_fisik > 0 && hw.core_fisik <= 2 && model.ukuran_gb > 1.0 {
        return (
            Status::Lambat,
            format!("Prosesor hanya {} core.", hw.core_fisik),
        );
    }

    (Status::Disarankan, "Sesuai dengan perangkat ini.".into())
}

#[tauri::command]
pub async fn rekomendasi_model() -> Result<Rekomendasi, String> {
    let hardware = cek_hardware().await;
    let kelas = tentukan_kelas(&hardware);

    let katalog: Vec<Model> =
        serde_json::from_str(KATALOG).map_err(|e| format!("Katalog model rusak: {e}"))?;

    // Semua model dikirim ke antarmuka, lengkap dengan status dan alasannya.
    let mut model: Vec<ModelRekomendasi> = katalog
        .into_iter()
        .map(|model| {
            // Jika sisa disk tidak terdeteksi, jangan blokir pengguna.
            let disk_cukup = hardware
                .disk_kosong_gb
                .map_or(true, |sisa| sisa >= model.ukuran_gb + 1.0);
            let (status, alasan) = nilai_model(&model, &hardware, disk_cukup);
            ModelRekomendasi {
                model,
                disk_cukup,
                status,
                alasan,
            }
        })
        .collect();

    // Disarankan dulu; di dalamnya, model yang sekelas lebih dulu.
    model.sort_by_key(|m| (m.status, !m.model.kelas.contains(&kelas)));

    Ok(Rekomendasi {
        kelas,
        fitur: fitur_offline(kelas),
        model,
        hardware,
    })
}
