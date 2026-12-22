use super::Result;
use serde::Deserialize;
use std::time::Duration;
use tauri::Url;

// Only read local Metro endpoints. Never follow a redirect or use a system proxy
// for sources, and never connect to a host supplied by a device.
pub fn get(port: u16, path: &str, limit: u64) -> Result<Vec<u8>> {
    if port < 1024 {
        return Err("Choose a Metro port between 1024 and 65535".into());
    }
    let config = ureq::Agent::config_builder()
        .proxy(None)
        .max_redirects(0)
        .timeout_connect(Some(Duration::from_secs(2)))
        .timeout_global(Some(Duration::from_secs(if path == "/json/list" {
            4
        } else {
            30
        })))
        .build();
    let mut res = ureq::Agent::new_with_config(config)
        .get(format!("http://127.0.0.1:{port}{path}"))
        .call()
        .map_err(|e| format!("Metro on port {port} did not respond. {e}"))?;
    if res.status() != 200 {
        return Err("Expected a direct response from Metro".into());
    }
    res.body_mut()
        .with_config()
        .limit(limit)
        .read_to_vec()
        .map_err(|e| e.to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub id: String,
    #[serde(default)]
    pub title: String,
    pub device_name: Option<String>,
    pub app_id: Option<String>,
    #[serde(rename = "webSocketDebuggerUrl")]
    pub socket: String,
}

pub fn targets(port: u16) -> Result<Vec<Target>> {
    let list: Vec<serde_json::Value> =
        serde_json::from_slice(&get(port, "/json/list", 512 * 1024)?)
            .map_err(|_| "This port does not appear to serve Metro")?;
    Ok(list
        .into_iter()
        .filter_map(|v| serde_json::from_value::<Target>(v).ok())
        .filter(|t| !t.id.is_empty() && local_path(&t.socket, port, true).is_ok())
        .take(100)
        .collect())
}

pub fn local_path(address: &str, port: u16, ws: bool) -> Result<String> {
    let mut url = Url::parse(address).map_err(|_| "Invalid Metro URL")?;
    let host = url.host_str().unwrap_or_default();
    let local = matches!(host, "127.0.0.1" | "localhost" | "[::1]") || (!ws && host == "10.0.2.2");
    let path = url.path();
    if !local
        || url.port_or_known_default() != Some(port)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || (if ws {
            url.scheme() != "ws"
                || path != "/inspector/debug"
                || !["device", "page"]
                    .iter()
                    .all(|key| url.query_pairs().any(|(k, v)| k == *key && !v.is_empty()))
        } else {
            url.scheme() != "http"
                || !path.ends_with(".map")
                || path.starts_with("//")
                || path.to_lowercase().contains("%2f")
        })
    {
        return Err("Expected a local Metro URL on the selected port".into());
    }
    // Android dev bundles often ask for a map without sources. Ask the same
    // Metro instance for the originals, preserving its platform and transform.
    if !ws && url.query_pairs().any(|(key, _)| key == "excludeSource") {
        let pairs: Vec<_> = url
            .query_pairs()
            .into_owned()
            .filter(|(k, _)| k != "excludeSource")
            .collect();
        url.query_pairs_mut()
            .clear()
            .extend_pairs(pairs)
            .append_pair("excludeSource", "false");
    }
    let path = url.path();
    Ok(match url.query() {
        Some(query) => format!("{path}?{query}"),
        None => path.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restrict_routes_to_the_selected_metro() {
        assert_eq!(
            local_path(
                "ws://localhost:8081/inspector/debug?device=a&page=3",
                8081,
                true
            )
            .unwrap(),
            "/inspector/debug?device=a&page=3"
        );
        assert_eq!(
            local_path("http://10.0.2.2:8081/index.map?dev=true", 8081, false).unwrap(),
            "/index.map?dev=true"
        );
        assert_eq!(
            local_path(
                "http://127.0.0.1:8081/index.map?platform=android&excludeSource=true&dev=true",
                8081,
                false
            )
            .unwrap(),
            "/index.map?platform=android&dev=true&excludeSource=false"
        );
        for bad in [
            "http://localhost:8082/index.map",
            "file:///tmp/index.map",
            "http://127.0.0.1:8081/status",
            "http://example.org:8081/index.map",
            "http://x@localhost:8081/index.map",
        ] {
            assert!(local_path(bad, 8081, false).is_err());
        }
        for bad in [
            "ws://localhost:8081/inspector/debug",
            "ws://localhost:8081/other?device=x&page=3",
            "ws://example.org:8081/inspector/debug?device=x&page=3",
        ] {
            assert!(local_path(bad, 8081, true).is_err());
        }
    }
}
