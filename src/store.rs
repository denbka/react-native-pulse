use crate::model::*;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::time::{SystemTime, UNIX_EPOCH};

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64
}

pub struct Store(Connection);
impl Store {
    pub fn open(path: impl AsRef<std::path::Path>) -> Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch("PRAGMA journal_mode=WAL;
            PRAGMA foreign_keys=ON;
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
                "network" | "state" | "error" | "storage" | "socket" => 500,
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
