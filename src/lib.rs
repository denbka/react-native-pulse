mod analysis;
mod android;
mod automation;
mod budget;
mod capture;
mod model;
mod presence;
mod preview;
pub use preview::{Preview, PreviewTarget};
mod profile;
mod series;
mod store;

use model::*;
use serde_json::{json, Value};
use std::io::Read;
use std::time::{Duration, Instant};
use store::{Result, Store};
use tiny_http::{Header, Method, Request, Response, Server};

pub const DEFAULT_PORT: u16 = 7391;
pub const STANDALONE_TYPES: &[u8] = include_bytes!("../agent/index.d.ts");
const LIMIT: u64 = 512 * 1024;
// Metro resolves relative requires at bundle time. Inline the local CommonJS
// modules so the downloadable agent also works outside a workspace/monorepo.
pub fn standalone_agent() -> Vec<u8> {
    let mut script = String::from("'use strict';\nconst factories=Object.create(null);\n");
    for (name, src) in [
        ("capture", include_str!("../agent/capture.js")),
        ("entries", include_str!("../agent/entries.js")),
        ("persist", include_str!("../agent/persist.js")),
        ("preview", include_str!("../agent/preview.js")),
        ("tree", include_str!("../agent/tree.js")),
        ("delivery", include_str!("../agent/delivery.js")),
        ("serialize", include_str!("../agent/serialize.js")),
        ("network", include_str!("../agent/network.js")),
        ("errors", include_str!("../agent/errors.js")),
        ("stores", include_str!("../agent/stores.js")),
        ("recorders", include_str!("../agent/recorders.js")),
        ("renders", include_str!("../agent/renders.js")),
        ("sockets", include_str!("../agent/sockets.js")),
        ("storage", include_str!("../agent/storage.js")),
        ("index", include_str!("../agent/index.js")),
    ] {
        script.push_str(&format!(
            "factories['./{name}'] = (module, exports, loadLocal) => {{\n"
        ));
        script.push_str(&src.replace("require(\"./", "loadLocal(\"./"));
        script.push_str("\n};\n");
    }
    script.push_str(
        "const cache=Object.create(null);\nfunction loadLocal(name) {
      if (!cache[name]) {
        const m = {exports:{}};
        cache[name]=m;
        factories[name](m,m.exports,loadLocal);
      }
      return cache[name].exports;
    }
    module.exports=loadLocal('./index');\n",
    );
    script.into_bytes()
}
struct Watch {
    id: String,
    revision: presence::Revision,
    deadline: Instant,
    request: Request,
}
struct ServerState {
    watches: Vec<Watch>,
    mocks: std::collections::BTreeMap<String, Value>,
    live: Store,
    devices: presence::Devices,
    preview: Preview,
}

fn respond(req: Request, status: u16, mime: &str, data: Vec<u8>) {
    let mut reply = Response::from_data(data)
        .with_chunked_threshold(usize::MAX)
        .with_status_code(status);
    for (name, value) in [
        ("Content-Type", mime),
        ("X-Content-Type-Options", "nosniff"),
        ("Cache-Control", "no-store"),
        (
            "Content-Security-Policy",
            "default-src 'self'; connect-src 'self' ipc: http://ipc.localhost; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
        ),
    ] {
        reply.add_header(Header::from_bytes(name, value).unwrap());
    }
    let _ = req.respond(reply);
}

fn header<'a>(req: &'a Request, name: &'static str) -> Option<&'a str> {
    req.headers()
        .iter()
        .find(|h| h.field.equiv(name))
        .map(|h| h.value.as_str())
}

fn decode(s: &str) -> Option<String> {
    let mut out = vec![];
    let mut it = s.bytes();
    while let Some(b) = it.next() {
        if b == b'%' {
            out.push(
                u8::from_str_radix(std::str::from_utf8(&[it.next()?, it.next()?]).ok()?, 16)
                    .ok()?,
            );
        } else {
            out.push(b);
        }
    }
    String::from_utf8(out).ok()
}

