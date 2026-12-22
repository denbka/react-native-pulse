use super::Result;
use serde::Deserialize;
use serde_json::{json, value::RawValue, Value};
use sourcemap::{DecodedMap, SourceMap};
use std::collections::{BTreeMap, HashMap};
use std::sync::OnceLock;

pub const LIMIT: u64 = 48 * 1024 * 1024;
#[derive(Default)]
pub struct Maps {
    maps: HashMap<String, Vec<Part>>,
    size: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    script_id: String,
    line_number: u32,
    #[serde(default)]
    column_number: u32,
}

#[derive(Deserialize)]
struct Index {
    #[serde(default)]
    sections: Vec<Section>,
}
#[derive(Deserialize, Default)]
struct Offset {
    line: u32,
    column: u32,
}
#[derive(Deserialize)]
struct Section {
    offset: Offset,
    map: Box<RawValue>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Metadata<'a> {
    #[serde(default)]
    sources: Vec<String>,
    #[serde(default, borrow)]
    sources_content: Vec<Option<&'a RawValue>>,
}

// Metro can return hundreds of sections, most belonging to dependencies.
// Index paths once. Decode tokens only for files we open or hit in the stack.
struct Part {
    section: Section,
    first: u32,
    decoded: OnceLock<Option<SourceMap>>,
}
impl Part {
    fn offset(&self) -> (u32, u32) {
        (self.section.offset.line, self.section.offset.column)
    }
    fn map(&self) -> Option<&SourceMap> {
        self.decoded
            .get_or_init(|| {
                match sourcemap::decode_slice(self.section.map.get().as_bytes()).ok()? {
                    DecodedMap::Regular(m) => Some(m),
                    DecodedMap::Hermes(m) => Some((*m).clone()),
                    DecodedMap::Index(_) => None,
                }
            })
            .as_ref()
    }
    fn generated(&self, line: u32, col: u32) -> Option<(u32, u32)> {
        let (y, x) = self.offset();
        Some((
            line.checked_add(y)?,
            if line == 0 { col.checked_add(x)? } else { col },
        ))
    }
}

impl Maps {
    pub fn insert(&mut self, script: String, data: &[u8]) -> Result<Value> {
        if self.size + data.len() as u64 > LIMIT || self.maps.len() >= 8 {
            return Err("Source map budget reached. Open the generated script instead.".into());
        }
        let mut index: Index =
            serde_json::from_slice(data).map_err(|_| "Invalid Metro source map")?;
        if index.sections.is_empty() {
            index.sections.push(Section {
                offset: Offset::default(),
                map: serde_json::from_slice(data).map_err(|_| "Invalid flat map")?,
            });
        }
        let mut files = vec![];
        let mut parts = vec![];
        let mut first = 0_u32;
        for section in index.sections {
            let metadata: Metadata =
                serde_json::from_str(section.map.get()).map_err(|_| "Invalid source metadata")?;
            let next = first + metadata.sources.len() as u32;
            for (i, (path, source)) in metadata
                .sources
                .iter()
                .zip(metadata.sources_content)
                .enumerate()
            {
                if source.is_some_and(|s| s.get().len() > 2) {
                    files.push(json!({"index":first+i as u32,"path":path}));
                }
            }
            parts.push(Part {
                section,
                first,
                decoded: OnceLock::new(),
            });
            first = next;
        }
        if files.is_empty() {
            return Err("Metro did not include source contents".into());
        }
        self.size += data.len() as u64;
        self.maps.insert(script, parts);
        Ok(Value::Array(files))
    }

    pub fn source(&self, script: &str, index: u32) -> Result<Value> {
        let parts = self.maps.get(script).ok_or("Unknown source map")?;
        let part = parts
            .iter()
            .rev()
            .find(|p| p.first <= index)
            .ok_or("Unknown section")?;
        let map = part.map().ok_or("Unsupported source map")?;
        let local = index - part.first;
        let text = map.get_source_contents(local).ok_or("Source unavailable")?;
        let mut lines = BTreeMap::new();
        for t in map.tokens().filter(|t| t.get_src_id() == local) {
            if let Some(position) = part.generated(t.get_dst_line(), t.get_dst_col()) {
                lines.entry(t.get_src_line()).or_insert(position);
            }
        }
        Ok(json!({"text":text,"lines":lines}))
    }

    pub fn lookup(&self, loc: &Location) -> Option<Value> {
        let parts = self.maps.get(&loc.script_id)?;
        let n = parts.partition_point(|p| p.offset() <= (loc.line_number, loc.column_number));
        let part = parts.get(n.checked_sub(1)?)?;
        let (y, x) = part.offset();
        let line = loc.line_number - y;
        let col = if line == 0 {
            loc.column_number.checked_sub(x)?
        } else {
            loc.column_number
        };
        let t = part.map()?.lookup_token(line, col)?;
        if t.get_dst_line() != line || t.get_source().is_none() {
            return None;
        }
        Some(
            json!({"index":part.first+t.get_src_id(),"line":t.get_src_line(),"column":t.get_src_col()}),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn metro_sections_map_lines_in_both_directions() {
        let mut maps = Maps::default();
        let data=br#"{"version":3,"sections":[{"offset":{"line":8,"column":3},"map":{"version":3,"sources":["src/App.tsx"],"sourcesContent":["start()\nstop()"],"names":[],"mappings":"AAAA;EACA"}}]}"#;
        let files = maps.insert("5".into(), data).unwrap();
        assert_eq!(files[0]["path"], "src/App.tsx");
        assert!(maps.maps["5"][0].decoded.get().is_none());
        let source = maps.source("5", 0).unwrap();
        assert_eq!(source["lines"]["0"], json!([8, 3]));
        assert_eq!(source["lines"]["1"], json!([9, 2]));
        let mut location = Location {
            script_id: "5".into(),
            line_number: 9,
            column_number: 3,
        };
        assert_eq!(maps.lookup(&location).unwrap()["line"], 1);
        location.line_number = 20;
        assert!(maps.lookup(&location).is_none());
        assert!(maps.source("5", 42).is_err());
    }

    #[test]
    fn flat_map_skips_unavailable_sources_without_renumbering() {
        let mut maps = Maps::default();
        let data = br#"{"version":3,"sources":["generated","Counter.ts"],"sourcesContent":[null,"count++"],"names":[],"mappings":"ACAA"}"#;
        let list = maps.insert("1".into(), data).unwrap();
        assert_eq!(list, json!([{"index":1,"path":"Counter.ts"}]));
        assert_eq!(maps.source("1", 1).unwrap()["lines"]["0"], json!([0, 0]));
        assert!(maps.insert("2".into(), b"{}").is_err());
    }
}
