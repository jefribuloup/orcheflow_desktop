// Cek spesifikasi perangkat: CPU, RAM, GPU, dan sisa disk.
// Dependensi: sysinfo 0.33, serde (fitur "derive").

use std::process::Command;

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
    /// Sisa ruang pada drive data pengguna. None jika tidak terdeteksi.
    pub disk_kosong_gb: Option<f64>,
}

#[tauri::command]
pub async fn cek_hardware() -> HardwareInfo {
    let mut sys = System::new();
    sys.refresh_memory();
    sys.refresh_cpu_all();

    HardwareInfo {
        cpu: sys
            .cpus()
            .first()
            .map(|c| c.brand().trim().to_string())
            .unwrap_or_else(|| "Tidak diketahui".into()),
        core_fisik: System::physical_core_count().unwrap_or(0),
        thread: sys.cpus().len(),
        ram_total_gb: ke_gb(sys.total_memory()),
        ram_kosong_gb: ke_gb(sys.available_memory()),
        gpu: daftar_gpu(),
        vram_gb: vram_nvidia_gb(),
        disk_kosong_gb: disk_kosong_gb(),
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

// Folder data aplikasi di Windows; folder sementara sebagai cadangan.
fn dirs_data() -> std::path::PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(Into::into)
        .unwrap_or_else(std::env::temp_dir)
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

    let hasil = cmd.output().ok()?;
    hasil
        .status
        .success()
        .then(|| String::from_utf8_lossy(&hasil.stdout).into_owned())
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