impl ServerState {
    fn touch(
        &mut self,
        req: &Request,
        session: &Session,
        fast: bool,
        body: &mut Value,
    ) -> Result<bool> {
        let id = &session.id;
        let status = header(req, "X-Pulse-Capture")
            .filter(|_| session.source == Source::Rn)
            .and_then(capture::Status::parse);
        if !self.devices.touch(
            session,
            header(req, "X-Pulse-Device").filter(|s| valid_id(s)),
            status.as_ref(),
            fast,
            self.live.history_status(id)?,
        ) {
            return Ok(false);
        }
        if let Some(status) = status {
            self.devices.report_capture(id, status, &self.live, body);
        }
        if let Some(protocol) = preview::Protocol::parse(header(req, "X-Pulse-Inspect")) {
            self.preview.attach(id, protocol, body);
        }
        Ok(true)
    }

    fn api(&mut self, req: &mut Request) -> Result<(u16, Value)> {
        let error = |code, msg: &str| Ok((code, json!({"error":msg})));
        let url = req.url().to_owned();
        let (path, query) = url.split_once('?').unwrap_or((&url, ""));
        let param = |key: &str| {
            query
                .split('&')
                .filter_map(|s| s.split_once('='))
                .find(|(k, _)| *k == key)
                .and_then(|(_, v)| decode(v))
        };
        let parts: Vec<_> = path.trim_matches('/').split('/').collect();
        let result = match (req.method(), parts.as_slice()) {
            (Method::Get, ["api", "v1", "vault", id, kind @ ("keychain" | "keystore")])
                if valid_id(id) =>
            {
                self.live.vault(id, kind)?
            }
            (Method::Get, ["api", "v1", "profile", id]) if valid_id(id) => self.live.profile(id)?,
            (Method::Post, ["api", "v1", "import", id, kind])
                if valid_id(id) && !id.starts_with("demo-") =>
            {
                if header(req, "Content-Type") != Some("application/octet-stream") {
                    return error(415, "expected octet-stream");
                }
                let mut raw = vec![];
                req.as_reader()
                    .take(profile::MAX_BYTES as u64 + 1)
                    .read_to_end(&mut raw)?;
                let at = match param("at") {
                    Some(n) => match n.parse() {
                        Ok(n) => Some(n),
                        Err(_) => return error(400, "invalid time"),
                    },
                    None => None,
                };
                match profile::import(&mut self.live, id, kind, &raw, at) {
                    Ok(r) => r,
                    Err(e) => return error(400, &e.to_string()),
                }
            }
            (Method::Get, ["api", "v1", "plugins"]) => {
                serde_json::from_str(include_str!("../plugins/catalog.json"))?
            }
            (Method::Get, ["api", "v1", "runs"]) => {
                let ids = param("ids").unwrap_or_default();
                match series::runs(&self.live, &ids) {
                    Ok(v) => serde_json::to_value(v)?,
                    Err(e) => return error(400, &e.to_string()),
                }
            }
            (Method::Get, ["api", "v1", "devices"]) => self.devices.list(),
            (Method::Get, ["api", "v1", "capture-profiles"]) => self.live.capture_profiles()?,
            (Method::Delete, ["api", "v1", "capture-profiles", id]) => {
                let (Ok(id), Some(revision)) = (
                    id.parse::<i64>(),
                    param("revision").and_then(|v| v.parse::<i64>().ok()),
                ) else {
                    return error(400, "expected profile id and revision");
                };
                let Some((app, key)) = self.live.forget_capture_profile(id, revision)? else {
                    return error(409, "saved profile changed or missing");
                };
                self.devices.forget_profile(&app, &key);
                json!({"forgotten":true})
            }
            (
                method @ (Method::Get | Method::Post | Method::Delete),
                ["api", "v1", "capture", id],
            ) if valid_id(id) => {
                let Some(control) = self.devices.capture(id) else {
                    return error(409, "capture requires a connected development agent");
                };
                if method != &Method::Get {
                    let (revision, change) = if method == &Method::Post {
                        if header(req, "Content-Type") != Some("application/json") {
                            return error(415, "expected application/json");
                        }
                        let mut raw = vec![];
                        req.as_reader()
                            .take(capture::MAX_BYTES + 1)
                            .read_to_end(&mut raw)?;
                        if raw.len() as u64 > capture::MAX_BYTES {
                            return error(413, "capture settings too large");
                        }
                        let Some(change) = capture::Change::parse(&raw) else {
                            return error(400, "invalid capture settings");
                        };
                        (change.revision, Some(change))
                    } else {
                        let Some(revision) = param("revision").and_then(|s| s.parse().ok()) else {
                            return error(400, "missing capture revision");
                        };
                        (revision, None)
                    };
                    if !control.change(&self.live, revision, change)? {
                        return error(409, "capture settings changed or app identity unavailable");
                    }
                }
                control.details()
            }
            (Method::Post, ["api", "v1", "preview"]) => {
                let Some(protocol) = preview::Protocol::parse(header(req, "X-Pulse-Inspect"))
                else {
                    return error(415, "invalid preview");
                };
                if header(req, "Content-Type").unwrap_or("").split(';').next()
                    != Some("application/json")
                {
                    return error(415, "invalid preview");
                }
                let mut raw = vec![];
                req.as_reader()
                    .take(preview::MAX_BYTES + 1)
                    .read_to_end(&mut raw)?;
                if raw.len() as u64 > preview::MAX_BYTES {
                    return error(413, "preview too large");
                }
                let Ok(reply) = serde_json::from_slice::<preview::Reply>(&raw) else {
                    return error(400, "invalid preview");
                };
                if !self.devices.active(&reply.id) || !self.preview.deliver(protocol, reply) {
                    return error(409, "expired preview");
                }
                json!({"accepted":true})
            }
            (Method::Post, ["api", "v1", "presence"]) => {
                if header(req, "Content-Type").unwrap_or("").split(';').next()
                    != Some("application/json")
                {
                    return error(415, "expected application/json");
                }
                let mut raw = Vec::new();
                req.as_reader().take(4097).read_to_end(&mut raw)?;
                if raw.len() > 4096 {
                    return error(413, "presence payload too large");
                }
                let Ok(session) = serde_json::from_slice::<Session>(&raw) else {
                    return error(400, "invalid session");
                };
                if !session.valid()
                    || session.source != Source::Rn
                    || session.id.starts_with("demo-")
                {
                    return error(400, "invalid agent");
                }
                if self
                    .live
                    .session(&session.id)?
                    .is_some_and(|s| s != session)
                {
                    return error(409, "session mismatch");
                }
                let mut reply = json!({});
                let connected = self.touch(req, &session, true, &mut reply)?;
                reply["connected"] = json!(connected);
                reply
            }
            (Method::Delete, ["api", "v1", "presence", id]) if valid_id(id) => {
                self.devices.disconnect(id);
                json!({"connected":false})
            }
            (Method::Get, ["api", "v1", "sessions"]) => {
                let mut sessions = self.live.list()?;
                for session in sessions.as_array_mut().unwrap() {
                    session["active"] = json!(session["id"]
                        .as_str()
                        .is_some_and(|id| self.devices.active(id)));
                }
                sessions
            }
            (Method::Get, ["api", "v1", "summary", id]) if valid_id(id) => {
                let db = &self.live;
                let Some(session) = db.session(id)? else {
                    return error(404, "unknown session");
                };
                json!({"session":session,"summary":db.summary(id)?})
            }
            (Method::Get, ["api", "v1", route @ ("analysis" | "timeline" | "health"), id])
                if valid_id(id) =>
            {
                let db = &self.live;
                if db.session(id)?.is_none() {
                    return error(404, "unknown session");
                }
                if *route == "analysis" {
                    analysis::report(db, id)?
                } else if *route == "health" {
                    analysis::health(db, id)?
                } else {
                    let bound = |key, default| param(key).map_or(Ok(default), |n| n.parse::<u32>());
                    let (Ok(from), Ok(to)) = (bound("from", 0), bound("to", 1_000_000_000)) else {
                        return error(400, "invalid time");
                    };
                    if to < from {
                        return error(400, "reversed time range");
                    }
                    let cursor = match param("after") {
                        None => (-1, 0),
                        Some(token) => match token
                            .split_once('.')
                            .and_then(|(a, b)| Some((a.parse().ok()?, b.parse().ok()?)))
                        {
                            Some(c) => c,
                            None => return error(400, "invalid cursor"),
                        },
                    };
                    db.timeline(id, from, to, &param("kind").unwrap_or_default(), cursor)?
                }
            }
            (Method::Get, ["api", "v1", "activity", id]) if valid_id(id) => {
                let db = &self.live;
                if db.session(id)?.is_none() {
                    return error(404, "unknown session");
                }
                let Some(at) = param("at").and_then(|v| v.parse::<u32>().ok()) else {
                    return error(400, "expected at in milliseconds");
                };
                db.activity(id, at)?
            }
            (Method::Get, ["api", "v1", "event", id, seq]) if valid_id(id) => {
                let Ok(seq) = seq.parse() else {
                    return error(400, "invalid sequence");
                };
                let Some(event) = self.live.event(id, seq)? else {
                    return error(404, "Event expired. Refresh the list.");
                };
                event
            }
            (Method::Get, ["api", "v1", "endpoints", id]) if valid_id(id) => {
                self.live.endpoints(id)?
            }
            (
                Method::Get,
                ["api", "v1", "rows", id, kind @ ("network" | "state" | "storage" | "socket" | "error" | "render"
                | "timeline")],
            ) if valid_id(id) => {
                let bound = |key, default| param(key).map_or(Ok(default), |v| v.parse::<i64>());
                let (Ok(offset), Ok(anchor)) = (bound("offset", 0), bound("anchor", i64::MAX))
                else {
                    return error(400, "invalid window");
                };
                let query = param("q").unwrap_or_default();
                let exclude = param("exclude").unwrap_or_default();
                let (Ok(from), Ok(to)) = (bound("from", 0), bound("to", 1_000_000_000)) else {
                    return error(400, "invalid time range");
                };
                if from < 0
                    || to < from
                    || exclude.len() > 1024
                    || offset < 0
                    || anchor < 0
                    || query.len() > 1024
                {
                    return error(400, "invalid window");
                }
                if self.live.session(id)?.is_none() {
                    return error(404, "unknown session");
                }
                self.live.log_window(
                    id,
                    kind,
                    store::LogWindow {
                        from,
                        to,
                        exclude,
                        event_type: param("kind").unwrap_or_default(),
                        hidden: param("hide").unwrap_or_default(),
                        direction: param("direction").unwrap_or_default(),
                        phase: param("phase").unwrap_or_default(),
                        offset,
                        anchor,
                        query,
                        name: param("name").unwrap_or_default(),
                        method: param("method").unwrap_or_default(),
                    },
                )?
            }
            (Method::Get, ["api", "v1", "events", id, kind]) if valid_id(id) => {
                let db = &self.live;
                if db.session(id)?.is_none() {
                    return error(404, "unknown session");
                }
                let cursor = param("before")
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(i64::MAX);
                db.page(id, kind, cursor, param("name").as_deref())?
            }
            (Method::Post, ["api", "v1", "mock", id]) if valid_id(id) => {
                if !matches!(
                    self.live.session(id)?,
                    Some(Session {
                        source: Source::Rn,
                        ..
                    })
                ) {
                    return error(400, "expected a React Native session");
                }
                if header(req, "Content-Type") != Some("application/json") {
                    return error(415, "expected JSON");
                }
                let mut raw = Vec::new();
                req.as_reader().take(16385).read_to_end(&mut raw)?;
                if raw.len() > 16384 {
                    return error(413, "mock exceeds 16 KiB");
                }
                let Ok(rule) = serde_json::from_slice::<Value>(&raw) else {
                    return error(400, "invalid rule");
                };
                if rule.is_null() {
                    self.mocks.insert(id.to_string(), Value::Null);
                } else {
                    if !rule["method"].as_str().is_some_and(|s| {
                        matches!(s, "GET" | "POST" | "PUT" | "DELETE" | "PATCH" | "HEAD")
                    }) || !rule["url"]
                        .as_str()
                        .is_some_and(|u| u.starts_with("https://") || u.starts_with("http://"))
                        || !rule["status"]
                            .as_u64()
                            .is_some_and(|x| x == 0 || (200..600).contains(&x))
                        || rule["delay"].as_u64().is_none_or(|x| x > 30000)
                    {
                        return error(400, "invalid rule fields");
                    }
                    self.mocks.insert(id.to_string(), rule);
                }
                json!({"pending":true})
            }
            (Method::Post, ["api", "v1", "events"]) => {
                if header(req, "Content-Type").unwrap_or("").split(';').next()
                    != Some("application/json")
                {
                    return error(415, "expected application/json");
                }
                let mut raw = Vec::new();
                req.as_reader().take(LIMIT + 1).read_to_end(&mut raw)?;
                if raw.len() as u64 > LIMIT {
                    return error(413, "payload exceeds 512 KiB");
                }
                let batch: Batch = match serde_json::from_slice(&raw) {
                    Ok(b) => b,
                    Err(e) => return error(400, &e.to_string()),
                };
                if batch.session.id.starts_with("demo-") || batch.session.source == Source::Demo {
                    return error(403, "demo sessions are read only");
                }
                if batch.events.len() > 512 {
                    return error(413, "maximum 512 events");
                }
                if let Err(e) = self.live.insert(&batch) {
                    return error(400, &e.to_string());
                }
                let mut reply = json!({"accepted":batch.events.len()});
                let connected = self.touch(
                    req,
                    &batch.session,
                    header(req, "X-Pulse-Presence") == Some("1"),
                    &mut reply,
                )?;
                if connected {
                    if let Some(rule) = self.mocks.get(&batch.session.id) {
                        reply["mock"] = rule.clone();
                    }
                }
                reply
            }
            (Method::Delete, ["api", "v1", "sessions", id])
                if valid_id(id) && !id.starts_with("demo-") =>
            {
                if !self.live.remove(id)? {
                    return error(404, "unknown session");
                }
                self.mocks.remove(*id);
                self.devices.remove(id);
                json!({"deleted":true})
            }
            _ => return error(404, "unknown endpoint"),
        };
        Ok((200, result))
    }

