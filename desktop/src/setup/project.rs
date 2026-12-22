use super::files::{self, Contents};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

pub type Result<T> = std::result::Result<T, &'static str>;

const LINK: &str = "if (__DEV__) require('./pulse-rn/index'); // Pulse RN";
const MARK: &str = "// Pulse RN project v1 ";
const DIR: &str = "pulse-rn";
const TYPES: &[u8] =
    b"import type { Agent } from './agent';\nexport declare const pulse: Agent | undefined;\n";

#[derive(Clone, Copy, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Install,
    Update,
    Remove,
}

#[derive(PartialEq)]
struct Project {
    entry: PathBuf,
    text: String,
    manifest: (PathBuf, Vec<u8>),
    current: Option<Contents>,
}

pub struct Plan {
    project: Project,
    app: String,
    build: String,
    files: Contents,
    referenced: bool,
    port: u16,
}

fn manifest(parent: &Path) -> Result<(PathBuf, Vec<u8>)> {
    for root in parent.ancestors().take(6) {
        let path = root.join("package.json");
        if files::exists(&path)? {
            return Ok((path.clone(), files::read(&path)?));
        }
    }
    Err("manifest")
}

fn label(pkg: &Value, key: &str) -> Option<String> {
    let name = pkg.get(key)?.as_str()?;
    (!name.is_empty()
        && name.len() <= 214
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-_.@/+".contains(&c)))
    .then(|| name.to_owned())
}

fn project_id(name: &str) -> Result<String> {
    let mut suffix = [0; 6];
    getrandom::fill(&mut suffix).map_err(|_| "io")?;
    let slug: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || "-_.".contains(*c))
        .take(64)
        .collect();
    Ok(format!("project.{slug}.{}", hex::encode(suffix)))
}

fn owned(current: &Contents, entry: &Path) -> Result<String> {
    let (marker, code) = std::str::from_utf8(&current[0])
        .ok()
        .and_then(|s| s.split_once('\n'))
        .ok_or("modified")?;
    let (app, checksum) = marker
        .trim_end_matches('\r')
        .strip_prefix(MARK)
        .and_then(|s| s.split_once(' '))
        .ok_or("modified")?;
    if !app.starts_with("project.")
        || app.len() > 160
        || !app
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        || checksum != fingerprint(app, entry, code, &current[1..])
    {
        return Err("modified");
    }
    Ok(app.to_owned())
}

// Detect edits to generated files, including a move to a different entry file.
// The marker never supplies a path or code to execute.
fn fingerprint(app: &str, entry: &Path, code: &str, rest: &[Vec<u8>]) -> String {
    let mut hash = Sha256::new();
    for data in [
        app.as_bytes(),
        entry.file_name().unwrap().as_encoded_bytes(),
        code.as_bytes(),
    ]
    .into_iter()
    .chain(rest.iter().map(Vec::as_slice))
    {
        let lf;
        let data = if data.windows(2).any(|s| s == b"\r\n") {
            lf = data
                .iter()
                .enumerate()
                .filter_map(|(i, &b)| (b != b'\r' || data.get(i + 1) != Some(&b'\n')).then_some(b))
                .collect::<Vec<_>>();
            lf.as_slice()
        } else {
            data
        };
        hash.update((data.len() as u64).to_le_bytes());
        hash.update(data);
    }
    hex::encode(hash.finalize())
}

fn sdk(app: &str, build: &str, port: u16, entry: &Path) -> Contents {
    let mut settings = json!({"appId":app, "build":build});
    if port != pulse_rn::DEFAULT_PORT {
        settings["endpoint"] = json!(format!("http://127.0.0.1:{port}"));
    }
    let body = format!("'use strict';\nexports.pulse = __DEV__ && process.env.NODE_ENV !== 'test'\n  ? require('./agent').start({settings})\n  : undefined;\n");
    let mut files = [
        Vec::new(),
        TYPES.to_vec(),
        pulse_rn::standalone_agent(),
        pulse_rn::STANDALONE_TYPES.to_vec(),
    ];
    let hash = fingerprint(app, entry, &body, &files[1..]);
    files[0] = format!("{MARK}{app} {hash}\n{body}").into_bytes();
    files
}

