use crate::{
    analysis, series,
    store::{Result, Store},
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    io::{self, BufRead, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread::sleep,
    time::{Duration, Instant},
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Scenario {
    build: String,
    device: String,
    driver: String,
    file: String,
    repeat: usize,
    timeout_s: u64,
}
fn execute(db: &Store, file: &Path) -> Result<Value> {
    let file = file.canonicalize()?;
    let cwd = file.parent().ok_or("missing working directory")?;
    let spec: Scenario = serde_json::from_slice(&std::fs::read(&file)?)?;
    if !(1..=100).contains(&spec.repeat) || !(1..=3600).contains(&spec.timeout_s) {
        return Err("invalid repeat or timeout".into());
    }
    let flow = cwd.join(&spec.file).canonicalize()?;
    let mut ids = vec![];
    for iteration in 0..spec.repeat {
        let existing = db.list()?;
        let mut command = match spec.driver.as_str() {
            "maestro" => {
                let mut cmd = Command::new("maestro");
                cmd.arg("test");
                cmd
            }
            "detox" => {
                let mut cmd = Command::new("detox");
                cmd.args(["test", "--"]);
                cmd
            }
            "node" => Command::new("node"),
            _ => return Err("driver must be maestro, detox or node".into()),
        };
        let mut child = command
            .arg(&flow)
            .current_dir(cwd)
            .env("PULSE_ITERATION", iteration.to_string())
            .env("PULSE_BUILD", &spec.build)
            .env("PULSE_DEVICE", &spec.device)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::inherit())
            .spawn()?;
        let deadline = Instant::now() + Duration::from_secs(spec.timeout_s);
        loop {
            if let Some(status) = child.try_wait()? {
                if !status.success() {
                    return Err(
                        format!("scenario failed on run {}: {status}", iteration + 1).into(),
                    );
                }
                break;
            }
            if Instant::now() >= deadline {
                let _ = child.kill();
                let _ = child.wait();
                return Err("scenario timed out".into());
            }
            sleep(Duration::from_millis(100));
        }
        // Allow a pending RN agent batch to arrive after the final action.
        for n in 0..=50 {
            sleep(Duration::from_millis(if n == 0 { 1200 } else { 100 }));
            let list = db.list()?;
            let found: Vec<_> = list
                .as_array()
                .unwrap()
                .iter()
                .filter(|v| {
                    v["build"] == spec.build
                        && v["device"] == spec.device
                        && !existing
                            .as_array()
                            .unwrap()
                            .iter()
                            .any(|old| old["id"] == v["id"])
                })
                .collect();
            match found.as_slice() {
                [session] => {
                    ids.push(session["id"].as_str().unwrap().to_string());
                    break;
                }
                [] if n < 50 => {}
                [] => return Err("scenario did not create a fresh matching session".into()),
                _ => return Err("multiple sessions matched this run".into()),
            }
        }
    }
    Ok(serde_json::to_value(series::runs(db, &ids.join(","))?)?)
}

struct Service {
    db: Store,
    recordings: BTreeMap<String, i64>,
    scenario: Option<PathBuf>,
}
fn tools(allow: bool) -> Value {
    let mut items = vec![];
    for (name, description, required) in [
        ("list_sessions", "List local recordings and builds", ""),
        (
            "list_devices",
            "List attached Android and booted iOS simulator devices",
            "",
        ),
        (
            "get_insights",
            "Automatic findings, memory and state correlations",
            "session",
        ),
        (
            "get_renders",
            "Render counts and timing per component",
            "session",
        ),
        (
            "get_render_causes",
            "Recent commits for a component",
            "session,name",
        ),
        (
            "get_network_requests",
            "Read recorded network events, which may contain private data",
            "session",
        ),
        ("get_errors", "Read captured errors", "session"),
        (
            "get_memory",
            "Read recent FPS and memory samples",
            "session",
        ),
        (
            "get_timeline",
            "Read the first chronological timeline page",
            "session",
        ),
        (
            "export_report",
            "Return session performance summary",
            "session",
        ),
        (
            "compare_builds",
            "Compare two comma-separated lists of session IDs",
            "baseline,candidate",
        ),
        (
            "start_recording",
            "Bookmark the current ingestion position in an active session",
            "session",
        ),
        (
            "stop_recording",
            "Summarize events received after the recording bookmark",
            "session",
        ),
        (
            "run_scenario",
            "Execute the single local scenario explicitly configured at server startup",
            "",
        ),
    ] {
        if name == "run_scenario" && !allow {
            continue;
        }
        let mut props = json!({});
        let req: Vec<_> = required.split(',').filter(|k| !k.is_empty()).collect();
        for key in &req {
            props[*key] = json!({"type":"string","minLength":1});
        }
        items.push(json!({"name":format!("pulse_{name}"),"description":description,
          "inputSchema":{"type":"object","properties":props,"required":req,"additionalProperties":false}}));
    }
    json!({"tools":items})
}
impl Service {
    fn call(&mut self, name: &str, args: &Value) -> Result<Value> {
        let db = &self.db;
        let arg = |k: &str| {
            args.get(k)
                .and_then(Value::as_str)
                .filter(|v| !v.is_empty())
                .ok_or("missing argument")
        };
        match name {
            "pulse_list_sessions" => return db.list(),
            "pulse_list_devices" => {
                let output = |cmd: &str, args: &[&str]| {
                    Command::new(cmd)
                        .args(args)
                        .output()
                        .ok()
                        .filter(|p| p.status.success())
                        .map(|p| String::from_utf8_lossy(&p.stdout).into_owned())
                };
                return Ok(
                    json!({"android":output("adb",&["devices","-l"]),"ios":output("xcrun",&["simctl","list","devices","booted"])}),
                );
            }
            "pulse_compare_builds" => {
                return series::report(db, arg("baseline")?, arg("candidate")?)
            }
            "pulse_run_scenario" => {
                return execute(
                    db,
                    self.scenario.as_deref().ok_or("no scenario configured")?,
                )
            }
            _ => {}
        }
        let id = arg("session")?;
        let session = db.session(id)?.ok_or("unknown session")?;
        match name {
            "pulse_get_insights" => analysis::report(db, id),
            "pulse_get_renders" => Ok(serde_json::to_value(db.summary(id)?.renders)?),
            "pulse_get_render_causes" => db.page(id, "render", i64::MAX, Some(arg("name")?)),
            "pulse_get_network_requests" => db.page(id, "network", i64::MAX, None),
            "pulse_get_errors" => db.page(id, "error", i64::MAX, None),
            "pulse_get_memory" => db.page(id, "sample", i64::MAX, None),
            "pulse_get_timeline" => db.timeline(id, 0, 1_000_000_000, "", (-1, 0)),
            "pulse_export_report" => Ok(json!({"session":session,"summary":db.summary(id)?})),
            "pulse_start_recording" => {
                let marker = db.watermark(id)?;
                self.recordings.insert(id.into(), marker);
                Ok(json!({"session":id,"after":marker}))
            }
            "pulse_stop_recording" => db.recording(
                id,
                self.recordings.remove(id).ok_or("start recording first")?,
            ),
            _ => Err("unknown tool".into()),
        }
    }
    fn respond(&mut self, req: Value) -> Option<Value> {
        let id = req.get("id")?.clone();
        let p = &req["params"];
        let result = match req["method"].as_str() {
            Some("initialize") => {
                let supported = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
                let version = p["protocolVersion"]
                    .as_str()
                    .filter(|v| supported.contains(v))
                    .unwrap_or("2025-06-18");
                json!({"protocolVersion":version,"capabilities":{"tools":{}},"serverInfo":{"name":"pulse-rn","version":env!("CARGO_PKG_VERSION")}})
            }
            Some("ping") => json!({}),
            Some("tools/list") => tools(self.scenario.is_some()),
            Some("tools/call") => {
                let (text, error) =
                    match self.call(p["name"].as_str().unwrap_or_default(), &p["arguments"]) {
                        Ok(result) => (result.to_string(), false),
                        Err(e) => (e.to_string(), true),
                    };
                json!({"isError":error,"content":[{"type":"text","text":text}]})
            }
            _ => {
                return Some(
                    json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Unknown method"}}),
                )
            }
        };
        Some(json!({"jsonrpc":"2.0","id":id,"result":result}))
    }
    fn serve(&mut self) -> Result<()> {
        for line in io::stdin().lock().lines() {
            let reply = match serde_json::from_str(&line?) {
                Ok(req) => self.respond(req),
                Err(_) => Some(
                    json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}),
                ),
            };
            if let Some(reply) = reply {
                println!("{reply}");
                io::stdout().flush()?;
            }
        }
        Ok(())
    }
}
pub fn cli(args: &[String], path: &str) -> Result<()> {
    let db = Store::open(path)?;
    let v = match args {
        [cmd, rest @ ..] if cmd == "mcp" && rest.len() <= 1 => {
            return Service {
                db,
                recordings: BTreeMap::new(),
                scenario: rest.first().map(PathBuf::from),
            }
            .serve()
        }
        [cmd, scenario] if cmd == "run" => execute(&db, Path::new(scenario))?,
        [cmd, ids] if cmd == "runs" => serde_json::to_value(series::runs(&db, ids)?)?,
        [cmd, a, b] if cmd == "compare" => series::report(&db, a, b)?,
        _ => return Err(
            "expected mcp [scenario.json], run SCENARIO.json, runs ID,... or compare ID,... ID,..."
                .into(),
        ),
    };
    println!("{}", serde_json::to_string_pretty(&v)?);
    Ok(())
}
