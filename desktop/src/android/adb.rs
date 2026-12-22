use super::bridge::Result;
use std::env;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

// Apps launched from Finder or Explorer may not inherit a shell's PATH.
pub fn binary() -> Result<PathBuf> {
    let mut roots = Vec::new();
    for var in ["ANDROID_HOME", "ANDROID_SDK_ROOT"] {
        if let Some(dir) = env::var_os(var) {
            roots.push(PathBuf::from(dir))
        }
    }
    #[cfg(target_os = "macos")]
    if let Some(dir) = env::var_os("HOME") {
        roots.push(PathBuf::from(dir).join("Library/Android/sdk"));
    }
    #[cfg(target_os = "linux")]
    if let Some(dir) = env::var_os("HOME") {
        roots.push(PathBuf::from(dir).join("Android/Sdk"));
    }
    #[cfg(windows)]
    if let Some(dir) = env::var_os("LOCALAPPDATA") {
        roots.push(PathBuf::from(dir).join("Android/Sdk"));
    }
    let path = env::var_os("PATH").unwrap_or_default();
    let name = if cfg!(windows) { "adb.exe" } else { "adb" };
    roots
        .into_iter()
        .map(|dir| dir.join("platform-tools"))
        .chain(env::split_paths(&path))
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(name))
        .find(|bin| bin.is_file())
        .ok_or("missing")
}

pub fn call(binary: &Path, deadline: Instant, args: &[&str]) -> Result<String> {
    if Instant::now() >= deadline {
        return Err("timeout");
    }
    let mut command = Command::new(binary);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    // Never target a server or device from the user's shell environment.
    let mut child = command
        .args(args)
        .env_remove("ANDROID_SERIAL")
        .env_remove("ADB_SERVER_SOCKET")
        .env_remove("ANDROID_ADB_SERVER_ADDRESS")
        .env_remove("ANDROID_ADB_SERVER_PORT")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "unavailable")?;
    // Drain concurrently. A long device list can fill a pipe before ADB exits.
    // The same deadline also bounds waiting for stdout to close on a daemon start.
    let mut pipe = child.stdout.take().expect("piped ADB stdout");
    let (sender, receiver) = std::sync::mpsc::sync_channel(1);
    let read = std::thread::Builder::new().spawn(move || {
        const MAX_OUTPUT: u64 = 256 * 1024;
        let mut bytes = Vec::new();
        let result = match pipe.by_ref().take(MAX_OUTPUT + 1).read_to_end(&mut bytes) {
            Ok(n) if n as u64 <= MAX_OUTPUT => String::from_utf8(bytes).map_err(|_| "unavailable"),
            _ => Err("unavailable"),
        };
        let _ = sender.send(result);
    });
    if read.is_err() {
        let _ = child.kill();
        let _ = child.wait();
        return Err("unavailable");
    }
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if !status.success() {
                    return Err("unavailable");
                }
                return receiver
                    .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                    .map_err(|_| "timeout")?;
            }
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(12)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("timeout");
            }
        }
    }
}
