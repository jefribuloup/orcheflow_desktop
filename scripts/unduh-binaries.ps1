# Mengunduh llama-server (llama.cpp, Windows x64 Vulkan) ke src-tauri/binaries.
# Paket Vulkan mendukung GPU NVIDIA, AMD, dan Intel, dan tetap jalan di CPU.
# Jalankan dari folder proyek:
#   powershell -ExecutionPolicy Bypass -File scripts\unduh-binaries.ps1

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$tujuan = Join-Path $PSScriptRoot '..\src-tauri\binaries'
$sementara = Join-Path $env:TEMP ('orcheflow-' + [guid]::NewGuid())
$zip = Join-Path $sementara 'llama.zip'

Write-Host 'Mencari rilis llama.cpp terbaru...'
$rilis = Invoke-RestMethod 'https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=20'
$aset = $rilis |
    ForEach-Object { $_.assets } |
    Where-Object { $_.name -match '^llama-.+-bin-win-vulkan-x64\.zip$' } |
    Select-Object -First 1

if (-not $aset) { throw 'Paket Windows Vulkan x64 tidak ditemukan.' }

try {
    New-Item -ItemType Directory -Force -Path $sementara, $tujuan | Out-Null

    Write-Host "Mengunduh $($aset.name)..."
    Invoke-WebRequest $aset.browser_download_url -OutFile $zip -UseBasicParsing

    # Cocokkan checksum jika GitHub menyediakannya.
    if ($aset.digest -like 'sha256:*') {
        $hash = (Get-FileHash $zip -Algorithm SHA256).Hash
        if ($hash -ne $aset.digest.Substring(7)) { throw 'Checksum tidak cocok.' }
    }

    Expand-Archive $zip -DestinationPath $sementara -Force

    $berkas = Get-ChildItem $sementara -Recurse -File |
        Where-Object { $_.Name -eq 'llama-server.exe' -or $_.Extension -eq '.dll' }

    if (-not ($berkas.Name -contains 'llama-server.exe')) {
        throw 'llama-server.exe tidak ada di dalam paket.'
    }

    $berkas | Copy-Item -Destination $tujuan -Force
    Write-Host "Selesai: $($berkas.Count) file disalin ke src-tauri\binaries"
}
finally {
    Remove-Item $sementara -Recurse -Force -ErrorAction SilentlyContinue
}
