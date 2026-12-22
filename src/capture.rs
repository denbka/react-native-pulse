//! Settings travel in existing replies. Only a matching live RN agent can
//! acknowledge a change. Saved preferences are separate from recording data.
use crate::store::{now, Result, Store};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU64, Ordering};

pub const MAX_BYTES: u64 = 24 * 1024;

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
enum Flag {
    Network,
    HttpOnly,
    Errors,
    Samples,
    Memory,
    StateHistory,
    StorageHistory,
    LiveState,
    LiveStorage,
    SecureStorage,
    Renders,
    Thread,
    Bodies,
    StateValues,
    Sockets,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Light,
    Inspect,
    Profile,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Profile {
    mode: Mode,
    enabled: Vec<Flag>,
    components: Vec<String>,
    exclude_urls: Vec<String>,
    state_paths: Vec<String>,
}

fn distinct(flags: &[Flag]) -> bool {
    flags.len() <= 15
        && flags
            .iter()
            .enumerate()
            .all(|(i, f)| !flags[..i].contains(f))
}

impl Profile {
    fn valid(&self) -> bool {
        distinct(&self.enabled)
            && [&self.components, &self.exclude_urls, &self.state_paths]
                .iter()
                .all(|items| {
                    items.len() <= 32
                        && items.iter().all(|item| {
                            !item.is_empty()
                                && item.trim() == item
                                && !item.contains(',')
                                && item.encode_utf16().count() <= 160
                                && !item.chars().any(|c| c.is_ascii_control())
                        })
                })
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Status {
    v: u8,
    app: Option<String>,
    applied: u64,
    mode: Mode,
    enabled: Vec<Flag>,
    locked: Vec<Flag>,
    missing: Vec<Flag>,
    mocks: bool,
}

impl Status {
    pub fn app(&self) -> Option<&str> {
        self.app.as_deref()
    }

    pub fn parse(header: &str) -> Option<Self> {
        if header.len() > 1024 {
            return None;
        }
        let status: Self = serde_json::from_str(header).ok()?;
        if status.v != 1
            || !distinct(&status.enabled)
            || !distinct(&status.locked)
            || !distinct(&status.missing)
            || status.app.as_ref().is_some_and(|id| {
                id.is_empty()
                    || id.len() > 160
                    || !id
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_'))
            })
        {
            return None;
        }
        Some(status)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    pub revision: u64,
    pub remember: bool,
    pub profile: Profile,
}

impl Change {
    pub fn parse(raw: &[u8]) -> Option<Self> {
        let change: Self = serde_json::from_slice(raw).ok()?;
        change.profile.valid().then_some(change)
    }
}

pub struct Capture {
    key: String,
    device: String,
    status: Status,
    revision: u64,
    profile: Option<Profile>,
    remember: bool,
}

// Zero selects app defaults. Use a fresh non-zero value even on reset, so two
// windows editing the same session cannot silently overwrite one another.
fn revision() -> u64 {
    static LAST: AtomicU64 = AtomicU64::new(0);
    LAST.fetch_max(now(), Ordering::Relaxed);
    LAST.fetch_add(1, Ordering::Relaxed) + 1
}

impl Capture {
    pub fn connect(key: String, device: String, status: Status, store: &Store) -> Self {
        let profile = status
            .app
            .as_ref()
            .and_then(|app| store.capture_profile(app, &key).ok().flatten())
            .and_then(|raw| serde_json::from_str::<Profile>(&raw).ok())
            .filter(Profile::valid);
        let remember = profile.is_some();
        Self {
            key,
            device,
            status,
            profile,
            remember,
            revision: if remember { revision() } else { 0 },
        }
    }

    pub fn accepts(&self, status: &Status) -> bool {
        self.status.app == status.app
    }

    pub fn update(&mut self, status: Status, reply: &mut Value) {
        // A disconnected agent reverts to its defaults. Resend the profile
        // even if an earlier batch already acknowledged it. Late batches
        // must not roll the desktop's confirmed status back.
        self.attach(status.applied, reply);
        if self.status.applied != self.revision || status.applied == self.revision {
            self.status = status;
        }
    }

    pub fn initial_reply(&self, reply: &mut Value) {
        self.attach(self.status.applied, reply);
    }

    fn attach(&self, applied: u64, reply: &mut Value) {
        if applied != self.revision {
            reply["capture"] = json!({"revision": self.revision, "profile": self.profile});
        }
    }

    pub fn progress(&self) -> (u64, bool) {
        (self.revision, self.status.applied != self.revision)
    }

    pub fn summary(&self) -> Value {
        let (revision, pending) = self.progress();
        json!({"app":self.status.app,"revision":revision,"pending":pending,
               "mode":self.status.mode,"enabled":self.status.enabled,"missing":self.status.missing,
               "locked":self.status.locked,"mocks":self.status.mocks})
    }

    pub fn details(&self) -> Value {
        json!({"revision":self.revision,"profile":self.profile,"remember":self.remember,"status":self.status})
    }

    pub fn forget(&mut self, app: &str) {
        if self.remember && self.status.app() == Some(app) {
            self.remember = false;
            self.profile = None;
            self.revision = revision();
        }
    }

    pub fn change(&mut self, store: &Store, expected: u64, change: Option<Change>) -> Result<bool> {
        if expected != self.revision {
            return Ok(false);
        }
        let remember = change.as_ref().is_some_and(|c| c.remember);
        let profile = change.map(|c| c.profile);
        let next = revision();
        if remember || self.remember {
            let Some(app) = &self.status.app else {
                return Ok(false);
            };
            let saved = remember.then(|| {
                json!({"profile":profile, "device":self.device, "revision":next}).to_string()
            });
            store.set_capture_profile(app, &self.key, saved.as_deref())?;
        }
        self.revision = next;
        self.profile = profile;
        self.remember = remember;
        Ok(true)
    }
}
