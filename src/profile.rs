use crate::{
    model::{Batch, Data, Event},
    store::{Result, Store},
};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const MAX_NODES: usize = 50_000;
pub const MAX_BYTES: usize = 16 * 1024 * 1024;
fn number(v: &Value) -> Result<u64> {
    v.as_u64()
        .or_else(|| v.as_str()?.parse().ok())
        .ok_or_else(|| "invalid frame ID".into())
}

pub fn cpu(input: &Value) -> Result<Value> {
    let samples = input["samples"].as_array().ok_or("missing samples")?;
    if samples.is_empty() || samples.len() > 1_000_000 {
        return Err("expected 1 to 1000000 samples".into());
    }
    let mut names = BTreeMap::new();
    let mut parents = BTreeMap::new();
    let mut hits = BTreeMap::new();
    let format = if let Some(nodes) = input["nodes"].as_array() {
        if nodes.len() > MAX_NODES {
            return Err("too many frames".into());
        }
        for node in nodes {
            let id = number(&node["id"])?;
            if names
                .insert(id, node["callFrame"]["functionName"].as_str().unwrap_or(""))
                .is_some()
            {
                return Err("duplicate frame".into());
            }
            if let Some(children) = node["children"].as_array() {
                for child in children {
                    if parents.insert(number(child)?, id).is_some() {
                        return Err("frame has multiple parents".into());
                    }
                }
            }
        }
        "CPU profile"
    } else if let Some(frames) = input["stackFrames"].as_object() {
        if frames.len() > MAX_NODES {
            return Err("too many frames".into());
        }
        for (key, node) in frames {
            let id = key.parse::<u64>()?;
            names.insert(id, node["name"].as_str().unwrap_or(""));
            if !node["parent"].is_null() {
                parents.insert(id, number(&node["parent"])?);
            }
        }
        "Hermes"
    } else {
        return Err("expected Hermes stackFrames or CDP nodes".into());
    };
    for sample in samples {
        let id = number(if sample.is_object() {
            &sample["sf"]
        } else {
            sample
        })?;
        *hits.entry(id).or_insert(0_u64) += 1;
    }
    // Count each unique leaf once, then propagate its weight through the stack.
    let mut inclusive = BTreeMap::new();
    for (&leaf, &weight) in &hits {
        let mut frame = Some(leaf);
        let mut depth = 0;
        while let Some(id) = frame {
            if !names.contains_key(&id) {
                return Err("sample references missing frame".into());
            }
            if depth >= 256 {
                return Err("cyclic or overly deep profile".into());
            }
            *inclusive.entry(id).or_insert(0_u64) += weight;
            depth += 1;
            frame = parents.get(&id).copied();
        }
    }
    let frames:Vec<_>=inclusive.iter().map(|(id,count)|{
        let label=names[id].split('?').next().unwrap_or_default();
        let name=if label.is_empty(){"(anonymous)".into()}else{label.chars().take(180).collect::<String>()};
        json!({"id":id.to_string(),"parent":parents.get(id).map(|p|p.to_string()),"name":name,"samples":count,"own":hits.get(id).copied().unwrap_or_default()})
    }).collect();
    Ok(json!({"frames":frames,"samples":samples.len(),"format":format}))
}

