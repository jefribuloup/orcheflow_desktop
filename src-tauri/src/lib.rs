// OrcheFlow Desktop: inisialisasi aplikasi Tauri.

mod agen;
mod cloud;
mod hardware;
mod jelajah;
mod models;
mod recommend;
mod riwayat;
mod runtime;

use tauri::{Manager, RunEvent};

// Jendela hanya boleh menampilkan halaman aplikasi sendiri, bukan situs lain atau halaman error browser.
fn jaga_navigasi<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("jaga-navigasi")
        .on_navigation(|_, url| {
            // Mode pengembangan dibiarkan bebas karena alamat server dev bisa berbeda.
            cfg!(debug_assertions)
                || url.scheme() == "tauri"
                || matches!(url.host_str(), Some("tauri.localhost" | "localhost" | "127.0.0.1"))
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(jaga_navigasi())
        .manage(runtime::Runtime::default())
        .invoke_handler(tauri::generate_handler![
            agen::cek_agen,
            agen::jalankan_agen,
            hardware::cek_hardware,
            hardware::cek_pemakaian,
            recommend::rekomendasi_model,
            models::daftar_model,
            models::lokasi_model,
            models::atur_lokasi_model,
            models::unduh_model,
            models::unduh_model_online,
            jelajah::cari_model_online,
            models::impor_model,
            models::hapus_model,
            models::hentikan_unduhan,
            runtime::jalankan_model,
            runtime::info_sambungan,
            runtime::daftar_gpu_llama,
            runtime::hentikan_model,
            runtime::uji_kecepatan,
            runtime::kirim_pesan,
            runtime::hentikan_jawaban,
            cloud::daftar_model_cloud,
            cloud::kirim_pesan_cloud,
            cloud::hentikan_jawaban_cloud,
            cloud::buka_halaman_kunci,
            riwayat::simpan_percakapan,
            riwayat::daftar_percakapan,
            riwayat::buka_percakapan,
            riwayat::hapus_percakapan,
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
