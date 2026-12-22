//! ADB port setup is a desktop-only operation. No shell, arbitrary arguments,
// port numbers, serial numbers or executable paths come from the webview.
mod adb;
mod bridge;
#[cfg(test)]
mod tests;

use bridge::{Connections, Request, Result};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Clone)]
pub struct Android {
    port: u16,
    sessions: Arc<Mutex<Connections>>,
    smoke: Option<Arc<AtomicBool>>,
}

impl Android {
    pub fn new(port: u16, smoke: bool) -> Self {
        Self {
            port,
            sessions: Default::default(),
            smoke: smoke.then(Default::default),
        }
    }
    fn run(&self, request: Request) -> Result<Value> {
        let mut state = self.sessions.try_lock().map_err(|_| "busy")?;
        if let Some(ready) = &self.smoke {
            return state.run(self.port, request, |args| match args {
                ["devices", "-l"] => Ok(
                    "List of devices attached\nfixture device model:Test_Android transport_id:8\n"
                        .into(),
                ),
                ["-t", "8", "reverse", "--list"] if ready.load(Ordering::Relaxed) => {
                    Ok(format!("host-1 tcp:{0} tcp:{0}", self.port))
                }
                ["-t", "8", "reverse", "--list"] => Ok(String::new()),
                ["-t", "8", "reverse", "--no-rebind", _, _] => {
                    ready.store(true, Ordering::Relaxed);
                    Ok(String::new())
                }
                _ => Err("unavailable"),
            });
        }
        let path = adb::binary()?;
        let deadline = Instant::now() + Duration::from_secs(5);
        state.run(self.port, request, |args| adb::call(&path, deadline, args))
    }
}

#[tauri::command]
pub async fn android_port(request: Request, state: tauri::State<'_, Android>) -> Result<Value> {
    let runner = state.inner().clone();
    tokio::task::spawn_blocking(move || runner.run(request))
        .await
        .map_err(|_| "unavailable")?
}
