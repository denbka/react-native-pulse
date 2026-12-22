use crate::capture::{Capture, Status};
use crate::model::{Session, Source};
use crate::store::Store;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Devices {
    devices: HashMap<String, Device>,
    replaced: HashMap<String, Instant>,
}

struct Device {
    session: Session,
    seen: Instant,
    timeout: Duration,
    connected: bool,
    capture: Option<Capture>,
    created: u64,
    revision: u64,
}

impl Device {
    fn active(&self) -> bool {
        self.connected && self.seen.elapsed() < self.timeout
    }
}

impl Devices {
    // Device identity lives only in this process. A reload replaces the recording,
    // while a late stop from the previous runtime cannot disconnect the new one.
    pub fn touch(
        &mut self,
        session: &Session,
        alias: Option<&str>,
        fast: bool,
        recording: Option<(u64, u64)>,
    ) {
        let now = Instant::now();
        self.replaced
            .retain(|_, t| t.elapsed() < Duration::from_secs(60));
        if self.replaced.contains_key(&session.id) {
            return;
        }
        let source = match session.source {
            Source::Rn => "rn",
            Source::Android => "android",
            Source::Custom => "custom",
            Source::Demo => return,
        };
        let key = match alias {
            Some(id) => format!("{source}:id:{id}"),
            None => format!("{source}:label:{}", session.device),
        };
        let key = self
            .devices
            .iter()
            .find(|(_, d)| d.session.id == session.id)
            .map(|(key, _)| key.clone())
            .unwrap_or(key);
        if let Some(old) = self.devices.get(&key) {
            if old.session.id != session.id {
                self.replaced.insert(old.session.id.clone(), now);
            }
        }
        let (created, revision) = recording.unwrap_or_default();
        let timeout = Duration::from_secs(if fast { 7 } else { 15 });
        let capture = self
            .devices
            .get_mut(&key)
            .filter(|device| device.session == *session)
            .and_then(|device| device.capture.take());
        self.devices.insert(
            key,
            Device {
                session: session.clone(),
                seen: now,
                timeout,
                connected: true,
                capture,
                created,
                revision,
            },
        );
    }
    pub fn report_capture(&mut self, id: &str, status: Status, store: &Store, reply: &mut Value) {
        let Some((key, device)) = self
            .devices
            .iter_mut()
            .find(|(_, d)| d.session.id == id && d.session.source == Source::Rn && d.active())
        else {
            return;
        };
        match &mut device.capture {
            Some(capture) => capture.update(status, reply),
            None => {
                let capture = Capture::connect(key.clone(), status, store);
                capture.initial_reply(reply);
                device.capture = Some(capture);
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
    pub fn unchanged(&self, id: &str, revision: u64) -> bool {
        self.devices
            .values()
            .any(|d| d.session.id == id && d.revision == revision && d.active())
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
                    let mut row = json!({"key":key,"id":s.id,"device":s.device,"source":s.source,"build":s.build,
             "active":d.active(),"created":d.created,"revision":d.revision});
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
    fn reload_expiry_and_late_shutdown() {
        let mut devices = Devices::default();
        let mut session = Session {
            id: "old".into(),
            device: "Phone".into(),
            build: "dev".into(),
            source: Source::Rn,
        };
        devices.touch(&session, None, true, Some((4, 1)));
        session.id = "new".into();
        devices.touch(&session, None, true, Some((5, 1)));
        devices.disconnect("old");
        assert!(devices.active("new"));
        assert!(!devices.active("old"));
        assert_eq!(devices.list().as_array().unwrap().len(), 1);
        devices.devices.values_mut().next().unwrap().seen -= Duration::from_secs(8);
        assert!(!devices.active("new"));
        devices.touch(&session, None, true, Some((5, 1)));
        assert!(devices.active("new"));
    }
}
