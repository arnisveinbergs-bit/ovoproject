//! The Java file bridge (apps/filebridge) as a long-lived child process speaking JSON lines.
//!
//! The JVM takes about half a second to start, so the process is started on first use and kept
//! alive for the whole session; a crashed process is restarted on the next request.

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager};

pub struct BridgeProcess {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next_id: u64,
}

#[derive(Default)]
pub struct BridgeState(pub Mutex<Option<BridgeProcess>>);

#[derive(Debug, Serialize)]
pub struct BridgeError {
    pub code: String,
    pub message: String,
}

impl BridgeError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self { code: code.to_string(), message: message.into() }
    }
}

impl From<std::io::Error> for BridgeError {
    fn from(e: std::io::Error) -> Self {
        BridgeError::new("io", e.to_string())
    }
}

/// `java` executable: OVOPROJECT_JAVA_HOME, JAVA_HOME, the bundled runtime, then PATH.
fn java_executable(app: &AppHandle) -> PathBuf {
    let bin = if cfg!(windows) { "bin/java.exe" } else { "bin/java" };
    for var in ["OVOPROJECT_JAVA_HOME", "JAVA_HOME"] {
        if let Ok(home) = std::env::var(var) {
            let p = Path::new(&home).join(bin);
            if p.exists() {
                return p;
            }
        }
    }
    if let Ok(resources) = app.path().resource_dir() {
        let p = resources.join("runtime").join(bin);
        if p.exists() {
            return p;
        }
    }
    PathBuf::from(if cfg!(windows) { "java.exe" } else { "java" })
}

/// `filebridge.jar`: the bundled resource in a packaged app, the Maven output in development.
fn bridge_jar(app: &AppHandle) -> Result<PathBuf, BridgeError> {
    if let Ok(resources) = app.path().resource_dir() {
        let p = resources.join("filebridge.jar");
        if p.exists() {
            return Ok(p);
        }
    }
    let dev = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../filebridge/target/filebridge.jar");
    if dev.exists() {
        return Ok(dev);
    }
    Err(BridgeError::new(
        "bridge_missing",
        "filebridge.jar not found; run `pnpm build:bridge` first",
    ))
}

fn start(app: &AppHandle) -> Result<BridgeProcess, BridgeError> {
    let jar = bridge_jar(app)?;
    let java = java_executable(app);
    let mut cmd = Command::new(&java);
    cmd.arg("-Xss4m")
        .arg("-jar")
        .arg(&jar)
        .arg("stdio")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().map_err(|e| {
        BridgeError::new(
            "java_missing",
            format!("could not start {} ({}); set OVOPROJECT_JAVA_HOME or JAVA_HOME", java.display(), e),
        )
    })?;
    let stdin = child.stdin.take().ok_or_else(|| BridgeError::new("io", "no stdin"))?;
    let stdout = child.stdout.take().ok_or_else(|| BridgeError::new("io", "no stdout"))?;
    Ok(BridgeProcess { child, stdin, stdout: BufReader::new(stdout), next_id: 1 })
}

fn alive(p: &mut BridgeProcess) -> bool {
    matches!(p.child.try_wait(), Ok(None))
}

/// Send one request line and read one response line, (re)starting the process as needed.
pub fn request(app: &AppHandle, state: &BridgeState, body: serde_json::Value) -> Result<String, BridgeError> {
    let mut guard = state.0.lock().map_err(|_| BridgeError::new("io", "bridge lock poisoned"))?;
    if guard.as_mut().map(|p| !alive(p)).unwrap_or(true) {
        *guard = Some(start(app)?);
    }
    let proc = guard.as_mut().expect("started");
    let id = proc.next_id;
    proc.next_id += 1;
    let mut req = body;
    if !req.is_object() {
        return Err(BridgeError::new("invalid_request", "request must be a JSON object"));
    }
    req["id"] = serde_json::Value::from(id);
    let mut line = serde_json::to_string(&req).map_err(|e| BridgeError::new("io", e.to_string()))?;
    line.push('\n');
    proc.stdin.write_all(line.as_bytes())?;
    proc.stdin.flush()?;
    let mut response = String::new();
    loop {
        response.clear();
        let n = proc.stdout.read_line(&mut response)?;
        if n == 0 {
            *guard = None;
            return Err(BridgeError::new("bridge_exited", "the file bridge exited unexpectedly"));
        }
        // Lines that are not our response (stray output) are skipped.
        if response.contains(&format!("\"id\":{id}")) || response.contains(&format!("\"id\": {id}")) {
            return Ok(response);
        }
    }
}

pub fn shutdown(state: &BridgeState) {
    if let Ok(mut guard) = state.0.lock() {
        if let Some(mut p) = guard.take() {
            let _ = p.child.kill();
        }
    }
}
