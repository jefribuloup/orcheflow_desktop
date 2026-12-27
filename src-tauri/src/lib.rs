// OrcheFlow Desktop: inisialisasi aplikasi Tauri.
// Modul (hardware, recommend, models, runtime) didaftarkan setelah filenya dibuat.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("gagal menjalankan OrcheFlow Desktop");
}
