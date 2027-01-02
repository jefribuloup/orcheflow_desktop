// Riwayat obrolan di database SQLite lokal (folder data aplikasi).
// Judul dan isi dienkripsi AES-256-GCM. Kuncinya disimpan di Windows Credential Manager.
// Dependensi: rusqlite 0.32 ("bundled"), aes-gcm 0.10, keyring 3 ("windows-native").

use std::sync::Mutex;

use aes_gcm::aead::{Aead, AeadCore, KeyInit, OsRng};
use aes_gcm::{Aes256Gcm, Nonce};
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
    /// Penilaian pengguna: 1 suka, -1 tidak suka, 0 belum dinilai.
    #[serde(default)]
    pub suara: i8,
}

#[derive(Serialize)]
pub struct Ringkasan {
    pub id: i64,
    pub judul: String,
    /// Waktu terakhir diubah, detik sejak 1970 (UTC).
    pub diubah: i64,
}

const PANJANG_NONCE: usize = 12;

// Kunci dibaca sekali lalu disimpan di memori. Mutex mencegah dua kunci dibuat bersamaan.
static SANDI: Mutex<Option<Aes256Gcm>> = Mutex::new(None);

fn sandi() -> Result<Aes256Gcm, String> {
    let mut simpanan = SANDI.lock().map_err(|e| e.to_string())?;
    if let Some(sandi) = simpanan.as_ref() {
        return Ok(sandi.clone());
    }
    let galat_kunci = |e: keyring::Error| format!("Kunci riwayat gagal diakses: {e}");
    let entri = keyring::Entry::new("com.lontaraacca.orcheflow", "kunci-riwayat").map_err(galat_kunci)?;
    let kunci = match entri.get_secret() {
        Ok(kunci) => kunci,
        Err(keyring::Error::NoEntry) => {
            let baru = Aes256Gcm::generate_key(OsRng).to_vec();
            entri.set_secret(&baru).map_err(galat_kunci)?;
            baru
        }
        Err(e) => return Err(galat_kunci(e)),
    };
    let sandi = Aes256Gcm::new_from_slice(&kunci).map_err(|_| "Kunci riwayat rusak".to_string())?;
    *simpanan = Some(sandi.clone());
    Ok(sandi)
}

// Hasil: nonce acak diikuti teks tersandi.
fn enkripsi(teks: &str) -> Result<Vec<u8>, String> {
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let tersandi = sandi()?
        .encrypt(&nonce, teks.as_bytes())
        .map_err(|_| "Enkripsi riwayat gagal".to_string())?;
    Ok([nonce.as_slice(), &tersandi].concat())
}

fn dekripsi(data: &[u8]) -> Result<String, String> {
    let gagal = || "Riwayat tidak bisa dibuka dengan kunci ini".to_string();
    if data.len() <= PANJANG_NONCE {
        return Err(gagal());
    }
    let (nonce, tersandi) = data.split_at(PANJANG_NONCE);
    let asli = sandi()?.decrypt(Nonce::from_slice(nonce), tersandi).map_err(|_| gagal())?;
    String::from_utf8(asli).map_err(|_| gagal())
}

// Enkripsi data lama yang masih berupa teks biasa.
fn migrasi(db: &Connection) -> Result<(), String> {
    let lama: Vec<(i64, String, String)> = db
        .prepare("SELECT id, judul, pesan FROM percakapan WHERE typeof(pesan) = 'text'")
        .and_then(|mut k| {
            k.query_map([], |b| Ok((b.get(0)?, b.get(1)?, b.get(2)?)))?
                .collect()
        })
        .map_err(galat)?;
    if lama.is_empty() {
        return Ok(());
    }
    for (id, judul, pesan) in lama {
        db.execute(
            "UPDATE percakapan SET judul = ?1, pesan = ?2 WHERE id = ?3",
            params![enkripsi(&judul)?, enkripsi(&pesan)?, id],
        )
        .map_err(galat)?;
    }
    // Buang sisa teks lama dari file database.
    db.execute_batch("VACUUM").map_err(galat)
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
    migrasi(&db)?;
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
    let judul = enkripsi(&judul)?;
    let isi = enkripsi(&isi)?;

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
            Ok((b.get::<_, i64>(0)?, b.get::<_, Vec<u8>>(1)?, b.get::<_, i64>(2)?))
        })
        .map_err(galat)?;
    baris
        .map(|b| {
            let (id, judul, diubah) = b.map_err(galat)?;
            // Baris yang tidak bisa dibuka tetap tampil agar bisa dihapus.
            let judul = dekripsi(&judul).unwrap_or_else(|_| "(terkunci)".into());
            Ok(Ringkasan { id, judul, diubah })
        })
        .collect()
}

#[tauri::command]
pub fn buka_percakapan(app: AppHandle, id: i64) -> Result<Vec<Pesan>, String> {
    let data: Vec<u8> = buka(&app)?
        .query_row("SELECT pesan FROM percakapan WHERE id = ?1", [id], |b| b.get(0))
        .map_err(galat)?;
    let isi = dekripsi(&data)?;
    serde_json::from_str(&isi).map_err(|e| format!("Riwayat rusak: {e}"))
}

#[tauri::command]
pub fn hapus_percakapan(app: AppHandle, id: i64) -> Result<(), String> {
    buka(&app)?
        .execute("DELETE FROM percakapan WHERE id = ?1", [id])
        .map(|_| ())
        .map_err(galat)
}
