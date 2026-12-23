//! One outstanding request from the native inspector. No read endpoint, cache,
//! database record or history. Results are delivered directly to the waiting window.
use crate::model::valid_id;
use serde::{Deserialize, Serialize};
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

/// Address of one branch or the next page, scoped to a single live request.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PreviewTarget {
    pub source: String,
    #[serde(default)]
    pub path: Vec<String>,
    #[serde(default)]
    pub offset: u32,
    #[serde(
        rename = "keyFilter",
        default,
        skip_serializing_if = "String::is_empty"
    )]
    pub key_filter: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub listing: Option<u64>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub format: String,
}

impl PreviewTarget {
    fn valid(&self, area: &str) -> bool {
        let selected = match self.listing {
            None => true,
            Some(ticket) => {
                ticket > 0
                    && matches!(area, "keychain" | "keystore")
                    && self.path.len() == 1
                    && self.key_filter.is_empty()
            }
        };
        let formatted = self.format.is_empty()
            || (area == "storage"
                && (self.format == "json"
                    || (self.path.len() <= 1
                        && matches!(
                            self.format.as_str(),
                            "raw" | "string" | "number" | "boolean" | "bytes"
                        ))));
        selected
            && formatted
            && self.key_filter.encode_utf16().count() <= 256
            && self.path.len() <= 128
            && self.source.len() + self.path.iter().map(String::len).sum::<usize>() <= 16 * 1024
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
    target: Option<PreviewTarget>,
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
        self.read_targeted(id, area, expanded, None)
    }
    pub fn read_targeted(
        &self,
        id: String,
        area: String,
        expanded: Vec<Vec<String>>,
        target: Option<PreviewTarget>,
    ) -> Result<Value, String> {
        if !valid_id(&id)
            || target
                .as_ref()
                .is_some_and(|t| !t.valid(&area) || !expanded.is_empty())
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
                target,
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
        if let Some(target) = &req.target {
            if protocol != Protocol::Full {
                let _ = req.reply.try_send(json!({"stores":[],"legacy":true}));
                slot.request = None;
                return;
            }
            message["target"] = json!(target);
        } else if protocol == Protocol::Branches {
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
        targeted(bridge, area, expanded, None)
    }
    fn targeted(
        bridge: &Preview,
        area: &'static str,
        expanded: Vec<Vec<String>>,
        target: Option<PreviewTarget>,
    ) -> std::thread::JoinHandle<Result<Value, String>> {
        let other = bridge.clone();
        let worker = std::thread::spawn(move || {
            other.read_targeted("phone".into(), area.into(), expanded, target)
        });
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
    fn branch_location_is_bounded_and_only_sent_to_one_matching_full_reader() {
        let bridge = Preview::default();
        let target = PreviewTarget {
            source: "Redux".into(),
            path: vec!["a.b".into(), "項目".into()],
            offset: 1024,
            key_filter: String::new(),
            listing: None,
            format: String::new(),
        };
        let worker = targeted(&bridge, "state", vec![], Some(target.clone()));
        let mut heartbeat = json!({});
        bridge.attach("unrelated", Protocol::Full, &mut heartbeat);
        assert_eq!(heartbeat, json!({}));
        bridge.attach("phone", Protocol::Full, &mut heartbeat);
        assert_eq!(heartbeat["preview"]["target"], json!(target));
        let mut duplicate = json!({});
        bridge.attach("phone", Protocol::Full, &mut duplicate);
        assert_eq!(duplicate, json!({}));
        bridge.cancel();
        assert!(worker.join().unwrap().is_err());
        let worker = targeted(&bridge, "storage", vec![], Some(target.clone()));
        bridge.attach("phone", Protocol::Branches, &mut duplicate);
        assert_eq!(duplicate, json!({}));
        assert_eq!(worker.join().unwrap().unwrap()["legacy"], true);
        for path in [vec![String::new(); 129], vec!["s".repeat(16384)]] {
            let invalid = PreviewTarget {
                path,
                ..target.clone()
            };
            let result =
                bridge.read_targeted("phone".into(), "state".into(), vec![], Some(invalid));
            assert_eq!(result.unwrap_err(), "Invalid preview");
        }
        assert!(serde_json::from_value::<PreviewTarget>(
            json!({"source":"Preferences","offset":-1})
        )
        .is_err());
    }

    #[test]
    fn storage_key_filter_stays_on_the_live_ticket() {
        let target: PreviewTarget =
            serde_json::from_value(json!({"source":"Preferences","keyFilter":"tag.λ"})).unwrap();
        let bridge = Preview::default();
        let worker = targeted(&bridge, "storage", vec![], Some(target));
        let mut event = json!({});
        bridge.attach("phone", Protocol::Full, &mut event);
        assert_eq!(event["preview"]["target"]["keyFilter"], "tag.λ");
        bridge.cancel();
        assert!(worker.join().unwrap().is_err());
        assert!(!serde_json::from_value::<PreviewTarget>(
            json!({"source":"Test","keyFilter":"🪐".repeat(129)})
        )
        .unwrap()
        .valid("storage"));
    }

    #[test]
    fn read_formats_are_scoped_to_persisted_keys_and_their_list() {
        for format in ["raw", "string", "number", "boolean", "bytes"] {
            let target: PreviewTarget = serde_json::from_value(
                json!({"source":"Preferences","path":["entry.1"],"format":format}),
            )
            .unwrap();
            assert!(target.valid("storage"));
            assert!(!target.valid("keychain"));
            assert!(!target.valid("keystore"));
            assert!(!target.valid("state"));
            let group = PreviewTarget {
                path: vec![],
                key_filter: "price.".into(),
                ..target.clone()
            };
            assert!(group.valid("storage"));
            assert!(!group.valid("keychain"));
            assert!(!group.valid("keystore"));
            assert!(!group.valid("state"));
            assert!(!PreviewTarget {
                path: vec!["entry".into(), "nested".into()],
                ..target.clone()
            }
            .valid("storage"));
            assert!(!PreviewTarget {
                listing: Some(1),
                ..target.clone()
            }
            .valid("storage"));
            assert_eq!(serde_json::to_value(target).unwrap()["format"], format);
        }
        let other: PreviewTarget = serde_json::from_value(
            json!({"source":"Preferences","path":["entry.1"],"format":"other"}),
        )
        .unwrap();
        assert!(!other.valid("storage"));
    }

    #[test]
    fn decoded_json_paths_are_scoped_to_ordinary_storage() {
        let target: PreviewTarget = serde_json::from_value(
            json!({"source":"Preferences","path":["entry.1","items","25"],"format":"json"}),
        )
        .unwrap();
        assert!(target.valid("storage"));
        for area in ["state", "keychain", "keystore"] {
            assert!(!target.valid(area));
        }
    }

    #[test]
    fn protected_selection_is_scoped_to_one_key_and_the_current_request() {
        let bridge = Preview::default();
        let target: PreviewTarget =
            serde_json::from_value(json!({"source":"Demo","listing":27,"path":["entry.1"]}))
                .unwrap();
        assert!(target.valid("keystore"));
        assert!(!target.valid("state"));
        assert!(!target.valid("storage"));
        for path in [vec![], vec!["one".into(), "two".into()]] {
            let other = PreviewTarget {
                path,
                ..target.clone()
            };
            assert!(!other.valid("keychain"));
        }
        let worker = targeted(&bridge, "keychain", vec![], Some(target));
        let mut event = json!({});
        bridge.attach("phone", Protocol::Full, &mut event);
        assert_eq!(event["preview"]["target"]["listing"], 27);
        let ticket = event["preview"]["ticket"].as_u64().unwrap();
        bridge.cancel();
        assert!(!bridge.deliver(
            Protocol::Full,
            Reply {
                id: "phone".into(),
                ticket,
                data: json!("ignored")
            }
        ));
        assert!(worker.join().unwrap().is_err());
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
