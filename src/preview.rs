//! One outstanding request from the native inspector. No read endpoint, cache,
//! database record or history. Results are delivered directly to the waiting window.
use crate::model::valid_id;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

// Live trees have their own budget, independent of recorded event batches.
pub(crate) const MAX_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Protocol {
    Branches,
    Full,
}

impl Protocol {
    pub fn parse(header: Option<&str>) -> Option<Self> {
        match header {
            Some("1") => Some(Self::Branches),
            Some("2") => Some(Self::Full),
            _ => None,
        }
    }
}

#[derive(Clone, Default)]
pub struct Preview(Arc<Mutex<Slot>>);

#[derive(Default)]
struct Slot {
    serial: u64,
    request: Option<Request>,
}
struct Request {
    id: String,
    area: String,
    expanded: Vec<Vec<String>>,
    sent: Option<Protocol>,
    reply: mpsc::SyncSender<Value>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Reply {
    pub id: String,
    ticket: u64,
    data: Value,
}
impl Preview {
    pub fn cancel(&self) {
        self.0.lock().unwrap().request = None;
    }
    // Called on a blocking worker, never on the collector thread.
    pub fn read(&self, id: String, area: String) -> Result<Value, String> {
        self.read_expanded(id, area, Vec::new())
    }
    pub fn read_expanded(
        &self,
        id: String,
        area: String,
        expanded: Vec<Vec<String>>,
    ) -> Result<Value, String> {
        if !valid_id(&id)
            || !matches!(area.as_str(), "state" | "storage" | "keychain" | "keystore")
            || expanded.len() > 64
            || expanded
                .iter()
                .any(|path| path.len() > 16 || path.iter().any(|key| key.len() > 512))
        {
            return Err("Invalid preview".into());
        }
        let (reply, rx) = mpsc::sync_channel(1);
        let ticket = {
            let mut slot = self.0.lock().unwrap();
            slot.serial += 1;
            slot.request = Some(Request {
                id,
                area,
                expanded,
                sent: None,
                reply,
            });
            slot.serial
        };
        let result = rx.recv_timeout(Duration::from_secs(7));
        let mut slot = self.0.lock().unwrap();
        if slot.serial == ticket {
            slot.request = None;
        }
        result.map_err(|_| "Preview unavailable".to_string())
    }
    pub(crate) fn attach(&self, id: &str, protocol: Protocol, body: &mut Value) {
        let mut slot = self.0.lock().unwrap();
        let ticket = slot.serial;
        let Some(req) = slot
            .request
            .as_mut()
            .filter(|r| r.id == id && r.sent.is_none())
        else {
            return;
        };
        let mut message = json!({"ticket":ticket,"area":req.area});
        if protocol == Protocol::Branches {
            // v1 secure readers required a separate user opt-in. Never run
            // those callbacks automatically when a tab opens or refreshes.
            if matches!(req.area.as_str(), "keychain" | "keystore") {
                let _ = req
                    .reply
                    .try_send(json!({"stores":[],"off":true,"legacy":true}));
                slot.request = None;
                return;
            }
            message["expanded"] = json!(req.expanded);
        }
        req.sent = Some(protocol);
        body["preview"] = message;
    }
    pub(crate) fn deliver(&self, protocol: Protocol, mut reply: Reply) -> bool {
        let mut slot = self.0.lock().unwrap();
        if slot.serial != reply.ticket
            || !slot
                .request
                .as_ref()
                .is_some_and(|r| r.id == reply.id && r.sent == Some(protocol))
        {
            return false;
        }
        if protocol == Protocol::Branches && reply.data.is_object() {
            reply.data["legacy"] = json!(true);
        }
        slot.request
            .take()
            .unwrap()
            .reply
            .try_send(reply.data)
            .is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pending(
        bridge: &Preview,
        area: &'static str,
        expanded: Vec<Vec<String>>,
    ) -> std::thread::JoinHandle<Result<Value, String>> {
        let other = bridge.clone();
        let worker =
            std::thread::spawn(move || other.read_expanded("phone".into(), area.into(), expanded));
        for _ in 0..200 {
            if bridge.0.lock().unwrap().request.is_some() {
                return worker;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        panic!("no pending preview");
    }

    #[test]
    fn only_a_matching_window_can_receive_one_reply() {
        let bridge = Preview::default();
        let worker = pending(&bridge, "state", vec![]);
        let answer = |id: &str, ticket| Reply {
            id: id.into(),
            ticket,
            data: json!("transient"),
        };
        let mut event = json!({});
        bridge.attach("other", Protocol::Full, &mut event);
        assert!(event.get("preview").is_none());
        assert!(!bridge.deliver(Protocol::Full, answer("phone", 1)));
        bridge.attach("phone", Protocol::Full, &mut event);
        assert_eq!(event["preview"]["area"], "state");
        assert!(event["preview"].get("expanded").is_none());
        assert!(!bridge.deliver(Protocol::Branches, answer("phone", 1)));
        assert!(!bridge.deliver(Protocol::Full, answer("phone", 2)));
        assert!(!bridge.deliver(Protocol::Full, answer("other", 1)));
        assert!(bridge.deliver(Protocol::Full, answer("phone", 1)));
        assert_eq!(worker.join().unwrap().unwrap(), "transient");
        assert!(!bridge.deliver(Protocol::Full, answer("phone", 1)));
    }

    #[test]
    fn legacy_paths_are_sent_once_and_only_to_the_requesting_session() {
        let bridge = Preview::default();
        let paths = vec![vec!["Redux".into(), "items".into()]];
        let worker = pending(&bridge, "state", paths);
        let mut event = json!({});
        bridge.attach("other", Protocol::Branches, &mut event);
        assert_eq!(event, json!({}));
        bridge.attach("phone", Protocol::Branches, &mut event);
        assert_eq!(
            event["preview"],
            json!({"ticket":1,"area":"state","expanded":[["Redux","items"]]})
        );
        let mut next = json!({});
        bridge.attach("phone", Protocol::Full, &mut next);
        assert_eq!(next, json!({}));
        let reply = || Reply {
            id: "phone".into(),
            ticket: 1,
            data: json!({"stores":[],"off":true}),
        };
        assert!(!bridge.deliver(Protocol::Full, reply()));
        assert!(bridge.deliver(Protocol::Branches, reply()));
        assert_eq!(
            worker.join().unwrap().unwrap(),
            json!({"stores":[],"off":true,"legacy":true})
        );
    }

    #[test]
    fn legacy_secure_callbacks_are_never_polled() {
        let bridge = Preview::default();
        for area in ["keychain", "keystore"] {
            let worker = pending(&bridge, area, vec![]);
            let mut heartbeat = json!({});
            bridge.attach("phone", Protocol::Branches, &mut heartbeat);
            assert_eq!(heartbeat, json!({}));
            assert_eq!(
                worker.join().unwrap().unwrap(),
                json!({"stores":[],"off":true,"legacy":true})
            );
        }
    }
}
