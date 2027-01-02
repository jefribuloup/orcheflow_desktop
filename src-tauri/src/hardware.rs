// Cek spesifikasi perangkat: CPU, RAM, GPU, dan sisa disk.
// Dependensi: sysinfo 0.33, serde (fitur "derive").

use std::io::Read;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use sysinfo::{Disks, System};

const GB: f64 = 1024.0 * 1024.0 * 1024.0;

#[derive(Debug, Serialize)]
pub struct HardwareInfo {
    pub cpu: String,
    pub core_fisik: usize,
    pub thread: usize,
    pub ram_total_gb: f64,
    pub ram_kosong_gb: f64,
    pub gpu: Vec<String>,
    /// VRAM GPU NVIDIA terbesar. None jika tidak terdeteksi.
    pub vram_gb: Option<f64>,
    /// Sisa ruang pada drive folder model. None jika tidak terdeteksi.
    pub disk_kosong_gb: Option<f64>,
}

#[tauri::command]
pub async fn cek_hardware() -> HardwareInfo {
    // Deteksi bersifat blocking, jadi dijalankan di thread terpisah.
    tauri::async_runtime::spawn_blocking(baca_hardware)
        .await
        .expect("deteksi perangkat gagal")
}

fn baca_hardware() -> HardwareInfo {
    let mut sys = System::new();
    sys.refresh_memory();
    sys.refresh_cpu_all();

    HardwareInfo {
        cpu: sys
            .cpus()
            .first()
            .map(|c| c.brand().trim().to_string())
            .unwrap_or_else(|| "Tidak diketahui".into()),
        core_fisik: sys.physical_core_count().unwrap_or(0),
        thread: sys.cpus().len(),
        ram_total_gb: ke_gb(sys.total_memory()),
        ram_kosong_gb: ke_gb(sys.available_memory()),
        gpu: daftar_gpu(),
        vram_gb: vram_nvidia_gb(),
        disk_kosong_gb: disk_kosong_gb(),
    }
}

// Pemantauan ringan untuk popup: hanya RAM dan CPU, tanpa proses tambahan.
#[derive(Serialize)]
pub struct Pemakaian {
    pub ram_total_gb: f64,
    pub ram_kosong_gb: f64,
    pub cpu_persen: f32,
}

#[tauri::command]
pub async fn cek_pemakaian() -> Pemakaian {
    let mut sys = System::new();
    sys.refresh_memory();
    // Pemakaian CPU dihitung dari selisih dua pembacaan.
    sys.refresh_cpu_usage();
    tokio::time::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL).await;
    sys.refresh_cpu_usage();

    Pemakaian {
        ram_total_gb: ke_gb(sys.total_memory()),
        ram_kosong_gb: ke_gb(sys.available_memory()),
        cpu_persen: sys.global_cpu_usage(),
    }
}

// Byte ke GB, dibulatkan satu desimal.
fn ke_gb(byte: u64) -> f64 {
    (byte as f64 / GB * 10.0).round() / 10.0
}

fn disk_kosong_gb() -> Option<f64> {
    let lokasi = dirs_data();
    Disks::new_with_refreshed_list()
        .iter()
        .filter(|d| lokasi.starts_with(d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .map(|d| ke_gb(d.available_space()))
}

// Folder model pilihan pengguna; jika tidak ada, drive data aplikasi.
fn dirs_data() -> std::path::PathBuf {
    folder_pilihan().unwrap_or_else(|| {
        std::env::var_os("APPDATA")
            .map(Into::into)
            .unwrap_or_else(std::env::temp_dir)
    })
}

// Catatan lokasi yang ditulis models.rs. Nama folder mengikuti identifier di tauri.conf.json.
fn folder_pilihan() -> Option<std::path::PathBuf> {
    let catatan = std::path::PathBuf::from(std::env::var_os("APPDATA")?)
        .join("com.lontaraacca.orcheflow")
        .join("lokasi-model.txt");
    let isi = std::fs::read_to_string(catatan).ok()?;
    let isi = isi.trim();
    (!isi.is_empty()).then(|| isi.into())
}

// Jalankan perintah tanpa memunculkan jendela konsol.
fn jalankan(program: &str, argumen: &[&str]) -> Option<String> {
    let mut cmd = Command::new(program);
    cmd.args(argumen);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }

    let mut anak = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;

    // Baca keluaran di thread lain agar pipa tidak penuh.
    let mut keluaran = anak.stdout.take()?;
    let pembaca = thread::spawn(move || {
        let mut isi = Vec::new();
        let _ = keluaran.read_to_end(&mut isi);
        isi
    });

    // PowerShell atau nvidia-smi bisa macet, jadi dibatasi 8 detik.
    let mulai = Instant::now();
    loop {
        match anak.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(None) if mulai.elapsed() < Duration::from_secs(8) => {
                thread::sleep(Duration::from_millis(50));
            }
            _ => {
                let _ = anak.kill();
                let _ = anak.wait();
                return None;
            }
        }
    }

    let isi = pembaca.join().ok()?;
    Some(String::from_utf8_lossy(&isi).into_owned())
}

fn daftar_gpu() -> Vec<String> {
    if !cfg!(windows) {
        return Vec::new();
    }
    jalankan(
        "powershell",
        &[
            "-NoProfile",
            "-Command",
            "(Get-CimInstance Win32_VideoController).Name",
        ],
    )
    .map(|teks| {
        teks.lines()
            .map(str::trim)
            .filter(|baris| !baris.is_empty())
            .map(String::from)
            .collect()
    })
    .unwrap_or_default()
}

fn vram_nvidia_gb() -> Option<f64> {
    let teks = jalankan(
        "nvidia-smi",
        &["--query-gpu=memory.total", "--format=csv,noheader,nounits"],
    )?;
    teks.lines()
        .filter_map(|baris| baris.trim().parse::<u64>().ok())
        .max()
        .map(|mib| ke_gb(mib * 1024 * 1024))
}
