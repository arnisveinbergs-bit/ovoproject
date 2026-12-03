mod bridge;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use std::sync::Mutex;

use bridge::{BridgeError, BridgeState};
use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, State};

/// One entry of a native menu, as the web app describes it (labels come from its i18n).
#[derive(serde::Deserialize)]
struct MenuItemSpec {
    /// Custom item: emitted to the web view as the `menu` event payload.
    id: Option<String>,
    label: Option<String>,
    /// Tauri accelerator, e.g. "CmdOrCtrl+Shift+S".
    accelerator: Option<String>,
    /// Native item: about, quit, hide, hide_others, show_all, services, close_window,
    /// minimize, maximize, fullscreen, undo, redo, cut, copy, paste, select_all.
    predefined: Option<String>,
    separator: Option<bool>,
    enabled: Option<bool>,
    /// Nested submenu (e.g. "Open recent"): its entries, with `label` as the submenu title.
    items: Option<Vec<MenuItemSpec>>,
}

#[derive(serde::Deserialize)]
struct SubmenuSpec {
    label: String,
    items: Vec<MenuItemSpec>,
}

type Sub<'a> = SubmenuBuilder<'a, tauri::Wry, AppHandle>;

fn fill_submenu<'a>(app: &'a AppHandle, mut sb: Sub<'a>, items: &[MenuItemSpec]) -> tauri::Result<Sub<'a>> {
    {
        for it in items {
            if it.separator.unwrap_or(false) {
                sb = sb.separator();
                continue;
            }
            let label = it.label.as_deref();
            if let (Some(children), Some(text)) = (it.items.as_deref(), label) {
                let inner = fill_submenu(app, SubmenuBuilder::new(app, text), children)?.build()?;
                sb = sb.item(&inner);
                continue;
            }
            if let Some(kind) = it.predefined.as_deref() {
                let item = match kind {
                    "about" => PredefinedMenuItem::about(app, label, None)?,
                    "quit" => PredefinedMenuItem::quit(app, label)?,
                    "hide" => PredefinedMenuItem::hide(app, label)?,
                    "hide_others" => PredefinedMenuItem::hide_others(app, label)?,
                    "show_all" => PredefinedMenuItem::show_all(app, label)?,
                    "services" => PredefinedMenuItem::services(app, label)?,
                    "close_window" => PredefinedMenuItem::close_window(app, label)?,
                    "minimize" => PredefinedMenuItem::minimize(app, label)?,
                    "maximize" => PredefinedMenuItem::maximize(app, label)?,
                    "fullscreen" => PredefinedMenuItem::fullscreen(app, label)?,
                    "undo" => PredefinedMenuItem::undo(app, label)?,
                    "redo" => PredefinedMenuItem::redo(app, label)?,
                    "cut" => PredefinedMenuItem::cut(app, label)?,
                    "copy" => PredefinedMenuItem::copy(app, label)?,
                    "paste" => PredefinedMenuItem::paste(app, label)?,
                    "select_all" => PredefinedMenuItem::select_all(app, label)?,
                    _ => continue,
                };
                sb = sb.item(&item);
                continue;
            }
            if let (Some(id), Some(text)) = (it.id.as_deref(), label) {
                let mut b = MenuItemBuilder::with_id(id, text).enabled(it.enabled.unwrap_or(true));
                if let Some(acc) = it.accelerator.as_deref() {
                    b = b.accelerator(acc);
                }
                sb = sb.item(&b.build(app)?);
            }
        }
    }
    Ok(sb)
}

fn build_menu(app: &AppHandle, spec: &[SubmenuSpec]) -> tauri::Result<Menu<tauri::Wry>> {
    let mut menu = MenuBuilder::new(app);
    for sub in spec {
        let sb = fill_submenu(app, SubmenuBuilder::new(app, &sub.label), &sub.items)?;
        menu = menu.item(&sb.build()?);
    }
    menu.build()
}

/// Per-window "has unsaved changes" flag, kept by the web app; a close request of a dirty
/// window is turned into a `close-requested` event so the web app can ask first.
#[derive(Default)]
struct WindowDirty(Mutex<HashMap<String, bool>>);

#[tauri::command]
fn set_window_dirty(window: tauri::Window, state: State<'_, WindowDirty>, dirty: bool) {
    if let Ok(mut map) = state.0.lock() {
        map.insert(window.label().to_string(), dirty);
    }
}

/// Close this window for good (after the unsaved-changes question was answered).
#[tauri::command]
fn close_window(window: tauri::Window) -> Result<(), String> {
    window.destroy().map_err(|e| e.to_string())
}

