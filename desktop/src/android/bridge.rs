//! Only the native process sees device serials. A temporary transport number
//! is useful for picking between two devices of the same model.
use serde::Deserialize;
use serde_json::{json, Value};

pub type Result<T> = std::result::Result<T, &'static str>;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Request {
    List {},
    Connect { revision: u64, transport: u32 },
}

struct Device {
    serial: String,
    model: String,
    transport: Option<u32>,
    status: &'static str,
}

fn devices(output: &str) -> Result<Vec<Device>> {
    let mut lines = output.lines();
    if lines.next().map(str::trim) != Some("List of devices attached") {
        return Err("unavailable");
    }
    let mut rows = Vec::new();
    for line in lines.filter(|s| !s.trim().is_empty()) {
        let mut fields = line.split_whitespace();
        let serial = fields.next().ok_or("unavailable")?.to_owned();
        let status = match fields.next() {
            Some("device") => "online",
            Some("unauthorized") => "unauthorized",
            Some("offline") => "offline",
            _ => "unavailable",
        };
        let mut transport = None;
        let mut model = None;
        for field in fields {
            if let Some(n) = field.strip_prefix("transport_id:") {
                transport = n.parse::<u32>().ok().filter(|n| *n > 0);
            }
            if let Some(s) = field
                .strip_prefix("model:")
                .filter(|s| !s.is_empty() && *s != serial)
            {
                model = Some(s.chars().take(64).collect::<String>().replace('_', " "));
            }
        }
        let status = if transport.is_none() && status == "online" {
            "unsupported"
        } else {
            status
        };
        if transport.is_some() && rows.iter().any(|d: &Device| d.transport == transport) {
            return Err("unavailable");
        }
        rows.push(Device {
            serial,
            model: model.unwrap_or_else(|| "Android".to_owned()),
            transport,
            status,
        });
    }
    Ok(rows)
}

fn route(output: &str, tcp: &str) -> &'static str {
    let mut status = "free";
    for line in output.lines().filter(|row| !row.trim().is_empty()) {
        // Platform tools may prepend a transport label such as host-18.
        let parts: Vec<_> = line.split_whitespace().collect();
        let (remote, local) = match parts.as_slice() {
            [remote, local] | [_, remote, local] => (*remote, *local),
            _ => return "unavailable",
        };
        if ![remote, local].iter().all(|s| {
            s.split_once(':')
                .is_some_and(|(kind, name)| !kind.is_empty() && !name.is_empty())
        }) {
            return "unavailable";
        }
        if remote == tcp {
            if status != "free" {
                return "unavailable";
            }
            status = if local == tcp { "ready" } else { "conflict" };
        }
    }
    status
}

#[derive(Default)]
pub struct Connections {
    revision: u64,
    rows: Vec<Device>,
}

impl Connections {
    pub fn reset(&mut self) {
        self.revision += 1;
        self.rows.clear();
    }

    pub fn run(
        &mut self,
        port: u16,
        request: Request,
        mut adb: impl FnMut(&[&str]) -> Result<String>,
    ) -> Result<Value> {
        let selected = match request {
            Request::List {} => None,
            Request::Connect {
                revision,
                transport,
            } => {
                let device = self
                    .rows
                    .iter()
                    .find(|row| {
                        self.revision == revision
                            && row.transport == Some(transport)
                            && row.status == "free"
                    })
                    .ok_or("stale")?;
                Some((device.serial.clone(), transport))
            }
        };
        self.reset();
        let tcp = format!("tcp:{port}");
        let mut rows = devices(&adb(&["devices", "-l"])?)?;
        if let Some((serial, t)) = &selected {
            if !rows.iter().any(|row| {
                &row.serial == serial && row.transport == Some(*t) && row.status == "online"
            }) {
                return Err("stale");
            }
        }
        for d in &mut rows {
            let Some(t) = d.transport.filter(|_| d.status == "online") else {
                continue;
            };
            let id = t.to_string();
            let list = ["-t", &id, "reverse", "--list"];
            d.status = match adb(&list) {
                Ok(raw) => route(&raw, &tcp),
                Err(_) => "unavailable",
            };
            if selected.as_ref().is_some_and(|(_, target)| *target == t) && d.status == "free" {
                // A competing reverse between the check and this call must win.
                // Always re-read the mapping, even if the command failed.
                let _ = adb(&["-t", &id, "reverse", "--no-rebind", &tcp, &tcp]);
                d.status = match adb(&list).map(|s| route(&s, &tcp)) {
                    Ok("ready") => "ready",
                    Ok("conflict") => "conflict",
                    _ => "unverified",
                }
            }
        }
        self.rows = rows;
        let items: Vec<_> = self
            .rows
            .iter()
            .map(|d| {
                json!({
                    "model":d.model,"transport":d.transport,"status":d.status
                })
            })
            .collect();
        Ok(json!({"port":port,"revision":self.revision,"devices":items}))
    }
}
