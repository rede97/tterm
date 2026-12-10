//! Image TTY command (debug builds only).
//!
//! Spawns `tterm.exe --image-tty` on a REAL ConPTY, so the image sequences
//! travel the production path (conpty.dll -> OpenConsole.exe -> output pipe
//! -> relay -> xterm.js + addon-image) instead of being fed to the frontend
//! from an in-memory channel. This is what makes the test meaningful.

use portable_pty::CommandBuilder;
use tauri::State;

use crate::pty::spawn_pty;
use crate::state::{AppState, SpawnSpec, WsConnectResult};

#[cfg(debug_assertions)]
#[tauri::command]
pub fn image_spawn(
    state: State<AppState>,
    app: tauri::AppHandle,
) -> Result<WsConnectResult, String> {
    let mut next = state.next_id.lock().map_err(|e| e.to_string())?;
    let id = format!("tab-{}", *next);
    *next += 1;
    drop(next);

    // Same executable as the app: the child branch lives in main.rs and runs
    // before tauri starts, so no second window is created. The spec repeats
    // the command (quoted) so a dead-mode respawn rebuilds the same child.
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let command = format!("\"{}\" --image-tty", exe.display());
    let mut cmd = CommandBuilder::new(&exe);
    cmd.arg("--image-tty");

    let spec = SpawnSpec::Pty {
        command: Some(command),
        cwd: None,
    };
    spawn_pty(app.clone(), id.clone(), cmd, spec)?;

    Ok(state.ws_result(id))
}
