mod bridge;

use std::fs;
use std::path::{Path, PathBuf};

use bridge::{BridgeError, BridgeState};
use tauri::{AppHandle, Manager, State};

/// True when the bridge answers a ping (starting it if needed).
#[tauri::command]
async fn bridge_available(app: AppHandle, state: State<'_, BridgeState>) -> Result<bool, String> {
    let state_ref: &BridgeState = &state;
    match bridge::request(&app, state_ref, serde_json::json!({ "op": "ping" })) {
        Ok(line) => Ok(line.contains("\"pong\":true") || line.contains("\"pong\": true")),
        Err(_) => Ok(false),
    }
}

/// Read a project file; returns the raw JSON response line (`{"id":..,"ok":..,"document":..}`).
#[tauri::command]
async fn bridge_read(app: AppHandle, state: State<'_, BridgeState>, path: String) -> Result<String, BridgeError> {
    bridge::request(&app, &state, serde_json::json!({ "op": "read", "path": path }))
}

/// Forward any request object (`{"op":...}`) to the bridge and return the raw response line.
#[tauri::command]
async fn bridge_request(app: AppHandle, state: State<'_, BridgeState>, body: String) -> Result<String, BridgeError> {
    let value: serde_json::Value = serde_json::from_str(&body).map_err(|e| BridgeError { code: "invalid_request".into(), message: e.to_string() })?;
    bridge::request(&app, &state, value)
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("{}: {}", path, e))
}

/// Write a text file atomically; when the target exists it is first copied to `<name>.bak`.
/// Returns the backup path when one was made.
#[tauri::command]
fn write_text_file_with_backup(path: String, contents: String) -> Result<Option<String>, String> {
    let target = Path::new(&path);
    let mut made: Option<String> = None;
    if target.exists() {
        let mut backup: PathBuf = target.to_path_buf();
        let name = target.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        backup.set_file_name(format!("{name}.bak"));
        fs::copy(target, &backup).map_err(|e| format!("backup failed: {e}"))?;
        made = Some(backup.to_string_lossy().to_string());
    }
    let tmp = target.with_extension("tmp-ovoproject");
    fs::write(&tmp, contents).map_err(|e| format!("write failed: {e}"))?;
    fs::rename(&tmp, target).map_err(|e| format!("rename failed: {e}"))?;
    Ok(made)
}

/// Store bytes from the web view in the app cache dir so the bridge can read them by path.
#[tauri::command]
fn write_temp_file(app: AppHandle, name: String, bytes: Vec<u8>) -> Result<String, String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("dropped");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let safe: String = name.chars().filter(|c| c.is_alphanumeric() || *c == '.' || *c == '-' || *c == '_').collect();
    let path = dir.join(if safe.is_empty() { "file.mpp".to_string() } else { safe });
    fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(BridgeState::default())
        .invoke_handler(tauri::generate_handler![
            bridge_available,
            bridge_read,
            bridge_request,
            read_text_file,
            write_text_file_with_backup,
            write_temp_file
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                bridge::shutdown(window.state::<BridgeState>().inner());
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running OvoProject");
}
