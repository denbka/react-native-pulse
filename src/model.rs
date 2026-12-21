use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Session {
    pub id: String,
    pub build: String,
    pub device: String,
    pub source: Source,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Rn,
    Android,
    Custom,
    Demo,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Batch {
    pub session: Session,
    pub events: Vec<Event>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Event {
    pub at: u64,
    #[serde(flatten)]
    pub data: Data,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Mount,
    Update,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
pub enum Data {
    Startup {
        ms: f64,
        kind: String,
    },
    Sample {
        memory: Option<f64>,
        fps: Option<f64>,
    },
    Screen {
        name: String,
        ms: f64,
    },
    Render {
        name: String,
        instance: u64,
        commit: u64,
        phase: Phase,
        ms: Option<f64>,
        reasons: Vec<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        detail: Option<RenderDetail>,
    },
    Metric {
        plugin: String,
        name: String,
        unit: String,
        value: f64,
    },
    Network {
        method: String,
        url: String,
        status: u16,
        ms: f64,
        request: Value,
        response: Value,
    },
    State {
        plugin: String,
        name: String,
        changes: Value,
    },
    Keychain {
        source: String,
        rows: Vec<Metadata>,
        count: u32,
        available: bool,
    },
    Keystore {
        source: String,
        rows: Vec<Metadata>,
        count: u32,
        available: bool,
    },
    Storage {
        area: Option<String>,
        name: String,
        operation: String,
        key: Option<String>,
        ms: f64,
        ok: bool,
        size: Option<u64>,
        value: Value,
    },
    Socket {
        url: String,
        direction: String,
        body: Value,
    },
    Error {
        name: String,
        message: String,
        stack: Option<String>,
    },
    Dropped {
        count: u32,
    },
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RenderDetail {
    pub parent: Option<String>,
    pub self_ms: Option<f64>,
    pub refs: Vec<String>,
}

fn label(s: &str) -> bool {
    !s.trim().is_empty() && s.len() <= 256 && !s.chars().any(char::is_control)
}
pub fn valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 96
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}

impl Session {
    pub fn valid(&self) -> bool {
        valid_id(&self.id) && label(&self.build) && label(&self.device)
    }
}

impl Data {
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Startup { .. } => "startup",
            Self::Sample { .. } => "sample",
            Self::Screen { .. } => "screen",
            Self::Render { .. } => "render",
            Self::Metric { .. } => "metric",
            Self::Network { .. } => "network",
            Self::State { .. } => "state",
            Self::Keychain { .. } => "keychain",
            Self::Keystore { .. } => "keystore",
            Self::Storage { .. } => "storage",
            Self::Socket { .. } => "socket",
            Self::Error { .. } => "error",
            Self::Dropped { .. } => "dropped",
        }
    }

    pub fn valid(&self) -> bool {
        let dur = |x: f64| (0.0..=1e10).contains(&x);
        match self {
            Self::Startup { ms, kind } => dur(*ms) && label(kind),
            Self::Sample { memory, fps } => {
                (memory.is_some() || fps.is_some())
                    && memory.is_none_or(dur)
                    && fps.is_none_or(|x| (0.0..=1000.).contains(&x))
            }
            Self::Screen { name, ms } => label(name) && dur(*ms),
            Self::Render {
                name,
                ms,
                reasons,
                detail,
                ..
            } => {
                label(name)
                    && ms.is_none_or(dur)
                    && detail.as_ref().is_none_or(|d| {
                        d.self_ms.is_none_or(dur)
                            && d.parent.as_deref().is_none_or(label)
                            && d.refs.len() <= 12
                            && d.refs.iter().all(|s| label(s))
                    })
                    && reasons.len() <= 16
                    && reasons.iter().all(|r| label(r))
            }
            Self::Metric {
                plugin,
                name,
                unit,
                value,
            } => label(plugin) && label(name) && unit.len() <= 32 && value.abs() <= 1e20,
            Self::Network {
                method,
                url,
                status,
                ms,
                ..
            } => label(method) && url.len() <= 8192 && *status <= 999 && dur(*ms),
            Self::State { plugin, name, .. } => label(plugin) && label(name),
            Self::Keychain {
                source,
                rows,
                count,
                ..
            }
            | Self::Keystore {
                source,
                rows,
                count,
                ..
            } => {
                label(source)
                    && rows.len() <= 100
                    && rows.len() <= *count as usize
                    && rows.iter().all(|r| {
                        label(&r.name)
                            && label(&r.kind)
                            && r.algorithm.as_deref().is_none_or(label)
                            && r.protection.as_deref().is_none_or(label)
                    })
            }
            Self::Storage {
                area,
                name,
                operation,
                ms,
                key,
                size,
                value,
                ..
            } => {
                area.as_deref().is_none_or(|a| {
                    a == "storage"
                        || (matches!(a, "keychain" | "keystore")
                            && size.is_none()
                            && value.is_null())
                }) && label(name)
                    && label(operation)
                    && dur(*ms)
                    && key.as_ref().is_none_or(|v| v.len() <= 1024)
            }
            Self::Socket { url, direction, .. } => {
                url.len() <= 8192 && matches!(direction.as_str(), "open" | "close" | "in" | "out")
            }
            Self::Error { name, .. } => label(name),
            Self::Dropped { count } => *count > 0,
        }
    }
}

#[derive(Default, Serialize)]
pub struct Summary {
    pub evicted: u64,
    pub startup: Option<f64>,
    pub startup_kind: Option<String>,
    pub memory: Option<f64>,
    pub fps: Option<f64>,
    pub screen: Option<f64>,
    pub duration: u64,
    pub dropped: u64,
    pub counts: BTreeMap<String, u64>,
    pub samples: Vec<[Option<f64>; 3]>,
    pub screens: BTreeMap<String, Stats>,
    pub renders: BTreeMap<String, Component>,
    pub metrics: Vec<Metric>,
}

#[derive(Default, Serialize)]
pub struct Component {
    pub mounts: usize,
    pub updates: usize,
    pub timing: Stats,
    pub reasons: BTreeMap<String, u64>,
}
#[derive(Default, Serialize)]
pub struct Stats {
    pub count: usize,
    pub mean: Option<f64>,
    pub p95: Option<f64>,
    pub total: Option<f64>,
}

#[derive(Serialize)]
pub struct Metric {
    pub plugin: String,
    pub name: String,
    pub unit: String,
    pub stats: Stats,
}

fn stats(mut values: Vec<f64>) -> Stats {
    let count = values.len();
    if count == 0 {
        return Stats::default();
    }
    let sum = values.iter().sum::<f64>();
    values.sort_unstable_by(f64::total_cmp);
    Stats {
        count,
        mean: Some(sum / count as f64),
        p95: Some(values[(count * 95).div_ceil(100) - 1]),
        total: Some(sum),
    }
}

pub fn summarize(events: impl Iterator<Item = Event>) -> Summary {
    let mut s = Summary::default();
    let mut screens = BTreeMap::<_, Vec<_>>::new();
    let mut times = BTreeMap::<_, Vec<_>>::new();
    let mut metrics = BTreeMap::<_, Vec<_>>::new();
    let (mut mem, mut frames, mut openings) = (vec![], vec![], vec![]);
    for Event { at, data } in events {
        s.duration = s.duration.max(at);
        match data {
            Data::Startup { ms, kind } => {
                s.startup = Some(ms);
                s.startup_kind = Some(kind);
            }
            Data::Sample { memory, fps } => {
                mem.extend(memory);
                frames.extend(fps);
                s.samples.push([Some(at as f64), memory, fps]);
            }
            Data::Screen { name, ms } => {
                screens.entry(name).or_default().push(ms);
                openings.push(ms);
            }
            Data::Render {
                name,
                phase,
                ms,
                reasons,
                ..
            } => {
                let component = s.renders.entry(name.clone()).or_default();
                if phase == Phase::Mount {
                    component.mounts += 1;
                } else {
                    component.updates += 1;
                    for reason in reasons {
                        *component.reasons.entry(reason).or_default() += 1;
                    }
                    times.entry(name).or_default().extend(ms);
                }
            }
            Data::Metric {
                plugin,
                name,
                unit,
                value,
            } => metrics.entry((plugin, name, unit)).or_default().push(value),
            Data::Dropped { count } => s.dropped += u64::from(count),
            _ => {}
        }
    }
    s.samples.sort_by(|a, b| a[0].partial_cmp(&b[0]).unwrap());
    s.memory = stats(mem).mean;
    s.fps = stats(frames).mean;
    s.screen = stats(openings).mean;
    for (name, values) in screens {
        s.screens.insert(name, stats(values));
    }
    for (name, values) in times {
        s.renders.entry(name).or_default().timing = stats(values);
    }
    for ((plugin, name, unit), values) in metrics {
        s.metrics.push(Metric {
            plugin,
            name,
            unit,
            stats: stats(values),
        });
    }
    s
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Metadata {
    pub name: String,
    pub kind: String,
    pub protection: Option<String>,
    pub algorithm: Option<String>,
    pub bits: Option<u32>,
    pub auth: Option<bool>,
}