/// Quit the app (after the unsaved-changes question was answered). The native "Quit" item
/// would terminate at once, so the menu uses a custom item that ends up here.
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// The web app installs (and on a language change re-installs) the native menu bar.
#[tauri::command]
fn set_app_menu(app: AppHandle, spec: Vec<SubmenuSpec>) -> Result<(), String> {
    let menu = build_menu(&app, &spec).map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    Ok(())
}

/// Files the OS asked us to open (Finder double-click, `open -a`) before the web view was ready.
#[derive(Default)]
pub struct PendingOpen(pub Mutex<Vec<String>>);

/// The web app calls this once on start-up to pick up files passed at launch.
#[tauri::command]
fn take_pending_open_files(state: State<'_, PendingOpen>) -> Vec<String> {
    let mut v = state.0.lock().map(|mut g| std::mem::take(&mut *g)).unwrap_or_default();
    // Command line arguments (Windows/Linux file associations, manual launches).
    if v.is_empty() {
        v = std::env::args().skip(1).filter(|a| !a.starts_with('-') && std::path::Path::new(a).is_file()).collect();
    }
    v
}

#[derive(serde::Serialize)]
struct BridgeStatus {
    available: bool,
    /// Why the bridge is not available (start failure, crash), for the notice on the start page.
    error: Option<BridgeError>,
}

/// Whether the bridge answers a ping (starting it if needed), and if not, why.
#[tauri::command]
async fn bridge_status(app: AppHandle, state: State<'_, BridgeState>) -> Result<BridgeStatus, String> {
    let state_ref: &BridgeState = &state;
    match bridge::request(&app, state_ref, serde_json::json!({ "op": "ping" })) {
        Ok(line) if line.contains("\"pong\":true") || line.contains("\"pong\": true") => {
            Ok(BridgeStatus { available: true, error: None })
        }
        Ok(line) => Ok(BridgeStatus {
            available: false,
            error: Some(BridgeError { code: "bad_pong".into(), message: line.trim().to_string() }),
        }),
        Err(e) => Ok(BridgeStatus { available: false, error: Some(e) }),
    }
}

/// True when the bridge answers a ping (starting it if needed).
#[tauri::command]
async fn bridge_available(app: AppHandle, state: State<'_, BridgeState>) -> Result<bool, String> {
    bridge_status(app, state).await.map(|s| s.available)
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

/// Binary variant of `write_text_file_with_backup` (generated xlsx files and the like).
#[tauri::command]
fn write_binary_file_with_backup(path: String, bytes: Vec<u8>) -> Result<Option<String>, String> {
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
    fs::write(&tmp, &bytes).map_err(|e| format!("write failed: {e}"))?;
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
        .manage(PendingOpen::default())
        .manage(WindowDirty::default())
        .invoke_handler(tauri::generate_handler![
            bridge_available,
            bridge_status,
            bridge_read,
            bridge_request,
            read_text_file,
            write_text_file_with_backup,
            write_binary_file_with_backup,
            write_temp_file,
            take_pending_open_files,
            set_app_menu,
            set_window_dirty,
            close_window,
            quit_app
        ])
        .on_menu_event(|app, event| {
            let _ = app.emit("menu", event.id().0.clone());
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                let dirty = window
                    .state::<WindowDirty>()
                    .0
                    .lock()
                    .map(|m| m.get(window.label()).copied().unwrap_or(false))
                    .unwrap_or(false);
                if dirty {
                    api.prevent_close();
                    let _ = window.emit_to(window.label(), "close-requested", ());
                }
            }
            tauri::WindowEvent::Destroyed => {
                if let Ok(mut map) = window.state::<WindowDirty>().0.lock() {
                    map.remove(window.label());
                }
                let others = window.app_handle().webview_windows().keys().filter(|l| l.as_str() != window.label()).count();
                if others == 0 {
                    bridge::shutdown(window.state::<BridgeState>().inner());
                }
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("error while building OvoProject")
        .run(|app, event| {
            // macOS delivers file associations and `open -a` arguments as "Opened" events.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                let paths: Vec<String> = urls.iter().filter_map(|u| u.to_file_path().ok()).map(|p| p.to_string_lossy().to_string()).collect();
                if paths.is_empty() {
                    return;
                }
                if app.emit("open-files", paths.clone()).is_err() {
                    if let Ok(mut pending) = app.state::<PendingOpen>().0.lock() {
                        pending.extend(paths.clone());
                    }
                }
                if let Ok(mut pending) = app.state::<PendingOpen>().0.lock() {
                    // Keep a copy for the start-up pick-up as well: the web view may not listen yet.
                    pending.extend(paths);
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
