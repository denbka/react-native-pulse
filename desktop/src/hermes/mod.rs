mod maps;
mod metro;
mod socket;

use maps::{Location, Maps};
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tokio::sync::{mpsc, Mutex as AsyncMutex};

type Result<T> = std::result::Result<T, String>;

struct Session {
    id: u64,
    port: u16,
    commands: mpsc::Sender<socket::Command>,
    events: Arc<AsyncMutex<mpsc::Receiver<Value>>>,
    maps: Arc<Mutex<Maps>>,
}

#[derive(Default)]
pub struct Debugger(Mutex<Option<Session>>);

impl Debugger {
    pub fn disconnect(&self) {
        self.0.lock().unwrap().take();
    }
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Request {
    Targets {
        port: u16,
    },
    Attach {
        port: u16,
        target: String,
    },
    Detach,
    Next,
    Send {
        id: u64,
        method: String,
        params: Value,
    },
    Map {
        script: String,
        url: String,
    },
    Source {
        script: String,
        index: u32,
    },
    Resolve {
        locations: Vec<Location>,
    },
    ClearMaps,
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

// The native command is scoped to the main webview and its exact owned origin.
// It is never registered with the collector's public HTTP API.
#[tauri::command]
pub async fn hermes(
    request: Request,
    session: u64,
    state: tauri::State<'_, Debugger>,
) -> Result<Value> {
    use Request::*;
    match request {
        Targets { port } => {
            return blocking(move || {
                let targets = metro::targets(port)?;
                let entries = targets.into_iter().map(|t| {
                    json!({
                        "id": t.id, "title": t.title, "device": t.device_name, "app": t.app_id
                    })
                });
                Ok(Value::Array(entries.collect()))
            })
            .await;
        }
        Attach { port, target } => {
            // Reserve the session before awaiting Metro. Detach or a page
            // reload during the handshake must still close this connection.
            let (commands, rx) = mpsc::channel(64);
            let (tx, events) = mpsc::channel(256);
            *state.0.lock().unwrap() = Some(Session {
                id: session,
                port,
                commands,
                events: Arc::new(AsyncMutex::new(events)),
                maps: Default::default(),
            });
            let selected = blocking(move || {
                metro::targets(port)?
                    .into_iter()
                    .find(|t| t.id == target)
                    .ok_or_else(|| "This target left Metro. Refresh the device list.".into())
            })
            .await?;
            if rx.is_closed() {
                return Err("Attach cancelled".into());
            }
            socket::connect(port, &selected.socket, rx, tx).await?;
            return Ok(Value::Null);
        }
        _ => {}
    }
    // Never hold the sender during a pending receive. Closing the UI must
    // release a paused VM even if no further events arrive.
    let (events, maps, port) = {
        let mut active = state.0.lock().unwrap();
        let s = active
            .as_mut()
            .filter(|s| s.id == session)
            .ok_or("Debugger disconnected")?;
        match request {
            Detach => {
                active.take();
                return Ok(Value::Null);
            }
            Send { id, method, params } => {
                if !socket::allowed(&method, &params) || !params.is_object() {
                    return Err("Unsupported debugger command".into());
                }
                let msg = json!({"id":id,"method":method,"params":params}).to_string();
                if msg.len() > 64 * 1024 {
                    return Err("Debugger command too large".into());
                }
                s.commands
                    .try_send(socket::Command { method, msg })
                    .map_err(|_| "Debugger busy or disconnected")?;
                return Ok(Value::Null);
            }
            ClearMaps => {
                s.maps = Default::default();
                return Ok(Value::Null);
            }
            _ => (s.events.clone(), s.maps.clone(), s.port),
        }
    };
    match request {
        Next => {
            let mut queue = events.lock().await;
            let mut batch = vec![queue.recv().await.ok_or("Metro disconnected")?];
            while batch.len() < 32 {
                if let Ok(v) = queue.try_recv() {
                    batch.push(v)
                } else {
                    break;
                }
            }
            Ok(Value::Array(batch))
        }
        Map { script, url } => {
            blocking(move || {
                let path = metro::local_path(&url, port, false)?;
                let raw = metro::get(port, &path, maps::LIMIT)?;
                maps.lock()
                    .map_err(|_| "Map unavailable")?
                    .insert(script, &raw)
            })
            .await
        }
        Source { script, index } => {
            blocking(move || {
                maps.lock()
                    .map_err(|_| "Map unavailable")?
                    .source(&script, index)
            })
            .await
        }
        Resolve { locations } => {
            blocking(move || {
                let maps = maps.lock().map_err(|_| "Map unavailable")?;
                Ok(Value::Array(
                    locations
                        .iter()
                        .take(100)
                        .map(|loc| maps.lookup(loc).unwrap_or(Value::Null))
                        .collect(),
                ))
            })
            .await
        }
        _ => unreachable!(),
    }
}
