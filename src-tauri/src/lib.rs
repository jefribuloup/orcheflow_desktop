// OrcheFlow Desktop: inisialisasi aplikasi Tauri.

mod cloud;
mod hardware;
mod jelajah;
mod models;
mod recommend;
mod runtime;

use tauri::{Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(runtime::Runtime::default())
        .invoke_handler(tauri::generate_handler![
            hardware::cek_hardware,
            hardware::cek_pemakaian,
            recommend::rekomendasi_model,
            models::daftar_model,
            models::unduh_model,
            models::unduh_model_online,
            jelajah::cari_model_online,
            models::impor_model,
            models::hapus_model,
            runtime::jalankan_model,
            runtime::hentikan_model,
            runtime::uji_kecepatan,
            runtime::kirim_pesan,
            runtime::hentikan_jawaban,
            cloud::daftar_model_cloud,
            cloud::kirim_pesan_cloud,
            cloud::hentikan_jawaban_cloud,
        ])
        .build(tauri::generate_context!())
        .expect("gagal menjalankan OrcheFlow Desktop")
        .run(|app, event| {
            // Matikan llama-server saat aplikasi ditutup.
            if let RunEvent::Exit = event {
                app.state::<runtime::Runtime>().matikan();
            }
        });
}
