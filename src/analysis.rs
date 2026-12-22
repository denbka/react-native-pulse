use crate::{
    model::{Data, Event, Phase},
    store::{Result, Store},
};
use serde_json::{json, Value};
use std::collections::{BTreeMap, VecDeque};

#[derive(Default)]
struct Burst {
    recent: VecDeque<u64>,
    peak: usize,
    end: u64,
}
impl Burst {
    fn hit(&mut self, at: u64, width: u64) {
        while self.recent.front().is_some_and(|t| at - t > width) {
            self.recent.pop_front();
        }
        self.recent.push_back(at);
        if self.recent.len() > self.peak {
            self.peak = self.recent.len();
            self.end = at;
        }
    }
}

#[derive(Default)]
struct Analysis {
    findings: Vec<Value>,
    checkpoints: BTreeMap<(String, String), Vec<(u64, f64)>>,
    stalls: Vec<(u64, f64)>,
    jank: Vec<(u64, f64)>,
    renders: BTreeMap<(String, u64), Burst>,
    libraries: std::collections::BTreeSet<String>,
    action: Option<(u64, String)>,
    edges: BTreeMap<(String, String), u64>,
    storage: BTreeMap<(String, String), (usize, f64)>,
    requests: BTreeMap<String, Burst>,
    refs: BTreeMap<(String, String), u64>,
    slow: BTreeMap<String, (f64, u64)>,
    errors: BTreeMap<(String, String), (usize, u64)>,
}

