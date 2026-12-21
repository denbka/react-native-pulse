use crate::{
    series::{compare, Run},
    store::Result,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Budget {
    min_runs: usize,
    metrics: BTreeMap<String, Rule>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Rule {
    stat: String,
    min: Option<f64>,
    max: Option<f64>,
    max_regression_pct: Option<f64>,
    higher_is_better: Option<bool>,
}

fn evaluate(a: &[Run], b: &[Run], budget: Budget) -> Result<Value> {
    let mut report = compare(a, b)?;
    if budget.min_runs == 0 || budget.metrics.is_empty() {
        return Err("empty budget".into());
    }
    let mut failures = vec![];
    if report["incomplete"] == true {
        failures.push("Telemetry lost or evicted".to_string());
    }
    if a.len().min(b.len()) < budget.min_runs {
        failures.push(format!(
            "Need at least {} runs on each side",
            budget.min_runs
        ));
    }
    for (name, rule) in budget.metrics {
        if !matches!(rule.stat.as_str(), "median" | "p95" | "min" | "max")
            || (rule.min.is_none() && rule.max.is_none() && rule.max_regression_pct.is_none())
            || rule.min.zip(rule.max).is_some_and(|(lo, hi)| lo > hi)
            || rule.max_regression_pct.is_some_and(|v| v < 0.)
        {
            return Err(format!("invalid budget for {name}").into());
        }
        let metric = &report["metrics"][&name];
        let left = &metric["baseline"];
        let right = &metric["candidate"];
        if left["n"] != a.len() || right["n"] != b.len() {
            failures.push(format!("{name}: missing samples"));
            continue;
        }
        let x = left[&rule.stat].as_f64().ok_or("missing statistic")?;
        let y = right[&rule.stat].as_f64().ok_or("missing statistic")?;
        if rule.min.is_some_and(|min| y < min) || rule.max.is_some_and(|max| y > max) {
            failures.push(format!("{name} {} = {y:.2} outside budget", rule.stat));
        }
        if let Some(limit) = rule.max_regression_pct {
            let worse = if rule.higher_is_better.unwrap_or(name == "avg_fps") {
                x - y
            } else {
                y - x
            };
            if worse > limit * x.abs() / 100. {
                failures.push(format!(
                    "{name} {} regressed from {x:.2} to {y:.2} (limit {limit}%)",
                    rule.stat
                ));
            }
        }
    }
    report["passed"] = json!(failures.is_empty());
    report["failures"] = json!(failures);
    Ok(report)
}

pub fn check(args: &[String]) -> Result<()> {
    let [base, new, rules] = args else {
        return Err("check BASELINE.json CANDIDATE.json BUDGET.json".into());
    };
    let read =
        |path: &str| -> Result<Vec<Run>> { Ok(serde_json::from_slice(&std::fs::read(path)?)?) };
    let report = evaluate(
        &read(base)?,
        &read(new)?,
        serde_json::from_slice(&std::fs::read(rules)?)?,
    )?;
    println!("{}", serde_json::to_string_pretty(&report)?);
    if report["passed"] != true {
        std::process::exit(2)
    }
    Ok(())
}
