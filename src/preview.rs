//! One outstanding request from the native inspector. No read endpoint, cache,
//! database record or history. Results are delivered directly to the waiting window.
use crate::model::valid_id;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

#[derive(Clone, Default)]
pub struct Preview(Arc<Mutex<Slot>>);

#[derive(Default)]
struct Slot {
    serial: u64,
    request: Option<Request>,
}
struct Request {
    id: String,
    message: Option<Value>,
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
    pub fn read(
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
                .any(|path| path.len() > 16 || path.iter().any(|k| k.len() > 512))
            || expanded.iter().flatten().map(String::len).sum::<usize>() > 16384
        {
            return Err("Invalid preview".into());
        }
        let (reply, rx) = mpsc::sync_channel(1);
        let ticket = {
            let mut slot = self.0.lock().unwrap();
            slot.serial += 1;
            let ticket = slot.serial;
            let message = Some(json!({"ticket":ticket,"area":area,"expanded":expanded}));
            slot.request = Some(Request { id, message, reply });
            ticket
        };
        let result = rx.recv_timeout(Duration::from_secs(7));
        let mut slot = self.0.lock().unwrap();
        if slot.serial == ticket {
            slot.request = None;
        }
        result.map_err(|_| "Preview unavailable".to_string())
    }
    pub(crate) fn attach(&self, id: &str, body: &mut Value) {
        let mut slot = self.0.lock().unwrap();
        if let Some(req) = slot.request.as_mut().filter(|r| r.id == id) {
            if let Some(message) = req.message.take() {
                body["preview"] = message;
            }
        }
    }
    pub(crate) fn deliver(&self, reply: Reply) -> bool {
        let mut slot = self.0.lock().unwrap();
        if slot.serial != reply.ticket
            || !slot
                .request
                .as_ref()
                .is_some_and(|r| r.id == reply.id && r.message.is_none())
        {
            return false;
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
    #[test]
    fn only_a_matching_window_can_receive_one_reply() {
        let bridge = Preview::default();
        let other = bridge.clone();
        let worker = std::thread::spawn(move || other.read("phone".into(), "state".into(), vec![]));
        for _ in 0..200 {
            if bridge.0.lock().unwrap().request.is_some() {
                break;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        let answer = |id: &str, ticket| Reply {
            id: id.into(),
            ticket,
            data: json!("transient"),
        };
        let mut event = json!({});
        bridge.attach("other", &mut event);
        assert!(event.get("preview").is_none());
        assert!(!bridge.deliver(answer("phone", 1)));
        bridge.attach("phone", &mut event);
        assert_eq!(event["preview"]["area"], "state");
        assert!(!bridge.deliver(answer("phone", 2)));
        assert!(!bridge.deliver(answer("other", 1)));
        assert!(bridge.deliver(answer("phone", 1)));
        assert_eq!(worker.join().unwrap().unwrap(), "transient");
        assert!(!bridge.deliver(answer("phone", 1)));
    }
}
