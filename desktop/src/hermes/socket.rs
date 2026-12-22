use super::{metro, Result};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::time::Duration;
use tokio::{net::TcpStream, sync::mpsc, time::timeout};
use tokio_tungstenite::{
    client_async_with_config,
    tungstenite::{client::IntoClientRequest, protocol::WebSocketConfig, Message},
};

pub fn allowed(method: &str) -> bool {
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
    mut commands: mpsc::Receiver<String>,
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
        loop {
            tokio::select! {
                cmd = commands.recv() => {
                    let Some(cmd) = cmd else { break };
                    let write = socket.send(Message::Text(cmd.into()));
                    if !matches!(timeout(Duration::from_secs(4), write).await, Ok(Ok(()))) {
                        break;
                    }
                }
                msg = socket.next() => {
                    let Some(Ok(msg)) = msg else { break };
                    let Message::Text(text) = msg else { continue };
                    let Ok(packet) = serde_json::from_str::<Value>(&text) else { continue };
                    match packet["method"].as_str() {
                        Some("Debugger.paused") => paused = true,
                        Some("Debugger.resumed") => paused = false,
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
        assert!(super::allowed("Debugger.stepOver"));
        assert!(super::allowed("Runtime.getProperties"));
        assert!(!super::allowed("Runtime.evaluate"));
        assert!(!super::allowed("Page.navigate"));
    }
}
