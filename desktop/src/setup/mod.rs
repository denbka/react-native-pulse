//! Project files are selected by the native picker. The WebView sees a
//! preview and returns only a one-use revision and an operation.
mod files;
mod project;
#[cfg(test)]
mod tests;

use project::{Action, Plan, Result};
use serde::Deserialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Default)]
struct Selection {
    revision: u64,
    plan: Option<Plan>,
}

pub struct Setup {
    port: u16,
    pending: Mutex<Selection>,
    sample: Option<tempfile::TempDir>,
}

impl Setup {
    pub fn new(port: u16, smoke: bool) -> std::io::Result<Self> {
        let sample = if smoke {
            let dir = tempfile::tempdir()?;
            std::fs::write(
                dir.path().join("package.json"),
                r#"{"name":"sample-store","version":"1.0.0","dependencies":{"react-native":"*"}}"#,
            )?;
            std::fs::write(dir.path().join("index.ts"), "import './app'\n")?;
            Some(dir)
        } else {
            None
        };
        Ok(Self {
            port,
            pending: Mutex::default(),
            sample,
        })
    }
    pub fn cancel(&self) {
        self.begin();
    }
    fn begin(&self) -> u64 {
        let mut state = self.pending.lock().unwrap();
        state.revision += 1;
        state.plan = None;
        state.revision
    }
    fn select(&self, revision: u64, path: PathBuf) -> Result<Value> {
        let plan = Plan::preview(&path, self.port)?;
        let mut preview = plan.summary();
        let mut state = self.pending.lock().unwrap();
        if state.revision != revision {
            return Err("stale");
        }
        preview["revision"] = revision.into();
        state.plan = Some(plan);
        Ok(preview)
    }
    fn apply(&self, revision: u64, action: Action) -> Result<Value> {
        let mut state = self.pending.lock().unwrap();
        if state.revision != revision {
            return Err("stale");
        }
        let plan = state.plan.take().ok_or("stale")?;
        plan.apply(action)
    }
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Request {
    Pick {},
    Apply { revision: u64, action: Action },
    Cancel { revision: u64 },
}

#[tauri::command]
pub async fn setup_project(request: Request, state: tauri::State<'_, Setup>) -> Result<Value> {
    match request {
        Request::Pick {} => {
            let revision = state.begin();
            let path = match &state.sample {
                Some(dir) => dir.path().join("index.ts"),
                None => {
                    let Some(file) = rfd::AsyncFileDialog::new()
                        .add_filter("React Native", &["js", "jsx", "ts", "tsx"])
                        .pick_file()
                        .await
                    else {
                        return Ok(Value::Null);
                    };
                    file.path().to_owned()
                }
            };
            state.select(revision, path)
        }
        Request::Apply { revision, action } => state.apply(revision, action),
        Request::Cancel { revision } => {
            let mut selection = state.pending.lock().unwrap();
            if selection.revision == revision {
                selection.plan = None;
            }
            Ok(Value::Null)
        }
    }
}