fn safe_line(s: &str) -> String {
    let low = s.to_lowercase();
    if [
        "token",
        "password",
        "secret",
        "cookie",
        "authorization",
        "bearer ",
        "https://",
        "http://",
    ]
    .iter()
    .any(|k| low.contains(k))
    {
        return "[redacted]".into();
    }
    s.trim().chars().take(300).collect()
}
fn crash(text: &str) -> Result<Data> {
    let mut frames = vec![];
    let message;
    if text.trim_start().starts_with('{') {
        let reports = serde_json::Deserializer::from_str(text).into_iter::<Value>();
        let mut payload = None;
        for report in reports {
            let v = report?;
            if v["threads"].is_array() {
                payload = Some(v);
                break;
            }
        }
        let v = payload.ok_or("no iOS crash threads")?;
        let threads = v["threads"].as_array().unwrap();
        let thread = threads
            .iter()
            .find(|t| t["triggered"] == true)
            .or_else(|| threads.get(v["faultingThread"].as_u64()? as usize))
            .ok_or("missing faulting thread")?;
        message = format!(
            "iOS · {}",
            safe_line(
                v["exception"]["type"]
                    .as_str()
                    .unwrap_or("Native exception")
            )
        );
        for f in thread["frames"]
            .as_array()
            .ok_or("missing stack")?
            .iter()
            .take(80)
        {
            let label = f["symbol"]
                .as_str()
                .or_else(|| v["usedImages"][f["imageIndex"].as_u64()? as usize]["name"].as_str())
                .unwrap_or("unknown");
            frames.push(format!(
                "{} + {}",
                safe_line(label),
                f["symbolLocation"]
                    .as_u64()
                    .or_else(|| f["imageOffset"].as_u64())
                    .unwrap_or_default()
            ));
        }
    } else {
        let mut lines = text.lines().skip_while(|line| {
            ![
                "FATAL EXCEPTION",
                "Fatal signal",
                "ANR in",
                "Exception Type:",
                "*** *** ***",
            ]
            .iter()
            .any(|k| line.contains(k))
        });
        let head = lines.next().ok_or("no supported crash marker")?;
        message = if head.contains("ANR in") {
            "Android · ANR"
        } else if head.contains("FATAL EXCEPTION") {
            "Android · uncaught exception"
        } else if head.contains("Exception Type:") {
            "iOS · native crash"
        } else {
            "Android · native crash"
        }
        .to_owned();
        for line in lines.take(300) {
            let s = line.split("AndroidRuntime:").last().unwrap().trim();
            if s.contains("FATAL EXCEPTION") {
                break;
            }
            if s.contains(" at ")
                || s.starts_with("at ")
                || s.contains(" pc ")
                || s.contains("Exception:")
                || s.contains("Caused by:")
                || s.starts_with(|c: char| c.is_ascii_digit()) && s.contains("0x")
            {
                frames.push(safe_line(s));
            }
            if frames.len() == 80 {
                break;
            }
        }
    }
    Ok(Data::Error {
        name: "Native report".into(),
        message,
        stack: Some(frames.join("\n")),
    })
}

pub fn import(
    db: &mut Store,
    id: &str,
    kind: &str,
    input: &[u8],
    at: Option<u64>,
) -> Result<Value> {
    let session = db.session(id)?.ok_or("unknown session")?;
    if input.len() > MAX_BYTES {
        return Err("file exceeds 16 MiB".into());
    }
    match kind {
        "cpu" => {
            let profile = cpu(&serde_json::from_slice(input)?)?;
            db.save_profile(id, &profile)?;
            Ok(json!({"samples":profile["samples"]}))
        }
        "crash" => {
            let data = crash(std::str::from_utf8(input)?)?;
            let at = match at {
                Some(v) => v,
                None => db.duration(id)?,
            };
            db.insert(&Batch {
                session,
                events: vec![Event { at, data }],
            })?;
            Ok(json!({"imported":true,"at":at}))
        }
        _ => Err("expected cpu or crash".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stack_weights_and_cycles() {
        let mut p = json!({"stackFrames":{"1":{"name":"root"},"2":{"name":"main","parent":1}},"samples":[{"sf":"2"},{"sf":1}]});
        let tree = cpu(&p).unwrap();
        assert_eq!(tree["frames"][0]["samples"], 2);
        assert_eq!(tree["frames"][0]["own"], 1);
        p["stackFrames"]["1"]["parent"] = json!(2);
        assert!(cpu(&p).is_err());
    }
    #[test]
    fn imports_only_ios_crashed_thread() {
        let Data::Error { stack, .. } =
            crash("{}\n{\"threads\":[{\"triggered\":true,\"frames\":[{\"symbol\":\"main\"}]}]}")
                .unwrap()
        else {
            panic!()
        };
        assert_eq!(stack.unwrap(), "main + 0");
    }
}
