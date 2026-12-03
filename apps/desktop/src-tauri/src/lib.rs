mod bridge;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;

use bridge::{BridgeError, BridgeState};
use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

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
    /// "window": macOS lists the open windows under this submenu.
    role: Option<String>,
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
        let built = sb.build()?;
        #[cfg(target_os = "macos")]
        if sub.role.as_deref() == Some("window") {
            let _ = built.set_as_windows_menu_for_nsapp();
        }
        menu = menu.item(&built);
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

/// Windows that already answered the unsaved-changes question for the current quit.
#[derive(Default)]
struct QuitState(Mutex<std::collections::HashSet<String>>);

/// Quit the app once every dirty window had its unsaved-changes question. The native "Quit"
/// item would terminate at once, so the menu uses a custom item that ends up here: the caller
/// has answered; the next dirty window is focused and asked (`quit-requested`), and it calls
/// this again; with none left the app exits.
#[tauri::command]
fn quit_app(window: tauri::Window, app: AppHandle, dirty: State<'_, WindowDirty>, quit: State<'_, QuitState>) {
    let answered: std::collections::HashSet<String> = match quit.0.lock() {
        Ok(mut set) => {
            set.insert(window.label().to_string());
            set.clone()
        }
        Err(_) => Default::default(),
    };
    let next = dirty
        .0
        .lock()
        .ok()
        .and_then(|m| m.iter().find(|(label, d)| **d && !answered.contains(*label)).map(|(l, _)| l.clone()));
    match next.and_then(|l| app.get_webview_window(&l)) {
        Some(w) => {
            let _ = w.set_focus();
            let _ = emit_window(&app, w.label(), "quit-requested", serde_json::json!({}));
        }
        None => app.exit(0),
    }
}

/// The user cancelled the quit in one window: forget who already answered.
#[tauri::command]
fn cancel_quit(quit: State<'_, QuitState>) {
    if let Ok(mut set) = quit.0.lock() {
        set.clear();
    }
}

/// Prefix of the menu ids that bring one window to the front.
const FOCUS_ID: &str = "window.focus.";

/// The web app installs (and on a language change, a focus change or a title change
/// re-installs) the native menu bar. The "window" submenu gets one entry per open window.
#[tauri::command]
fn set_app_menu(app: AppHandle, mut spec: Vec<SubmenuSpec>) -> Result<(), String> {
    if let Some(sub) = spec.iter_mut().find(|s| s.role.as_deref() == Some("window")) {
        let mut windows: Vec<_> = app.webview_windows().into_iter().collect();
        windows.sort_by(|a, b| a.0.cmp(&b.0));
        if !windows.is_empty() {
            sub.items.push(MenuItemSpec { id: None, label: None, accelerator: None, predefined: None, separator: Some(true), enabled: None, items: None });
        }
        for (label, w) in windows {
            let title = w.title().unwrap_or_else(|_| "OvoProject".into());
            sub.items.push(MenuItemSpec { id: Some(format!("{FOCUS_ID}{label}")), label: Some(title), accelerator: None, predefined: None, separator: None, enabled: None, items: None });
        }
    }
    let menu = build_menu(&app, &spec).map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    Ok(())
}

/// Files the OS asked us to open (Finder double-click, `open -a`, command line) and files a
/// new window was created for. `startup` is for the first window before its web view listens;
/// `by_label` holds what each later window should open once it is up.
#[derive(Default)]
pub struct PendingOpen {
    startup: Mutex<Vec<String>>,
    by_label: Mutex<HashMap<String, Vec<String>>>,
    main_ready: AtomicBool,
}

/// Marker handed to a new window that should start with an empty project.
pub const NEW_PROJECT: &str = "<new>";

/// Each window calls this once on start-up to pick up what it should open.
#[tauri::command]
fn take_pending_open_files(window: tauri::Window, state: State<'_, PendingOpen>) -> Vec<String> {
    if let Ok(mut map) = state.by_label.lock() {
        if let Some(list) = map.remove(window.label()) {
            return list;
        }
    }
    if window.label() != "main" {
        return Vec::new();
    }
    state.main_ready.store(true, Ordering::SeqCst);
    let mut v = state.startup.lock().map(|mut g| std::mem::take(&mut *g)).unwrap_or_default();
    // Command line arguments (Windows/Linux file associations, manual launches).
    if v.is_empty() {
        v = std::env::args().skip(1).filter(|a| !a.starts_with('-') && std::path::Path::new(a).is_file()).collect();
    }
    v
}

static WINDOW_SEQ: AtomicU32 = AtomicU32::new(1);

/// Sends `event` for one window. Every window's web view listens to every event, so the
/// payload carries the target label and the web side ignores other windows' events.
fn emit_window(app: &AppHandle, label: &str, event: &str, mut payload: serde_json::Value) -> tauri::Result<()> {
    if let Some(obj) = payload.as_object_mut() {
        obj.insert("label".into(), serde_json::Value::from(label));
    }
    app.emit_to(label, event, payload)
}

/// The window that should receive app-wide events: the focused one, else the first.
fn target_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    let windows = app.webview_windows();
    windows.values().find(|w| w.is_focused().unwrap_or(false)).or_else(|| windows.values().next()).cloned()
}

/// Opens another project window (one project per window, as in Microsoft Project); `path` is
/// the file it should open, `NEW_PROJECT` for an empty plan, None for the start page.
#[tauri::command]
fn open_new_window(window: tauri::Window, app: AppHandle, state: State<'_, PendingOpen>, path: Option<String>) -> Result<String, String> {
    let label = format!("main-{}", WINDOW_SEQ.fetch_add(1, Ordering::SeqCst) + 1);
    if let Some(p) = path {
        if let Ok(mut map) = state.by_label.lock() {
            map.insert(label.clone(), vec![p]);
        }
    }
    let mut builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("OvoProject")
        .inner_size(1400.0, 860.0)
        .min_inner_size(960.0, 600.0);
    // Cascade from the window the request came from.
    if let (Ok(pos), Ok(size), Ok(scale)) = (window.outer_position(), window.inner_size(), window.scale_factor()) {
        builder = builder
            .position(pos.x as f64 / scale + 32.0, pos.y as f64 / scale + 32.0)
            .inner_size(size.width as f64 / scale, size.height as f64 / scale);
    } else {
        builder = builder.center();
    }
    builder.build().map_err(|e| e.to_string())?;
    Ok(label)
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
        .manage(QuitState::default())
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
            quit_app,
            cancel_quit,
            open_new_window
        ])
        .on_menu_event(|app, event| {
            let id = event.id().0.clone();
            if let Some(label) = id.strip_prefix(FOCUS_ID) {
                if let Some(w) = app.get_webview_window(label) {
                    let _ = w.unminimize();
                    let _ = w.set_focus();
                }
                return;
            }
            // The menu bar is app-wide (macOS): only the focused window runs the command.
            if let Some(w) = target_window(app) {
                let _ = emit_window(app, w.label(), "menu", serde_json::json!({ "id": id }));
            }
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
                    let _ = emit_window(window.app_handle(), window.label(), "close-requested", serde_json::json!({}));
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
                let pending = app.state::<PendingOpen>();
                let delivered = pending.main_ready.load(Ordering::SeqCst)
                    && target_window(app).map(|w| emit_window(app, w.label(), "open-files", serde_json::json!({ "paths": paths.clone() })).is_ok()).unwrap_or(false);
                if !delivered {
                    // At launch the web view does not listen yet: the first window picks it up.
                    if let Ok(mut list) = pending.startup.lock() {
                        list.extend(paths);
                    }
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
