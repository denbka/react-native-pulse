use crate::{
    series::{aggregate, Run},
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
}

fn evaluate(runs: &[Run], budget: Budget) -> Result<Value> {
    let mut report = aggregate(runs)?;
    if budget.min_runs == 0 || budget.metrics.is_empty() {
        return Err("empty budget".into());
    }
    let mut failures = vec![];
    if report["incomplete"] == true {
        failures.push("Telemetry lost or evicted".to_string());
    }
    if runs.len() < budget.min_runs {
        failures.push(format!("Need at least {} runs", budget.min_runs));
    }
    for (name, rule) in budget.metrics {
        if !matches!(rule.stat.as_str(), "median" | "p95" | "min" | "max")
            || (rule.min.is_none() && rule.max.is_none())
            || rule.min.zip(rule.max).is_some_and(|(lo, hi)| lo > hi)
        {
            return Err(format!("invalid budget for {name}").into());
        }
        let metric = &report["metrics"][&name];
        if metric["n"] != runs.len() {
            failures.push(format!("{name}: missing samples"));
            continue;
        }
        let value = metric[&rule.stat].as_f64().ok_or("missing statistic")?;
        if rule.min.is_some_and(|min| value < min) || rule.max.is_some_and(|max| value > max) {
            failures.push(format!("{name} {} = {value:.2} outside budget", rule.stat));
        }
    }
    report["passed"] = json!(failures.is_empty());
    report["failures"] = json!(failures);
    Ok(report)
}

pub fn check(args: &[String]) -> Result<()> {
    let [runs, rules] = args else {
        return Err("check RUNS.json BUDGET.json".into());
    };
    let read =
        |path: &str| -> Result<Vec<Run>> { Ok(serde_json::from_slice(&std::fs::read(path)?)?) };
    let report = evaluate(
        &read(runs)?,
        serde_json::from_slice(&std::fs::read(rules)?)?,
    )?;
    println!("{}", serde_json::to_string_pretty(&report)?);
    if report["passed"] != true {
        std::process::exit(2)
    }
    Ok(())
}