fn existing(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    [
        "pulse-rn",
        "react-native-pulse",
        "/pulse'",
        "/pulse\"",
        "/pulse/",
        "pulse.start(",
        "'pulse'",
        "\"pulse\"",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

fn normalize(line: &str) -> String {
    line.trim().replace('"', "'").replace("; //", " //")
}

fn without_link(text: &str) -> Result<String> {
    let mut found = None;
    let mut offset = 0;
    for line in text.split_inclusive('\n') {
        if line.contains("// Pulse RN") && normalize(line) == normalize(LINK) {
            if found.is_some() {
                return Err("modified");
            }
            // The installer adds one separator newline, even to a file
            // that originally had no final newline.
            let prefix = &text[..offset];
            let start = prefix
                .strip_suffix("\r\n")
                .or_else(|| prefix.strip_suffix('\n'))
                .ok_or("modified")?
                .len();
            found = Some((start, offset + line.len()));
        }
        offset += line.len();
    }
    let (start, end) = found.ok_or("modified")?;
    let mut restored = text.to_string();
    // Keep a separator when someone added code after an entry with no final newline.
    let keep_newline = end < text.len() && !text[..start].ends_with('\n');
    let stop = if keep_newline {
        text[..end].trim_end_matches(['\r', '\n']).len()
    } else {
        end
    };
    restored.replace_range(start..stop, "");
    Ok(restored)
}

impl Project {
    fn read(path: &Path) -> Result<Self> {
        let name = path.file_name().and_then(|s| s.to_str()).ok_or("entry")?;
        if !matches!(
            path.extension().and_then(|s| s.to_str()),
            Some("js" | "jsx" | "ts" | "tsx")
        ) || name.ends_with(".d.ts")
            || [".config.", ".test.", ".spec."]
                .iter()
                .any(|token| name.contains(token))
            || name.starts_with('.')
            || name.starts_with("pulse-rn.")
            || name.chars().any(|c| c.is_control())
        {
            return Err("entry");
        }
        let parent = path
            .parent()
            .ok_or("entry")?
            .canonicalize()
            .map_err(|_| "io")?;
        if parent.components().any(|c| {
            ["node_modules", ".git", DIR]
                .iter()
                .any(|x| c.as_os_str().eq_ignore_ascii_case(x))
        }) {
            return Err("entry");
        }
        let entry = parent.join(name);
        let text = String::from_utf8(files::read(&entry)?).map_err(|_| "entry")?;
        if text.contains('\0') || text.trim().is_empty() {
            return Err("entry");
        }
        let manifest = manifest(&parent)?;
        let current = files::contents(&parent.join(DIR))?;
        if current.is_none() {
            for other in ["pulse-rn.js", "pulse-rn.ts", "pulse-rn.d.ts"] {
                if files::exists(&parent.join(other))? {
                    return Err("existing");
                }
            }
        }
        Ok(Self {
            entry,
            text,
            manifest,
            current,
        })
    }
}

impl Plan {
    pub fn preview(path: &Path, port: u16) -> Result<Self> {
        let project = Project::read(path)?;
        let pkg: Value = serde_json::from_slice(&project.manifest.1).map_err(|_| "manifest")?;
        let declares = |key: &str| {
            [
                "dependencies",
                "devDependencies",
                "peerDependencies",
                "optionalDependencies",
            ]
            .iter()
            .any(|dep| pkg[*dep].get(key).is_some())
        };
        if !declares("react-native") && !declares("expo") {
            return Err("manifest");
        }
        let name = label(&pkg, "name").ok_or("manifest")?;
        let build = match label(&pkg, "version") {
            Some(v) => format!("{name} {v}"),
            None => name.clone(),
        }
        .chars()
        .take(60)
        .collect::<String>();
        let mut referenced = false;
        let app = if let Some(files) = &project.current {
            let app = owned(files, &project.entry)?;
            referenced = existing(&without_link(&project.text)?);
            app
        } else {
            if existing(&project.text) || declares("@madreir/react-native-pulse") {
                return Err("existing");
            }
            project_id(&name)?
        };
        let mut files = sdk(&app, &build, port, &project.entry);
        // Keep a CRLF checkout stable across updates. Stale-plan checks
        // still compare every byte, including line endings.
        if let Some(current) = &project.current {
            for (file, prev) in files.iter_mut().zip(current) {
                if prev.windows(2).any(|s| s == b"\r\n") {
                    let text = std::str::from_utf8(file).unwrap();
                    *file = text
                        .replace("\r\n", "\n")
                        .replace('\n', "\r\n")
                        .into_bytes();
                }
            }
        }
        Ok(Self {
            project,
            referenced,
            app,
            files,
            build,
            port,
        })
    }
    pub fn summary(&self) -> Value {
        let parent = self.project.manifest.0.parent().unwrap();
        let entry = self.project.entry.strip_prefix(parent).unwrap();
        json!({"entry":entry.to_string_lossy(),"app":self.app,"build":self.build,
            "port":self.port,"line":LINK, "files":files::NAMES,
            "installed":self.project.current.is_some(), "referenced":self.referenced,
            "updatable":self.project.current.as_ref().is_some_and(|c| c!=&self.files)})
    }
    pub fn apply(self, action: Action) -> Result<Value> {
        let project = &self.project;
        if Project::read(&project.entry).map_err(|_| "stale")? != *project {
            return Err("stale");
        }
        let text = match (&project.current, action) {
            (None, Action::Install) => {
                let nl = if project.text.contains("\r\n") {
                    "\r\n"
                } else {
                    "\n"
                };
                // Appending preserves directive prologues, import order, shebangs and Flow headers.
                format!("{}{nl}{LINK}{nl}", project.text)
            }
            (Some(_), Action::Remove) if !self.referenced => without_link(&project.text)?,
            (Some(current), Action::Update) if current != &self.files => project.text.clone(),
            _ => return Err("stale"),
        };
        files::replace(
            &project.entry,
            project.text.as_bytes(),
            text.as_bytes(),
            &project.entry.with_file_name(DIR),
            project.current.as_ref(),
            (action != Action::Remove).then_some(&self.files),
        )?;
        Ok(self.summary())
    }
}