    fn serve(&mut self, mut req: Request, port: u16) {
        let host = header(&req, "Host").unwrap_or_default();
        if !(host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}"))
            || header(&req, "Origin").is_some_and(|o| o != format!("http://{host}"))
        {
            return respond(req, 403, "text/plain", b"Local requests only".to_vec());
        }
        if req.method() == &Method::Get {
            // At most one outstanding wait per visible Timeline. Retain the HTTP
            // request, never a worker or a database lock. Recheck after each write.
            if req.url() == "/api/v1/devices" && self.watches.len() < 8 {
                if let Some((id, revision)) = header(&req, "X-Pulse-Watch")
                    .and_then(|v| v.split_once('/'))
                    .and_then(|(id, requested)| {
                        let revision = self.devices.revision(id)?;
                        revision.matches(requested).then_some((id, revision))
                    })
                {
                    self.watches.push(Watch {
                        id: id.to_owned(),
                        revision,
                        deadline: Instant::now() + Duration::from_millis(900),
                        request: req,
                    });
                    return;
                }
            }
            if req.url() == "/pulse-rn.js" {
                return respond(
                    req,
                    200,
                    "text/javascript; charset=utf-8",
                    standalone_agent(),
                );
            }
            let asset: Option<(&str, &[u8])> = match req.url() {
                "/debugger.js" => Some((
                    "text/javascript; charset=utf-8",
                    include_bytes!("ui/debugger.js"),
                )),
                "/hermes.mjs" => Some((
                    "text/javascript; charset=utf-8",
                    include_bytes!("ui/hermes.mjs"),
                )),
                "/autoprofile.mjs" => Some((
                    "text/javascript; charset=utf-8",
                    include_bytes!("ui/autoprofile.mjs"),
                )),
                "/debugger.css" => {
                    Some(("text/css; charset=utf-8", include_bytes!("ui/debugger.css")))
                }
                "/pulse-rn.d.ts" => Some(("text/plain; charset=utf-8", STANDALONE_TYPES)),
                "/" => {
                    let html = include_str!("ui/index.html")
                        .replace("__PULSE_VERSION__", env!("CARGO_PKG_VERSION"));
                    return respond(req, 200, "text/html; charset=utf-8", html.into_bytes());
                }
                // WebKit can exhaust its per-origin connections during startup.
                // Keep one blocking dependency for the inspector and defer debugger modules.
                "/app.js" => Some((
                    "text/javascript; charset=utf-8",
                    concat!(
                        include_str!("ui/i18n.js"),
                        "\n",
                        include_str!("ui/virtual.js"),
                        "\n",
                        include_str!("ui/cpu.js"),
                        "\n",
                        include_str!("ui/inspect.js"),
                        "\n",
                        include_str!("ui/entries.js"),
                        "\n",
                        include_str!("ui/persist.js"),
                        "\n",
                        include_str!("ui/live-window.js"),
                        "\n",
                        include_str!("ui/live.js"),
                        "\nconst captureSchema = (() => { const module = {};\n",
                        include_str!("../agent/capture.js"),
                        "\nreturn module.exports; })();\n",
                        include_str!("ui/recording-import.js"),
                        "\n",
                        include_str!("ui/capture.js"),
                        "\n",
                        include_str!("ui/integrations.js"),
                        "\n",
                        include_str!("ui/android.js"),
                        "\n",
                        include_str!("ui/connection.js"),
                        "\n",
                        include_str!("ui/setup.js"),
                        "\n",
                        include_str!("ui/app.js")
                    )
                    .as_bytes(),
                )),
                "/style.css" => Some(("text/css; charset=utf-8", include_bytes!("ui/style.css"))),
                "/logo.svg" => Some(("image/svg+xml", include_bytes!("ui/logo.svg"))),
                _ => None,
            };
            if let Some((mime, bytes)) = asset {
                return respond(req, 200, mime, bytes.to_vec());
            }
        }
        let (code, data) = self.api(&mut req).unwrap_or_else(|e| {
            eprintln!("{e}");
            (500, json!({"error":"internal error"}))
        });
        respond(
            req,
            code,
            "application/json",
            serde_json::to_vec(&data).unwrap(),
        );
    }
}