impl Analysis {
    fn observe(&mut self, event: Event) {
        let Event { at, data } = event;
        match data {
            Data::Render {
                name,
                instance,
                phase: Phase::Update,
                detail,
                ..
            } => {
                if let Some((time, action)) = &self.action {
                    if at - time <= 150 {
                        *self
                            .edges
                            .entry((action.clone(), name.clone()))
                            .or_default() += 1;
                    }
                }
                self.renders
                    .entry((name.clone(), instance))
                    .or_default()
                    .hit(at, 1000);
                if let Some(detail) = detail {
                    for change in detail.refs {
                        *self.refs.entry((name.clone(), change)).or_default() += 1;
                    }
                }
            }
            Data::Metric {
                plugin,
                name,
                value,
                unit,
            } => match (plugin.as_str(), name.as_str(), unit.as_str()) {
                ("JS thread", "Event loop delay", "ms") => self.stalls.push((at, value)),
                ("Android HWUI", "Missed deadline", "frames") => self.jank.push((at, value)),
                ("Heap checkpoint", _, "MiB") | ("Open resources", _, "count") => self
                    .checkpoints
                    .entry((plugin, name))
                    .or_default()
                    .push((at, value)),
                _ => {}
            },
            Data::State { plugin, name, .. } => {
                self.libraries.insert(plugin.clone());
                self.action = Some((at, format!("{plugin} / {name}")))
            }
            Data::Storage {
                name,
                operation,
                ms,
                ..
            } => {
                let x = self.storage.entry((name, operation)).or_default();
                x.0 += 1;
                x.1 += ms;
            }
            Data::Network { method, url, .. } if matches!(method.as_str(), "GET" | "HEAD") => {
                self.requests
                    .entry(format!("{method} {url}"))
                    .or_default()
                    .hit(at, 2000);
            }
            Data::Screen { name, ms } => {
                let max = self.slow.entry(name).or_default();
                if ms > max.0 {
                    *max = (ms, at);
                }
            }
            Data::Error { name, message, .. } => {
                let count = self.errors.entry((name, message)).or_default();
                count.0 += 1;
                count.1 = at;
            }
            _ => {}
        }
    }
    fn finish(mut self) -> Value {
        let mut warn = |level: &str,
                        title: String,
                        evidence: String,
                        action: &str,
                        at: Option<u64>,
                        view: &str| {
            self.findings.push(json!({"level":level,"title":title,"evidence":evidence,"action":action,"at":at,"view":view}));
        };
        let mut trends = vec![];
        for ((plugin, name), points) in self.checkpoints {
            let resource = plugin == "Open resources";
            let unit = if resource { "count" } else { "MiB" };
            let values: Vec<_> = points.iter().map(|p| p.1).collect();
            let delta = values.last().unwrap() - values[0];
            let growing = values.len() >= 4
                && delta >= if resource { 3. } else { 8. }
                && values.windows(2).all(|p| p[1] > p[0]);
            if growing {
                warn(
                    "medium",
                    format!("Possible retention · {name}"),
                    format!("+{delta:.1} {unit} across {} checkpoints", values.len()),
                    "Repeat after idle and GC. Review subscriptions, caches and pending resources.",
                    Some(points.last().unwrap().0),
                    "health",
                );
            }
            trends.push(
                json!({"name":name,"unit":unit,"points":points,"delta":delta,"growing":growing}),
            );
        }
        if let Some((at, worst)) = self.stalls.iter().max_by(|a, b| a.1.total_cmp(&b.1)) {
            warn(
                if *worst >= 150. { "high" } else { "medium" },
                "JS event loop delay".into(),
                format!("{} delays · worst {worst:.0} ms", self.stalls.len()),
                "Check nearby synchronous work and app backgrounding.",
                Some(*at),
                "health",
            );
        }
        let missed = self.jank.iter().map(|v| v.1).sum::<f64>();
        if missed > 0. {
            warn(
                "medium",
                "Frame deadlines missed".into(),
                format!("{missed:.0} Android HWUI frames"),
                "Profile UI work around slow frames.",
                None,
                "health",
            );
        }
        for ((name, instance), b) in self.renders {
            if b.peak >= 12 {
                warn(
                    if b.peak >= 30 { "high" } else { "medium" },
                    format!("{name} · instance #{instance}"),
                    format!("{} updates within 1 second", b.peak),
                    "Check parent updates and selector stability.",
                    Some(b.end),
                    "renders",
                );
            }
        }
        for (request, b) in self.requests {
            if b.peak >= 3 {
                warn(
                    "medium",
                    "Repeated request".into(),
                    format!(
                        "{} calls in 2 seconds · {}",
                        b.peak,
                        request.split('?').next().unwrap_or_default()
                    ),
                    "Check retries, polling and overlapping requests.",
                    Some(b.end),
                    "timeline",
                );
            }
        }
        for ((name, change), count) in self.refs {
            if count >= 3 {
                warn(
                    "medium",
                    format!("Unstable reference · {name}"),
                    format!("{change} × {count}"),
                    "Check prop identity before applying memoization.",
                    None,
                    "renders",
                );
            }
        }
        for (name, (ms, at)) in self.slow {
            if ms >= 500. {
                warn(
                    "medium",
                    format!("Slow opening · {name}"),
                    format!("{ms:.0} ms at the slowest opening"),
                    "Inspect network and JS work during the transition.",
                    Some(at),
                    "screens",
                );
            }
        }
        let mut groups = vec![];
        for ((name, message), (count, last)) in self.errors {
            if count >= 3 {
                warn(
                    "high",
                    format!("Repeated error · {name}"),
                    format!("{count} occurrences"),
                    "Inspect the stack and actions before the latest failure.",
                    Some(last),
                    "timeline",
                );
            }
            groups.push(json!({"name":name,"message":message.chars().take(200).collect::<String>(),"count":count,"last":last}));
        }
        let mut edges: Vec<_> = self
            .edges
            .into_iter()
            .map(|((action, name), count)| json!({"action":action,"name":name,"count":count}))
            .collect();
        edges.sort_by_key(|x| std::cmp::Reverse(x["count"].as_u64()));
        edges.truncate(100);
        let storage:Vec<_>=self.storage.into_iter().map(|((store,operation),(count,total))|json!({"store":store,"operation":operation,"count":count,"total":total})).collect();
        self.findings.sort_by_key(|v| v["level"] != "high");
        self.findings.truncate(100);
        json!({"libraries":self.libraries,"edges":edges,"storage":storage,"trends":trends,"stalls":self.stalls,"jank":self.jank,"findings":self.findings,"errors":groups})
    }
}
pub fn report(db: &Store, id: &str) -> Result<Value> {
    let mut analysis = Analysis::default();
    db.scan(id, |event| analysis.observe(event))?;
    Ok(analysis.finish())
}

pub fn health(db: &Store, id: &str) -> Result<Value> {
    let mut analysis = Analysis::default();
    let mut samples = Vec::new();
    let mut ui = Vec::new();
    for event in db.health_events(id)? {
        match &event.data {
            Data::Sample { memory, fps } => samples.push(json!([event.at, memory, fps])),
            Data::Metric {
                plugin,
                name,
                unit,
                value,
            } if plugin == "UI thread"
                && name == "Frame rate"
                && unit == "FPS"
                && (0.0..=1000.).contains(value) =>
            {
                ui.push(json!([event.at, null, value]))
            }
            _ => analysis.observe(event),
        }
    }
    let mut recent = Vec::new();
    for &(at, ms) in analysis.stalls.iter().rev().take(100) {
        // The RN timer reports excess time beyond its 100 ms period, up to 5 s.
        let from = at.saturating_sub(100 + ms.ceil().clamp(0., 5000.) as u64);
        let activity = db.stall_activity(id, from, at)?;
        recent.push(json!({"at":at,"ms":ms,"from":from,"activity":activity}));
    }
    let mut report = analysis.finish();
    report["recentStalls"] = Value::Array(recent);
    report["samples"] = Value::Array(samples);
    report["ui"] = Value::Array(ui);
    Ok(report)
}
