use super::{metro, Result};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::time::Duration;
use tokio::{net::TcpStream, sync::mpsc, time::timeout};
use tokio_tungstenite::{
    client_async_with_config,
    tungstenite::{client::IntoClientRequest, protocol::WebSocketConfig, Message},
};

pub struct Command {
    pub method: String,
    pub msg: String,
}

const CPU_BINDING: &str = "__pulseRNCPU";

pub fn allowed(method: &str, params: &Value) -> bool {
    if matches!(method, "Runtime.addBinding" | "Runtime.removeBinding") {
        return params == &json!({"name":CPU_BINDING});
    }
    if matches!(method, "Profiler.start" | "Profiler.stop") {
        return params == &json!({});
    }
    matches!(
        method,
        "Runtime.enable"
            | "Runtime.getProperties"
            | "Debugger.enable"
            | "Debugger.pause"
            | "Debugger.resume"
            | "Debugger.stepOver"
            | "Debugger.stepInto"
            | "Debugger.stepOut"
            | "Debugger.setBreakpoint"
            | "Debugger.removeBreakpoint"
            | "Debugger.setPauseOnExceptions"
            | "Debugger.getScriptSource"
            | "Debugger.evaluateOnCallFrame"
    )
}

pub async fn connect(
    port: u16,
    url: &str,
    mut commands: mpsc::Receiver<Command>,
    events: mpsc::Sender<Value>,
) -> Result<()> {
    let path = metro::local_path(url, port, true)?;
    let mut request = format!("ws://127.0.0.1:{port}{path}")
        .into_client_request()
        .map_err(|e| e.to_string())?;
    request.headers_mut().insert(
        "Origin",
        format!("http://127.0.0.1:{port}").parse().unwrap(),
    );
    let config = WebSocketConfig::default().max_message_size(Some(32 * 1024 * 1024));
    let (mut socket, _) = timeout(Duration::from_secs(5), async {
        let stream = TcpStream::connect((std::net::Ipv4Addr::LOCALHOST, port)).await?;
        stream.set_nodelay(true)?;
        client_async_with_config(request, stream, Some(config)).await
    })
    .await
    .map_err(|_| "Metro connection timed out")?
    .map_err(|e| e.to_string())?;
    // Only the active desktop session owns this task. No polling when idle.
    tokio::spawn(async move {
        let mut paused = false;
        let mut profiling = false;
        let mut bound = false;
        loop {
            tokio::select! {
                cmd = commands.recv() => {
                    let Some(cmd) = cmd else { break };
                    let write = socket.send(Message::Text(cmd.msg.into()));
                    if !matches!(timeout(Duration::from_secs(4), write).await, Ok(Ok(()))) {
                        break;
                    }
                    match cmd.method.as_str() {
                        "Profiler.start" => profiling = true,
                        "Profiler.stop" => profiling = false,
                        "Runtime.addBinding" => bound = true,
                        "Runtime.removeBinding" => bound = false,
                        _ => {}
                    }
                }
                msg = socket.next() => {
                    let Some(Ok(msg)) = msg else { break };
                    let Message::Text(text) = msg else { continue };
                    let Ok(packet) = serde_json::from_str::<Value>(&text) else { continue };
                    match packet["method"].as_str() {
                        Some("Debugger.paused") => paused = true,
                        Some("Debugger.resumed") => paused = false,
                        Some("Runtime.bindingCalled") if packet["params"]["name"] == CPU_BINDING
                            && packet["params"]["payload"].as_str().is_some_and(|s| s.len() <= 512) => {}
                        Some("Debugger.scriptParsed" | "Runtime.executionContextsCleared" | "Inspector.detached") => {}
                        None if packet["id"].is_number() => {}
                        _ => continue,
                    }
                    // Disconnect on overload instead of silently losing a pause.
                    if events.try_send(packet).is_err() { break; }
                }
            }
        }
        let _ = timeout(Duration::from_secs(1), async {
            if profiling {
                let _ = socket.send(Message::text(r#"{"id":-3,"method":"Profiler.stop"}"#)).await;
            }
            if bound {
                let _ = socket.send(Message::text(json!({"id":-4,"method":"Runtime.removeBinding","params":{"name":CPU_BINDING}}).to_string())).await;
            }
            if paused {
                let _ = socket
                    .send(Message::text(
                        json!({"id":-1,"method":"Debugger.resume"}).to_string(),
                    ))
                    .await;
            }
            let _ = socket
                .send(Message::text(r#"{"id":-2,"method":"Debugger.disable"}"#))
                .await;
            let _ = socket.close(None).await;
        })
        .await;
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(flavor = "current_thread")]
    async fn detaching_a_paused_session_resumes_the_vm_and_disables_debugging() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let url = format!("ws://localhost:{port}/inspector/debug?device=test&page=1");
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut socket = tokio_tungstenite::accept_async(stream).await.unwrap();
            socket
                .send(Message::text(r#"{"method":"Runtime.consoleAPICalled"}"#))
                .await
                .unwrap();
            socket
                .send(Message::text(r#"{"method":"Debugger.paused","params":{}}"#))
                .await
                .unwrap();
            for expected in ["Debugger.resume", "Debugger.disable"] {
                let msg = socket.next().await.unwrap().unwrap();
                let event: Value = serde_json::from_str(msg.to_text().unwrap()).unwrap();
                assert_eq!(event["method"], expected);
            }
        });
        let (sender, commands) = mpsc::channel(2);
        let (events, mut rx) = mpsc::channel(2);
        connect(port, &url, commands, events).await.unwrap();
        assert_eq!(rx.recv().await.unwrap()["method"], "Debugger.paused");
        drop(sender);
        timeout(Duration::from_secs(3), server)
            .await
            .unwrap()
            .unwrap();
    }

    #[test]
    fn restrict_cdp_to_debugger_actions() {
        let empty = json!({});
        assert!(allowed("Debugger.stepOver", &empty));
        assert!(allowed("Runtime.getProperties", &empty));
        assert!(allowed("Profiler.start", &empty));
        assert!(allowed("Profiler.stop", &empty));
        assert!(!allowed("Profiler.start", &json!({"unexpected":1})));
        assert!(allowed("Runtime.addBinding", &json!({"name":CPU_BINDING})));
        assert!(!allowed("Runtime.addBinding", &json!({"name":"other"})));
        assert!(!allowed("Runtime.evaluate", &empty));
        assert!(!allowed("Page.navigate", &empty));
    }

    #[tokio::test(flavor = "current_thread")]
    async fn filters_bindings_and_stops_sampling_on_detach() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let url = format!("ws://localhost:{port}/inspector/debug?device=test&page=1");
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut socket = tokio_tungstenite::accept_async(stream).await.unwrap();
            for (name, payload) in [
                ("other", "ignored"),
                (CPU_BINDING, &"x".repeat(513)),
                (CPU_BINDING, "signal"),
            ] {
                let packet = json!({"method":"Runtime.bindingCalled","params":{"name":name,"payload":payload}});
                socket
                    .send(Message::text(packet.to_string()))
                    .await
                    .unwrap();
            }
            for expected in [
                "Runtime.addBinding",
                "Profiler.start",
                "Profiler.stop",
                "Runtime.removeBinding",
                "Debugger.disable",
            ] {
                let msg = socket.next().await.unwrap().unwrap();
                let event: Value = serde_json::from_str(msg.to_text().unwrap()).unwrap();
                assert_eq!(event["method"], expected);
                if expected == "Runtime.removeBinding" {
                    assert_eq!(event["params"]["name"], CPU_BINDING);
                }
            }
        });
        let (sender, commands) = mpsc::channel(2);
        let (events, mut rx) = mpsc::channel(2);
        connect(port, &url, commands, events).await.unwrap();
        for method in ["Runtime.addBinding", "Profiler.start"] {
            sender
                .send(Command {
                    method: method.to_owned(),
                    msg: json!({"method":method}).to_string(),
                })
                .await
                .unwrap();
        }
        let packet = timeout(Duration::from_secs(3), rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(packet["params"]["payload"], "signal");
        drop(sender);
        timeout(Duration::from_secs(3), server)
            .await
            .unwrap()
            .unwrap();
    }
}
