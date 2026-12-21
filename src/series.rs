use crate::{
    model::{valid_id, Session, Summary},
    store::{Result, Store},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Serialize, Deserialize)]
pub struct Run {
    pub session: Session,
    pub startup_kind: Option<String>,
    pub values: BTreeMap<String, f64>,
    pub incomplete: bool,
}
impl Run {
    pub fn from(session: Session, s: Summary) -> Self {
        let mut values = BTreeMap::new();
        let mut add = |name: &str, value: Option<f64>| {
            if let Some(v) = value {
                values.insert(name.to_string(), v);
            }
        };
        add("startup_ms", s.startup);
        add("avg_memory_mib", s.memory);
        add(
            "peak_memory_mib",
            s.samples.iter().filter_map(|x| x[1]).max_by(f64::total_cmp),
        );
        add("avg_fps", s.fps);
        add("screen_ms", s.screen);
        for (name, row) in &s.screens {
            add(&format!("screen.{name}.ms"), row.mean);
        }
        for name in ["network", "error"] {
            add(name, Some(*s.counts.get(name).unwrap_or(&0) as f64));
        }
        if s.counts.contains_key("render") {
            add(
                "rerenders",
                Some(s.renders.values().map(|c| c.updates).sum::<usize>() as f64),
            );
        }
        for m in &s.metrics {
            if m.plugin == "Android HWUI" && m.name == "Missed deadline" {
                add("missed_deadlines", m.stats.total);
            }
            if m.plugin == "JS thread" && m.name == "Event loop delay" {
                add("js_delay_p95_ms", m.stats.p95);
            }
            add(&format!("{}.{}.{}", m.plugin, m.name, m.unit), m.stats.mean);
        }
        Self {
            session,
            values,
            startup_kind: s.startup_kind,
            incomplete: s.evicted > 0 || s.dropped > 0,
        }
    }
}
pub fn runs(db: &Store, ids: &str) -> Result<Vec<Run>> {
    if ids.split(',').count() > 100 {
        return Err("maximum 100 runs per group".into());
    }
    ids.split(',')
        .map(|id| {
            if !valid_id(id) {
                return Err("invalid session ID".into());
            }
            let meta = db.session(id)?.ok_or("unknown session")?;
            Ok(Run::from(meta, db.summary(id)?))
        })
        .collect()
}
fn dist(mut x: Vec<f64>) -> Value {
    if x.is_empty() {
        return Value::Null;
    }
    x.sort_by(f64::total_cmp);
    let n = x.len();
    json!({"n":n,"median":(x[(n-1)/2]+x[n/2])/2.,"p95":x[(95*n).div_ceil(100)-1],"min":x[0],"max":x[n-1]})
}
pub fn compare(a: &[Run], b: &[Run]) -> Result<Value> {
    let baseline = a.first().ok_or("missing baseline")?;
    let candidate = b.first().ok_or("missing candidate")?;
    let mut keys = BTreeSet::new();
    let mut ids = BTreeSet::new();
    let mut kinds = BTreeSet::new();
    for series in [a, b] {
        for run in series {
            if run.session.source != baseline.session.source
                || run.session.device != baseline.session.device
                || run.session.build != series[0].session.build
            {
                return Err("use the same source and device, and a single build per group".into());
            }
            if !ids.insert(&run.session.id) {
                return Err("duplicate run".into());
            }
            if let Some(k) = &run.startup_kind {
                kinds.insert(k);
            }
            keys.extend(run.values.keys());
        }
    }
    if kinds.len() > 1 {
        return Err("different startup measurements".into());
    }
    let mut metrics = json!({});
    for k in keys {
        let calc = |s: &[Run]| dist(s.iter().filter_map(|r| r.values.get(k).copied()).collect());
        let left = calc(a);
        let right = calc(b);
        let change = left["median"]
            .as_f64()
            .zip(right["median"].as_f64())
            .and_then(|(x, y)| {
                if x == 0. {
                    None
                } else {
                    Some((y - x) * 100. / x.abs())
                }
            });
        metrics[k] = json!({"baseline":left,"candidate":right,"change":change});
    }
    Ok(
        json!({"baseline":baseline.session.build,"candidate":candidate.session.build,"n":[a.len(),b.len()],
      "incomplete":a.iter().chain(b).any(|r|r.incomplete),"metrics":metrics}),
    )
}
pub fn report(db: &Store, a: &str, b: &str) -> Result<Value> {
    compare(&runs(db, a)?, &runs(db, b)?)
}
