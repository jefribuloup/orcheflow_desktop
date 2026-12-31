// Riwayat obrolan di database SQLite lokal (folder data aplikasi).
// Dependensi: rusqlite 0.32 (fitur "bundled").

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize)]
pub struct Pesan {
    pub role: String,
    pub content: String,
    /// Nama model penjawab, kosong untuk pesan pengguna.
    #[serde(default)]
    pub model: String,
}

#[derive(Serialize)]
pub struct Ringkasan {
    pub id: i64,
    pub judul: String,
    /// Waktu terakhir diubah, detik sejak 1970 (UTC).
    pub diubah: i64,
}

fn buka(app: &AppHandle) -> Result<Connection, String> {
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let db = Connection::open(folder.join("riwayat.db")).map_err(galat)?;
    db.execute_batch(
        "PRAGMA secure_delete = ON;
         CREATE TABLE IF NOT EXISTS percakapan (
             id     INTEGER PRIMARY KEY AUTOINCREMENT,
             judul  TEXT NOT NULL,
             diubah INTEGER NOT NULL,
             pesan  TEXT NOT NULL
         );",
    )
    .map_err(galat)?;
    Ok(db)
}

fn galat(e: rusqlite::Error) -> String {
    format!("Riwayat gagal diakses: {e}")
}

/// id kosong = percakapan baru. Mengembalikan id percakapan.
#[tauri::command]
pub fn simpan_percakapan(app: AppHandle, id: Option<i64>, pesan: Vec<Pesan>) -> Result<i64, String> {
    // Judul diambil dari pesan pertama pengguna.
    let judul: String = pesan
        .iter()
        .find(|p| p.role == "user")
        .map(|p| p.content.split_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default()
        .chars()
        .take(60)
        .collect();
    let isi = serde_json::to_string(&pesan).map_err(|e| e.to_string())?;
    let db = buka(&app)?;

    if let Some(id) = id {
        let diubah = db
            .execute(
                "UPDATE percakapan SET judul = ?1, pesan = ?2, diubah = unixepoch() WHERE id = ?3",
                params![judul, isi, id],
            )
            .map_err(galat)?;
        if diubah > 0 {
            return Ok(id);
        }
    }

    db.execute(
        "INSERT INTO percakapan (judul, pesan, diubah) VALUES (?1, ?2, unixepoch())",
        params![judul, isi],
    )
    .map_err(galat)?;
    Ok(db.last_insert_rowid())
}

#[tauri::command]
pub fn daftar_percakapan(app: AppHandle) -> Result<Vec<Ringkasan>, String> {
    let db = buka(&app)?;
    let mut kueri = db
        .prepare("SELECT id, judul, diubah FROM percakapan ORDER BY diubah DESC, id DESC")
        .map_err(galat)?;
    let baris = kueri
        .query_map([], |b| {
            Ok(Ringkasan {
                id: b.get(0)?,
                judul: b.get(1)?,
                diubah: b.get(2)?,
            })
        })
        .map_err(galat)?;
    baris.collect::<Result<_, _>>().map_err(galat)
}

#[tauri::command]
pub fn buka_percakapan(app: AppHandle, id: i64) -> Result<Vec<Pesan>, String> {
    let isi: String = buka(&app)?
        .query_row("SELECT pesan FROM percakapan WHERE id = ?1", [id], |b| b.get(0))
        .map_err(galat)?;
    serde_json::from_str(&isi).map_err(|e| format!("Riwayat rusak: {e}"))
}

#[tauri::command]
pub fn hapus_percakapan(app: AppHandle, id: i64) -> Result<(), String> {
    buka(&app)?
        .execute("DELETE FROM percakapan WHERE id = ?1", [id])
        .map(|_| ())
        .map_err(galat)
}