pub fn run_cli() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let port = configured_port()?;
    let path = std::env::var("PULSE_DB").unwrap_or_else(|_| "pulse.sqlite".into());
    match args.first().map(String::as_str) {
        Some("check") => return budget::check(&args[1..]),
        Some("runs" | "mcp" | "run") => return automation::cli(&args, &path),
        Some("import") if args.len() == 4 => {
            if std::fs::metadata(&args[3])?.len() > profile::MAX_BYTES as u64 {
                return Err("file exceeds 16 MiB".into());
            }
            let raw = std::fs::read(&args[3])?;
            println!(
                "{}",
                profile::import(&mut Store::open(&path)?, &args[1], &args[2], &raw, None)?
            );
            return Ok(());
        }
        Some("android") => return android::run(&args[1..], &path),
        None | Some("serve") => {}
        _ => {
            println!("pulse-rn serve | android PACKAGE BUILD [SECONDS] | mcp [scenario.json] | run scenario.json | runs IDS | check RUNS.json BUDGET.json | import ID cpu|crash PATH\nPULSE_PORT={port} PULSE_DB={path}");
            return Ok(());
        }
    }
    let inspector = Inspector::bind(path.as_ref(), port)?;
    println!(
        "Pulse RN  →  http://127.0.0.1:{}    Database: {path}",
        inspector.port()
    );
    inspector.run();
    Ok(())
}

