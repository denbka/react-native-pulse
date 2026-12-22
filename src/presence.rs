use crate::capture::{Capture, Status};
use crate::model::{Session, Source};
use crate::store::{HistoryStatus, Store};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Devices {
    devices: HashMap<String, Device>,
    replaced: HashMap<String, Instant>,
}

#[derive(PartialEq, Eq)]
pub struct Revision {
    events: u64,
    recording: Option<(u64, bool)>,
}

impl Revision {
    pub fn matches(&self, requested: &str) -> bool {
        let (events, pending) = requested
            .split_once('/')
            .map_or((requested, None), |(events, rev)| (events, Some(rev)));
        events.parse().ok() == Some(self.events)
            && pending.is_none_or(|rev| {
                rev.parse::<u64>()
                    .is_ok_and(|v| self.recording == Some((v, true)))
            })
    }
}

struct Device {
    // The persistent profile already has an app column. Keep its device key
    // stable when qualifying the live connection with an application ID.
    device_key: String,
    session: Session,
    seen: Instant,
    timeout: Duration,
    connected: bool,
    capture: Option<Capture>,
    history: HistoryStatus,
}

impl Device {
    fn active(&self) -> bool {
        self.connected && self.seen.elapsed() < self.timeout
    }
}

impl Devices {
    // A reload replaces the connection for this app and device. An event
    // can advance history without authorizing a reply to the sender.
    pub fn touch(
        &mut self,
        session: &Session,
        alias: Option<&str>,
        status: Option<&Status>,
        fast: bool,
        history: HistoryStatus,
    ) -> bool {
        let now = Instant::now();
        self.replaced
            .retain(|_, t| t.elapsed() < Duration::from_secs(60));
        if self.replaced.contains_key(&session.id) {
            return false;
        }
        let source = match session.source {
            Source::Rn => "rn",
            Source::Android => "android",
            Source::Custom => "custom",
            Source::Demo => return false,
        };
        let device_key = match alias {
            Some(id) => format!("{source}:id:{id}"),
            None => format!("{source}:label:{}", session.device),
        };
        let app = status.and_then(Status::app);
        let timeout = Duration::from_secs(if fast { 7 } else { 15 });
        if let Some((existing, device)) = self
            .devices
            .iter_mut()
            .find(|(_, d)| d.session.id == session.id)
        {
            if device.session != *session {
                return false;
            }
            device.history = history;
            if let Some(capture) = &device.capture {
                if device_key != device.device_key || !status.is_some_and(|s| capture.accepts(s)) {
                    return false;
                }
            }
            // A first agent handshake may follow an externally posted event.
            if app.is_none() || device.capture.is_some() {
                device.seen = now;
                device.timeout = timeout;
                device.connected = true;
                return true;
            }
            let existing = existing.clone();
            self.devices.remove(&existing);
        }
        let key = match app {
            Some(app) => format!("app:{app}:{device_key}"),
            None => device_key.clone(),
        };
        if let Some(old) = self.devices.get(&key) {
            self.replaced.insert(old.session.id.clone(), now);
        }
        self.devices.insert(
            key,
            Device {
                device_key,
                session: session.clone(),
                seen: now,
                timeout,
                connected: true,
                capture: None,
                history,
            },
        );
        true
    }
    pub fn report_capture(&mut self, id: &str, status: Status, store: &Store, reply: &mut Value) {
        let Some(device) = self
            .devices
            .values_mut()
            .find(|d| d.session.id == id && d.session.source == Source::Rn && d.active())
        else {
            return;
        };
        match &mut device.capture {
            Some(capture) => capture.update(status, reply),
            None => {
                let capture = Capture::connect(
                    device.device_key.clone(),
                    device.session.device.clone(),
                    status,
                    store,
                );
                capture.initial_reply(reply);
                device.capture = Some(capture);
            }
        }
    }

    pub fn forget_profile(&mut self, app: &str, key: &str) {
        for device in self.devices.values_mut().filter(|d| d.device_key == key) {
            if let Some(capture) = &mut device.capture {
                capture.forget(app);
            }
        }
    }

    pub fn capture(&mut self, id: &str) -> Option<&mut Capture> {
        self.devices
            .values_mut()
            .find(|d| d.session.id == id && d.active())?
            .capture
            .as_mut()
    }

    pub fn disconnect(&mut self, id: &str) {
        for device in self.devices.values_mut().filter(|d| d.session.id == id) {
            device.connected = false;
            device.seen = Instant::now();
        }
    }
    pub fn remove(&mut self, id: &str) {
        self.devices.retain(|_, d| d.session.id != id);
    }
    pub fn revision(&self, id: &str) -> Option<Revision> {
        self.devices
            .values()
            .find(|d| d.session.id == id && d.active())
            .map(|d| Revision {
                events: d.history.revision,
                recording: d.capture.as_ref().map(Capture::progress),
            })
    }
    pub fn active(&self, id: &str) -> bool {
        self.devices
            .values()
            .any(|d| d.session.id == id && d.active())
    }
    pub fn list(&mut self) -> Value {
        self.devices
            .retain(|_, d| d.seen.elapsed() < Duration::from_secs(3600));
        let mut entries: Vec<_> = self.devices.iter().collect();
        entries.sort_by_key(|(key, d)| (!d.active(), *key));
        Value::Array(
            entries
                .into_iter()
                .map(|(key, d)| {
                    let s = &d.session;
                    let mut row = json!({
                        "key": key, "id": s.id, "device": s.device, "source": s.source, "build": s.build,
                        "active": d.active(), "created": d.history.created, "revision": d.history.revision,
                        "hasEvents": d.history.has_events
                    });
                    if let Some(capture) = &d.capture {
                        row["capture"] = capture.summary();
                    }
                    row
                })
                .collect(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn watches_follow_history_and_pending_recording_changes() {
        let pending = Revision {
            events: 3,
            recording: Some((7, true)),
        };
        let active = Revision {
            events: 3,
            recording: Some((7, false)),
        };
        assert!(pending.matches("3"));
        assert!(pending.matches("3/7"));
        assert!(active.matches("3"));
        assert!(!active.matches("3/7"));
        assert!(pending != active);
        for value in ["2/7", "3/6", "3/7/8", "3/", "invalid", "4"] {
            assert!(!pending.matches(value));
        }
    }

    #[test]
    fn reload_expiry_and_late_shutdown() {
        let mut devices = Devices::default();
        let mut session = Session {
            id: "old".into(),
            device: "Phone".into(),
            build: "dev".into(),
            source: Source::Rn,
        };
        let history = |created| HistoryStatus {
            created,
            revision: 1,
            has_events: true,
        };
        devices.touch(&session, None, None, true, history(4));
        session.id = "new".into();
        devices.touch(&session, None, None, true, history(5));
        devices.disconnect("old");
        assert!(devices.active("new"));
        assert!(!devices.active("old"));
        assert_eq!(devices.list().as_array().unwrap().len(), 1);
        devices.devices.values_mut().next().unwrap().seen -= Duration::from_secs(8);
        assert!(!devices.active("new"));
        devices.touch(&session, None, None, true, history(5));
        assert!(devices.active("new"));
    }
}
