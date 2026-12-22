use crate::model::*;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64
}

#[derive(Clone, Copy, Default)]
pub struct HistoryStatus {
    pub created: u64,
    pub revision: u64,
    pub has_events: bool,
}

pub struct Store(Connection);
impl Store {
    pub fn open(path: impl AsRef<std::path::Path>) -> Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch("PRAGMA journal_mode=WAL;
            PRAGMA foreign_keys=ON;
            CREATE TABLE IF NOT EXISTS capture_profiles(
                app TEXT NOT NULL, device TEXT NOT NULL, settings TEXT NOT NULL,
                PRIMARY KEY(app,device)
            );
            CREATE TABLE IF NOT EXISTS sessions(
                id TEXT PRIMARY KEY, meta TEXT NOT NULL, created INTEGER, updated INTEGER, revision INTEGER DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE, tree TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS evictions(
                id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE, count INTEGER
            );
            CREATE TABLE IF NOT EXISTS events(
                seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
                kind TEXT, name TEXT, event TEXT
            );
            CREATE INDEX IF NOT EXISTS recent ON events(id,kind,seq);
            CREATE INDEX IF NOT EXISTS by_time ON events(id,json_extract(event,'$.at'),seq);")?;
        Ok(Self(db))
    }

    pub fn capture_profile(&self, app: &str, device: &str) -> Result<Option<String>> {
        Ok(self
            .0
            .query_row(
                "SELECT coalesce(json_extract(settings,'$.profile'), settings)
                 FROM capture_profiles WHERE app=?1 AND device=?2 AND json_valid(settings)",
                params![app, device],
                |row| row.get(0),
            )
            .optional()?)
    }

    // Older preferences store the profile directly. Only return enough
    // information to identify a saved choice, never the filter contents.
    pub fn capture_profiles(&self) -> Result<Value> {
        let mut stmt = self.0.prepare(
            "SELECT rowid, app,
                    CASE WHEN device GLOB 'rn:id:*' THEN substr(substr(device,7),-5) END,
                    coalesce(json_extract(settings,'$.device'),
                        CASE WHEN device GLOB 'rn:label:*' THEN substr(device,10) ELSE 'React Native' END),
                    coalesce(json_extract(settings,'$.profile.mode'), json_extract(settings,'$.mode')),
                    coalesce(json_extract(settings,'$.revision'),0)
             FROM capture_profiles WHERE json_valid(settings) ORDER BY app, device",
        )?;
        let mut rows = stmt.query([])?;
        let mut profiles = vec![];
        while let Some(row) = rows.next()? {
            profiles.push(json!({
                "id":row.get::<_, i64>(0)?, "app":row.get::<_, String>(1)?,
                "device":row.get::<_, String>(3)?, "alias":row.get::<_, Option<String>>(2)?,
                "mode":row.get::<_, Option<String>>(4)?, "revision":row.get::<_, u64>(5)?
            }));
        }
        Ok(Value::Array(profiles))
    }

    pub fn forget_capture_profile(
        &self,
        id: i64,
        revision: i64,
    ) -> Result<Option<(String, String)>> {
        Ok(self
            .0
            .query_row(
                "DELETE FROM capture_profiles
             WHERE rowid=?1 AND json_valid(settings)
               AND coalesce(json_extract(settings,'$.revision'),0)=?2
             RETURNING app, device",
                params![id, revision],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?)
    }

    pub fn set_capture_profile(
        &self,
        app: &str,
        device: &str,
        settings: Option<&str>,
    ) -> Result<()> {
        if let Some(settings) = settings {
            self.0.execute(
                "INSERT OR REPLACE INTO capture_profiles VALUES (?1, ?2, ?3)",
                params![app, device, settings],
            )?;
        } else {
            self.0.execute(
                "DELETE FROM capture_profiles WHERE app=?1 AND device=?2",
                params![app, device],
            )?;
        }
        Ok(())
    }

    pub fn insert(&mut self, batch: &Batch) -> Result<()> {
        let s = &batch.session;
        if !s.valid()
            || batch.events.is_empty()
            || batch
                .events
                .iter()
                .any(|e| e.at > 1_000_000_000 || !e.data.valid())
        {
            return Err("invalid session or event".into());
        }
        let tx = self.0.transaction()?;
        let meta = serde_json::to_string(s)?;
        let time = now();
        tx.execute(
            "INSERT OR IGNORE INTO sessions(id,meta,created,updated) VALUES(?1,?2,?3,?3)",
            params![s.id, meta, time],
        )?;
        if tx.execute(
            "UPDATE sessions SET updated=?1,revision=revision+1 WHERE id=?2 AND meta=?3",
            params![time, s.id, meta],
        )? == 0
        {
            return Err("session id already belongs to another build, source or device".into());
        }
        let mut kinds = std::collections::BTreeSet::new();
        {
            let mut add =
                tx.prepare_cached("INSERT INTO events(id,kind,name,event) VALUES(?,?,?,?)")?;
            for e in &batch.events {
                let name = match &e.data {
                    Data::Render { name, .. } => Some(name),
                    _ => None,
                };
                kinds.insert(e.data.kind());
                add.execute(params![
                    s.id,
                    e.data.kind(),
                    name,
                    serde_json::to_string(e)?
                ])?;
            }
        }
        for kind in kinds {
            let limit = match kind {
                "startup" => 1,
                "keychain" | "keystore" => 20,
                "render" => 20000,
                "sample" => 7200,
                "network" => 5_000,
                "state" | "error" | "storage" | "socket" => 500,
                _ => 2000,
            };
            let removed=tx.execute("DELETE FROM events WHERE id=?1 AND kind=?2 AND seq <= (
                SELECT seq FROM events WHERE id=?1 AND kind=?2 ORDER BY seq DESC LIMIT 1 OFFSET ?3)",params![s.id,kind,limit])?;
            if removed > 0 {
                tx.execute("INSERT INTO evictions VALUES(?,?) ON CONFLICT(id) DO UPDATE SET count=count+excluded.count",
                    params![s.id,removed])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn list(&self) -> Result<Value> {
        let mut stmt = self.0.prepare(
            "SELECT meta,created,updated,revision FROM sessions ORDER BY created DESC,rowid DESC",
        )?;
        let mut all = vec![];
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            let mut s: Value = serde_json::from_str(&row.get::<_, String>(0)?)?;
            for (i, key) in ["created", "updated", "revision"].iter().enumerate() {
                s[key] = json!(row.get::<_, i64>(i + 1)?);
            }
            all.push(s);
        }
        Ok(json!(all))
    }

    pub fn history_status(&self, id: &str) -> Result<HistoryStatus> {
        // Two range probes against recent(id,kind,seq) avoid scanning a
        // session whose only events are repeated delivery loss reports.
        let mut stmt = self.0.prepare_cached(
            "SELECT created,revision,
                    EXISTS(SELECT 1 FROM events WHERE id=?1 AND kind>'dropped')
                    OR EXISTS(SELECT 1 FROM events WHERE id=?1 AND kind<'dropped')
             FROM sessions WHERE id=?1",
        )?;
        Ok(stmt
            .query_row([id], |row| {
                Ok(HistoryStatus {
                    created: row.get(0)?,
                    revision: row.get(1)?,
                    has_events: row.get(2)?,
                })
            })
            .optional()?
            .unwrap_or_default())
    }

    pub fn session(&self, id: &str) -> Result<Option<Session>> {
        let meta: Option<String> = self
            .0
            .query_row("SELECT meta FROM sessions WHERE id=?", [id], |r| r.get(0))
            .optional()?;
        Ok(meta.map(|v| serde_json::from_str(&v)).transpose()?)
    }

    pub fn save_profile(&mut self, id: &str, tree: &Value) -> Result<()> {
        let tx = self.0.transaction()?;
        tx.execute(
            "INSERT OR REPLACE INTO profiles VALUES(?,?)",
            params![id, serde_json::to_string(tree)?],
        )?;
        tx.execute(
            "UPDATE sessions SET revision=revision+1,updated=? WHERE id=?",
            params![now(), id],
        )?;
        tx.commit()?;
        Ok(())
    }
    pub fn profile(&self, id: &str) -> Result<Value> {
        let row: Option<String> = self
            .0
            .query_row("SELECT tree FROM profiles WHERE id=?", [id], |r| r.get(0))
            .optional()?;
        Ok(row
            .map(|s| serde_json::from_str(&s))
            .transpose()?
            .unwrap_or_else(|| json!({})))
    }
    pub fn duration(&self, id: &str) -> Result<u64> {
        Ok(self.0.query_row(
            "SELECT COALESCE(max(json_extract(event,'$.at')),0) FROM events WHERE id=?",
            [id],
            |r| r.get(0),
        )?)
    }
    pub fn watermark(&self, id: &str) -> Result<i64> {
        Ok(self.0.query_row(
            "SELECT COALESCE(max(seq),0) FROM events WHERE id=?",
            [id],
            |r| r.get(0),
        )?)
    }
    pub fn recording(&self, id: &str, start: i64) -> Result<Value> {
        let mut stmt=self.0.prepare("SELECT event FROM events WHERE id=? AND seq>? AND kind NOT IN ('storage','state','network','socket','keychain','keystore','error') ORDER BY seq")?;
        let mut rows = stmt.query(params![id, start])?;
        let mut events = vec![];
        while let Some(row) = rows.next()? {
            events.push(serde_json::from_str::<Event>(&row.get::<_, String>(0)?)?);
        }
        let mut stats = summarize(events.into_iter());
        let mut counts = self
            .0
            .prepare("SELECT kind,COUNT(*) FROM events WHERE id=? AND seq>? GROUP BY kind")?;
        let mut rows = counts.query(params![id, start])?;
        while let Some(row) = rows.next()? {
            stats.counts.insert(row.get(0)?, row.get(1)?);
        }
        Ok(json!({"session":id,"after":start,"summary":stats}))
    }
    pub fn remove(&self, id: &str) -> Result<bool> {
        Ok(self.0.execute("DELETE FROM sessions WHERE id=?", [id])? > 0)
    }

    pub fn summary(&self, id: &str) -> Result<Summary> {
        let mut stmt=self.0.prepare("SELECT event FROM events WHERE id=? AND kind NOT IN ('state','network','error','storage','socket','keychain','keystore') ORDER BY seq")?;
        let mut rows = stmt.query([id])?;
        let mut events = vec![];
        while let Some(row) = rows.next()? {
            events.push(serde_json::from_str::<Event>(&row.get::<_, String>(0)?)?);
        }
        let mut s = summarize(events.into_iter());
        s.duration = self.duration(id)?;
        s.evicted = self
            .0
            .query_row("SELECT count FROM evictions WHERE id=?", [id], |row| {
                row.get(0)
            })
            .optional()?
            .unwrap_or_default();
        let mut stmt = self
            .0
            .prepare("SELECT kind,COUNT(*) FROM events WHERE id=? GROUP BY kind")?;
        let mut rows = stmt.query([id])?;
        while let Some(row) = rows.next()? {
            s.counts.insert(row.get(0)?, row.get(1)?);
        }
        Ok(s)
    }

    pub fn health_events(&self, id: &str) -> Result<Vec<Event>> {
        let mut stmt = self.0.prepare_cached(
            "SELECT event FROM events WHERE id=? AND kind IN ('sample','metric')
             ORDER BY json_extract(event,'$.at'),seq",
        )?;
        let mut rows = stmt.query([id])?;
        let mut events = Vec::new();
        while let Some(row) = rows.next()? {
            events.push(serde_json::from_str(row.get_ref(0)?.as_str()?)?);
        }
        Ok(events)
    }

    pub fn stall_activity(&self, id: &str, from: u64, to: u64) -> Result<Value> {
        #[derive(Default, Serialize)]
        struct Activity {
            count: usize,
            #[serde(skip_serializing_if = "Option::is_none")]
            name: Option<String>,
            #[serde(skip_serializing_if = "Option::is_none")]
            ms: Option<f64>,
        }

        // Read only labels and render timings in the indexed interval. A network
        // completion is useful context, but its duration is not JS execution time.
        let mut stmt = self.0.prepare_cached(
            "SELECT CASE WHEN kind='metric' THEN 'marker' ELSE kind END,
                CASE kind
                  WHEN 'render' THEN name
                  WHEN 'state' THEN json_extract(event,'$.plugin') || ' / ' || json_extract(event,'$.name')
                  WHEN 'storage' THEN json_extract(event,'$.name') || '.' || json_extract(event,'$.operation')
                  WHEN 'network' THEN NULL
                  ELSE json_extract(event,'$.name') END,
                CASE WHEN kind='render' THEN json_extract(event,'$.ms') END
             FROM events WHERE id=? AND json_extract(event,'$.at') BETWEEN ? AND ?
               AND (kind IN ('render','state','storage','screen','network','error')
                    OR (kind='metric' AND json_extract(event,'$.plugin')='Markers'
                        AND json_extract(event,'$.unit')='event'))
             ORDER BY json_extract(event,'$.at') DESC,seq DESC",
        )?;
        let mut rows = stmt.query(params![id, from, to])?;
        let mut activity = BTreeMap::<String, Activity>::new();
        while let Some(row) = rows.next()? {
            let group = activity.entry(row.get(0)?).or_default();
            let ms: Option<f64> = row.get(2)?;
            // Keep the latest label, except for renders with a longer measured duration.
            if group.count == 0 || ms > group.ms {
                group.name = row.get(1)?;
                group.ms = ms;
            }
            group.count += 1;
        }
        Ok(serde_json::to_value(activity)?)
    }

    pub fn scan(&self, id: &str, mut visit: impl FnMut(Event)) -> Result<()> {
        let mut stmt = self.0.prepare(
            "SELECT CASE kind
              WHEN 'network' THEN json_set(event,'$.request',NULL,'$.response',NULL)
              WHEN 'storage' THEN json_set(event,'$.value',NULL)
              WHEN 'state' THEN json_set(event,'$.changes',NULL)
              WHEN 'error' THEN json_set(event,'$.stack',NULL)
              ELSE event END
            FROM events WHERE id=? AND kind IN ('render','metric','screen','state','network','storage','error')
            ORDER BY json_extract(event,'$.at'),seq",
        )?;
        let mut rows = stmt.query([id])?;
        while let Some(row) = rows.next()? {
            visit(serde_json::from_str(&row.get::<_, String>(0)?)?);
        }
        Ok(())
    }

    pub fn timeline(
        &self,
        id: &str,
        from: u32,
        to: u32,
        kind: &str,
        cursor: (i64, i64),
    ) -> Result<Value> {
        let mut stmt = self.0.prepare(
            "SELECT seq,event FROM events
            WHERE id=?1 AND json_extract(event,'$.at') BETWEEN ?2 AND ?3
            AND (?4='' OR kind=?4) AND (json_extract(event,'$.at'),seq) > (?5,?6)
            ORDER BY json_extract(event,'$.at'),seq LIMIT 101",
        )?;
        let mut rows = stmt.query(params![id, from, to, kind, cursor.0, cursor.1])?;
        let mut out = vec![];
        let mut last = None;
        let mut size = 0;
        while let Some(row) = rows.next()? {
            let raw = row.get::<_, String>(1)?;
            if out.len() == 100 || size > 1_000_000 {
                return Ok(json!({"events":out,"after":last}));
            }
            size += raw.len();
            let mut item: Value = serde_json::from_str(&raw)?;
            let seq = row.get::<_, i64>(0)?;
            item["seq"] = json!(seq);
            last = Some(format!("{}.{}", item["at"], seq));
            out.push(item);
        }
        Ok(json!({"events":out,"after":null}))
    }

    pub fn activity(&self, id: &str, at: u32) -> Result<Value> {
        let mut stmt = self.0.prepare(
            "SELECT event FROM events
             WHERE id=?1 AND kind IN ('state','network','error','screen')
             AND json_extract(event,'$.at') BETWEEN ?2 - 500 AND ?2
             ORDER BY json_extract(event,'$.at') DESC, seq DESC LIMIT 12",
        )?;
        let mut rows = stmt.query(params![id, at])?;
        let mut result = vec![];
        while let Some(row) = rows.next()? {
            result.push(serde_json::from_str::<Value>(&row.get::<_, String>(0)?)?);
        }
        Ok(Value::Array(result))
    }

    pub fn vault(&self, id: &str, kind: &str) -> Result<Value> {
        let mut snapshots = self.page(id, kind, i64::MAX, None)?;
        let mut stmt=self.0.prepare("SELECT event FROM events WHERE id=? AND kind='storage' AND json_extract(event,'$.area')=? ORDER BY seq DESC")?;
        let mut rows = stmt.query(params![id, kind])?;
        let mut operations = vec![];
        while let Some(row) = rows.next()? {
            operations.push(serde_json::from_str::<Value>(&row.get::<_, String>(0)?)?);
        }
        snapshots["operations"] = Value::Array(operations);
        Ok(snapshots)
    }
    pub fn event(&self, id: &str, seq: i64) -> Result<Option<Value>> {
        let raw: Option<String> = self
            .0
            .query_row(
                "SELECT event FROM events WHERE id=? AND seq=?",
                params![id, seq],
                |row| row.get(0),
            )
            .optional()?;
        let Some(raw) = raw else {
            return Ok(None);
        };
        let mut item: Value = serde_json::from_str(&raw)?;
        item["seq"] = json!(seq);
        if item["type"] == "error"
            && (item["name"] == "Network error"
                || item["name"]
                    .as_str()
                    .is_some_and(|s| s.starts_with("HTTP ")))
        {
            if let Some(request) = self.failed_request(id, seq, &item)? {
                item["network"] = request;
            }
        }
        Ok(Some(item))
    }

    // The agent emits an HTTP error immediately after the network event.
    // Even across batches, require the same session, time, status, method and URL.
    fn failed_request(&self, id: &str, seq: i64, error: &Value) -> Result<Option<Value>> {
        let previous: Option<(i64,String)> = self.0.query_row(
            "SELECT seq,event FROM events WHERE id=? AND kind='network' AND seq<? ORDER BY seq DESC LIMIT 1",
            params![id,seq], |r|Ok((r.get(0)?,r.get(1)?))).optional()?;
        let Some((number, raw)) = previous else {
            return Ok(None);
        };
        let mut request: Value = serde_json::from_str(&raw)?;
        let status = request["status"].as_u64().unwrap_or_default();
        let category = match status {
            0 => "Network error".to_owned(),
            400.. => format!("HTTP {status}"),
            _ => return Ok(None),
        };
        let description = format!(
            "{} {}",
            request["method"].as_str().unwrap_or_default(),
            request["url"].as_str().unwrap_or_default()
        );
        let message = error["message"].as_str().and_then(|v| v.lines().next());
        if error["name"] != category
            || error["at"] != request["at"]
            || message != Some(description.as_str())
        {
            return Ok(None);
        }
        request["seq"] = json!(number);
        Ok(Some(request))
    }

    pub fn endpoints(&self, id: &str) -> Result<Value> {
        let mut stmt = self.0.prepare(
            "WITH requests AS (SELECT json_extract(event,'$.method') AS method,
              json_extract(event,'$.url') AS url,json_extract(event,'$.ms') AS ms
              FROM events WHERE id=? AND kind='network')
             SELECT method,substr(url,1,instr(url||'?','?')-1),count(*),avg(ms)
             FROM requests GROUP BY 1,2 ORDER BY 3 DESC,4 DESC LIMIT 25",
        )?;
        let mut rows = stmt.query([id])?;
        let mut items = Vec::new();
        while let Some(row) = rows.next()? {
            items.push(
                json!({"method":row.get::<_,String>(0)?, "url":row.get::<_,String>(1)?,
                "count":row.get::<_,i64>(2)?, "mean":row.get::<_,f64>(3)?}),
            );
        }
        Ok(Value::Array(items))
    }

    // Freeze the upper sequence number while scrolling so inserts cannot shift offsets.
    // Resolve offsets against the covering index before reading any potentially large bodies.
    pub fn log_window(&self, id: &str, kind: &str, window: LogWindow) -> Result<Value> {
        let mut predicate = String::from("id=? AND seq<=?");
        let mut args: Vec<rusqlite::types::Value> =
            vec![id.to_owned().into(), window.anchor.into()];
        let order = if kind == "timeline" {
            if window.from != 0 || window.to != 1_000_000_000 {
                predicate.push_str(" AND json_extract(event,'$.at') BETWEEN ? AND ?");
                args.extend([rusqlite::types::Value::from(window.from), window.to.into()]);
            }
            if !window.event_type.is_empty() {
                let kinds: Vec<_> = window.event_type.split(',').take(16).collect();
                predicate.push_str(&format!(
                    " AND kind IN ({})",
                    vec!["?"; kinds.len()].join(",")
                ));
                args.extend(
                    kinds
                        .into_iter()
                        .map(|k| rusqlite::types::Value::from(k.to_owned())),
                );
            }
            "json_extract(event,'$.at') DESC,seq DESC"
        } else {
            predicate.push_str(" AND kind=?");
            args.push(kind.to_owned().into());
            "seq DESC"
        };
        if !window.phase.is_empty() {
            predicate.push_str(" AND json_extract(event,'$.phase')=?");
            args.push(window.phase.into());
        }
        if !window.direction.is_empty() {
            predicate.push_str(" AND json_extract(event,'$.direction')=?");
            args.push(window.direction.into());
        }
        // Keep arbitrary error names local. Only known agent sources form groups.
        let category = if matches!(kind, "error" | "timeline") {
            "CASE WHEN json_extract(event,'$.name') GLOB 'HTTP [0-9][0-9][0-9]' OR json_extract(event,'$.name')='Network error' THEN 'Network'
             WHEN json_extract(event,'$.name')='Redux' THEN 'Redux'
             WHEN json_extract(event,'$.name')='console.error' THEN 'Console'
             WHEN json_extract(event,'$.name')='Unhandled rejection' THEN 'Promise'
             WHEN json_extract(event,'$.name')='Native report' THEN 'Native'
             ELSE 'Local JS' END"
        } else {
            "NULL"
        };
        if matches!(kind, "error" | "timeline") && !window.hidden.is_empty() {
            predicate.push_str(&format!(
                " AND (kind != 'error' OR instr(?,','||({category})||',')=0)"
            ));
            args.push(format!(",{},", window.hidden).into());
        }
        if !window.exclude.is_empty() {
            predicate.push_str(" AND instr(lower(event),lower(?))=0");
            args.push(window.exclude.into());
        }
        if !window.query.is_empty() {
            predicate.push_str(" AND instr(lower(event),lower(?))>0");
            args.push(window.query.into());
        }
        if !window.name.is_empty() {
            predicate.push_str(if kind == "render" {
                " AND name=?"
            } else {
                " AND coalesce(json_extract(event,'$.plugin'),json_extract(event,'$.name'))=?"
            });
            args.push(window.name.into());
        }
        if !window.method.is_empty() {
            predicate.push_str(" AND (kind!='network' OR ");
            if window.method == "failed" {
                predicate.push_str(
                    " (json_extract(event,'$.status')=0 OR json_extract(event,'$.status')>=400)",
                );
            } else {
                predicate.push_str(" json_extract(event,'$.method')=?");
                args.push(window.method.into());
            }
            predicate.push(')');
        }
        let (total, anchor): (usize, Option<i64>) = self.0.query_row(
            &format!("SELECT count(*),max(seq) FROM events WHERE {predicate}"),
            rusqlite::params_from_iter(&args),
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        // Group the same filtered set as the list. Keep stacks out of previews.
        let mut groups = Vec::new();
        if kind == "error" && window.offset == 0 {
            let mut query = self.0.prepare_cached(&format!(
                "SELECT json_extract(event,'$.name'),substr(json_extract(event,'$.message'),1,200),
                count(*),max(json_extract(event,'$.at')) FROM events WHERE {predicate}
                GROUP BY json_extract(event,'$.name'),json_extract(event,'$.message') ORDER BY 3 DESC,4 DESC"
            ))?;
            let mut rows = query.query(rusqlite::params_from_iter(&args))?;
            while let Some(row) = rows.next()? {
                groups.push(
                    json!({"name":row.get::<_, String>(0)?,"message":row.get::<_, String>(1)?,
                    "count":row.get::<_, i64>(2)?,"last":row.get::<_, i64>(3)?}),
                );
            }
        }
        args.push(window.offset.into());
        let mut stmt = self.0.prepare_cached(&format!(
            "SELECT seq,event,CASE WHEN kind='error' THEN {category} END FROM events WHERE seq IN (
              SELECT seq FROM events WHERE {predicate} ORDER BY {order} LIMIT 96 OFFSET ?
            ) ORDER BY {order}"
        ))?;
        let mut rows = stmt.query(rusqlite::params_from_iter(&args))?;
        let mut items = Vec::new();
        while let Some(row) = rows.next()? {
            let mut e: Value = serde_json::from_str(row.get_ref(1)?.as_str()?)?;
            let operation = e
                .pointer("/request/body/operationName")
                .and_then(Value::as_str)
                .or_else(|| {
                    let mut words = e
                        .pointer("/request/body/query")?
                        .as_str()?
                        .split_whitespace();
                    match words.next()? {
                        "query" | "mutation" | "subscription" => {
                            words.next()?.split(['(', '{']).next()
                        }
                        _ => None,
                    }
                })
                .filter(|s| {
                    !s.is_empty()
                        && s.len() <= 100
                        && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
                })
                .map(str::to_owned);
            let mocked = e.pointer("/response/mocked") == Some(&Value::Bool(true));
            let obj = e.as_object_mut().ok_or("invalid event")?;
            let preserve_metric = obj["type"] == "metric";
            for key in [
                "request", "response", "changes", "value", "stack", "body", "rows",
            ] {
                if key != "value" || !preserve_metric {
                    obj.remove(key);
                }
            }
            if e["type"] == "error" {
                e["category"] = json!(row.get::<_, String>(2)?);
            }
            if e["type"] == "network" {
                e["operationName"] = json!(operation);
                e["mocked"] = json!(mocked);
            }
            for field in ["url", "message"] {
                if let Some(text) = e[field].as_str().filter(|s| s.len() > 512) {
                    e[field] = json!(text.chars().take(512).collect::<String>());
                }
            }
            e["seq"] = json!(row.get::<_, i64>(0)?);
            items.push(e);
        }
        let mut page = json!({"total":total,"anchor":anchor,"events":items});
        if window.offset == 0 {
            if kind == "error" {
                page["groups"] = Value::Array(groups);
            }
            let errors: i64 = self.0.query_row(
                "SELECT count(*) FROM events WHERE id=? AND kind='error'",
                [id],
                |r| r.get(0),
            )?;
            page["summary"] = json!({"counts":{"error":errors},"duration":self.duration(id)?});
        }
        Ok(page)
    }

    pub fn page(&self, id: &str, kind: &str, before: i64, name: Option<&str>) -> Result<Value> {
        let mut stmt=self.0.prepare("SELECT seq,event FROM events WHERE id=?1 AND kind=?2 AND seq<?3 AND (?4 IS NULL OR name=?4
        OR (kind='storage' AND json_extract(event,'$.name')=?4)
        OR (kind='state' AND json_extract(event,'$.plugin')=?4)) ORDER BY seq DESC LIMIT 51")?;
        let mut rows = stmt.query(params![id, kind, before, name])?;
        let mut events = vec![];
        let mut next = None;
        while let Some(row) = rows.next()? {
            if events.len() == 50 {
                next = Some(row.get::<_, i64>(0)? + 1);
                break;
            }
            let mut e: Value = serde_json::from_str(&row.get::<_, String>(1)?)?;
            e["seq"] = json!(row.get::<_, i64>(0)?);
            events.push(e);
        }
        Ok(json!({"events":events,"before":next}))
    }
}

pub struct LogWindow {
    pub from: i64,
    pub to: i64,
    pub event_type: String,
    pub exclude: String,
    pub hidden: String,
    pub phase: String,
    pub direction: String,
    pub anchor: i64,
    pub offset: i64,
    pub query: String,
    pub name: String,
    pub method: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capture_profiles_read_old_settings_and_guard_replacements() -> Result<()> {
        let store = Store::open(":memory:")?;
        let app = "example.store";
        let device = "rn:label:Test";
        let legacy = r#"{"mode":"light","components":["Private"]}"#;
        store.set_capture_profile(app, device, Some(legacy))?;
        assert_eq!(store.capture_profile(app, device)?.as_deref(), Some(legacy));
        let list = store.capture_profiles()?;
        let entry = &list[0];
        assert_eq!(entry["device"], "Test");
        assert_eq!(entry["revision"], 0);
        assert!(!list.to_string().contains("Private"));
        let old_id = entry["id"].as_i64().unwrap();
        let current = r#"{"revision":7,"profile":{"mode":"profile"},"device":"Phone"}"#;
        store.set_capture_profile(app, device, Some(current))?;
        assert!(store.forget_capture_profile(old_id, 0)?.is_none());
        store.set_capture_profile(app, "rn:id:opaque-alias", Some(current))?;
        let list = store.capture_profiles()?;
        assert_eq!(list[0]["alias"], "alias");
        assert!(!list.to_string().contains("opaque"));
        assert_eq!(list[1]["mode"], "profile");
        let id = list[1]["id"].as_i64().unwrap();
        assert!(store.forget_capture_profile(id, 0)?.is_none());
        assert_eq!(
            store.forget_capture_profile(id, 7)?,
            Some((app.into(), device.into()))
        );
        Ok(())
    }
}