pub fn configured_port() -> Result<u16> {
    Ok(std::env::var("PULSE_PORT").map_or(Ok(DEFAULT_PORT), |p| p.parse())?)
}

/// The caller owns the listener before displaying any UI. Both entry points
/// use the same event ordering and SQLite connection on one serving thread.
pub struct Inspector {
    server: Server,
    state: ServerState,
}

impl Inspector {
    pub fn bind(path: &std::path::Path, port: u16) -> Result<Self> {
        let server = Server::http(("127.0.0.1", port))?;
        let state = ServerState {
            watches: Vec::new(),
            mocks: Default::default(),
            live: Store::open(path)?,
            devices: Default::default(),
            preview: Preview::default(),
        };
        Ok(Self { server, state })
    }

    pub fn preview(&self) -> Preview {
        self.state.preview.clone()
    }
    pub fn port(&self) -> u16 {
        self.server.server_addr().to_ip().unwrap().port()
    }

    pub fn run(self) {
        self.run_with_trace(false)
    }

    pub fn run_with_trace(mut self, trace: bool) {
        let port = self.port();
        loop {
            let next = match self.state.watches.first() {
                Some(first) => self
                    .server
                    .recv_timeout(first.deadline.saturating_duration_since(Instant::now())),
                None => self.server.recv().map(Some),
            };
            match next {
                Ok(Some(req)) => {
                    if trace {
                        let path = req.url().split('?').next().unwrap_or_default();
                        eprintln!(
                            "Smoke: serving {}",
                            if path.starts_with("/api/") {
                                "API"
                            } else {
                                path
                            }
                        );
                    }
                    self.state.serve(req, port);
                }
                Ok(None) => (),
                Err(_) => break,
            }
            let state = &mut self.state;
            let now = Instant::now();
            // At most eight waiters, ordered by deadline. A profile change
            // or acknowledgement can arrive with no new events at all.
            let mut index = 0;
            while index < state.watches.len() {
                let w = &state.watches[index];
                if now < w.deadline && state.devices.revision(&w.id).as_ref() == Some(&w.revision) {
                    index += 1;
                    continue;
                }
                let w = state.watches.remove(index);
                respond(
                    w.request,
                    200,
                    "application/json",
                    serde_json::to_vec(&state.devices.list()).unwrap(),
                );
            }
        }
    }
}
