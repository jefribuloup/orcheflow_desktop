// OrcheFlow Desktop: titik masuk aplikasi.
// Logika aplikasi ada di lib.rs.

// Cegah jendela konsol tambahan muncul di Windows pada build rilis.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    orcheflow_desktop_lib::run()
}
