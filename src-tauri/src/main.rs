// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Debug-only image probe child. Must run BEFORE tauri starts, otherwise the
    // ConPTY child would open a second GUI window instead of writing to the
    // console. The parent spawns `tterm.exe --image-tty` on a real PTY.
    #[cfg(debug_assertions)]
    if std::env::args_os().skip(1).any(|a| a == "--image-tty") {
        tterm_lib::imagetty::run_image_tty();
    }
    tterm_lib::run()
}
