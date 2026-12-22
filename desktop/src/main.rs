#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

mod android;
mod hermes;
mod language;
mod setup;
mod update;

use pulse_rn::{configured_port, Inspector};
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
    thread,
};
use tauri::{
    menu::{Menu, SubmenuBuilder},
    webview::{DownloadEvent, NewWindowResponse},
    window::Color,
    App, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

type Error = Box<dyn std::error::Error>;

fn database(app: &App) -> Result<PathBuf, Error> {
    if let Some(path) = env::var_os("PULSE_DB") {
        return Ok(std::path::absolute(path)?);
    }
    // Preserve sessions from the original macOS launcher.
    let folder = app.path().local_data_dir()?.join("Pulse RN");
    fs::create_dir_all(&folder)?;
    Ok(folder.join("pulse.sqlite"))
}

fn toolkit() -> Option<PathBuf> {
    let exe = env::current_exe().ok()?;
    let dir = exe.parent()?;
    [
        dir.join("../Resources/Toolkit"),
        dir.to_owned(),
        dir.join("../../.."),
    ]
    .into_iter()
    .find(|root| root.join("agent/index.js").is_file())
}

fn show_folder(path: &Path) {
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(target_os = "windows")]
    let program = "explorer.exe";
    #[cfg(target_os = "linux")]
    let program = "xdg-open";
    let path = path.to_owned();
    thread::spawn(move || {
        if let Err(err) = Command::new(program).arg(path).status() {
            eprintln!("Could not open folder: {err}");
        }
    });
}

fn menu(app: &App, db: &Path, smoke: bool) -> tauri::Result<()> {
    let menu = Menu::default(app.handle())?;
    let mut inspector = SubmenuBuilder::new(app, "Inspector")
        .text("connect", "Connect app…")
        .text("settings", "Settings…")
        .text("refresh", "Reload inspector")
        .separator()
        .text("data", "Show data folder");
    let sdk = toolkit();
    if sdk.is_some() {
        inspector = inspector.text("sdk", "Show SDK and examples");
    }
    let downloads = app.path().download_dir().ok();
    if downloads.is_some() {
        inspector = inspector.text("downloads", "Show downloads");
    }
    let inspector = inspector.build()?;
    if !smoke {
        update::attach(app, &inspector)?;
    }
    menu.insert(&inspector, 1)?;
    app.manage(inspector);
    app.set_menu(menu)?;
    let db = db.to_owned();
    app.on_menu_event(move |app, event| {
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        match event.id().as_ref() {
            "connect" => {
                let _ = window.eval("document.querySelector('#rail [data-action=help]')?.click()");
            }
            "settings" => {
                let _ =
                    window.eval("document.querySelector('#rail [data-action=settings]')?.click()");
            }
            "refresh" => {
                let _ = window.reload();
            }
            "data" => {
                if let Some(folder) = db.parent() {
                    show_folder(folder)
                }
            }
            "sdk" => {
                if let Some(path) = &sdk {
                    show_folder(path)
                }
            }
            "downloads" => {
                if let Some(path) = &downloads {
                    show_folder(path)
                }
            }
            _ => {}
        }
    });
    Ok(())
}

fn is_inspector(url: &Url, port: u16) -> bool {
    url.scheme() == "http"
        && url.host_str() == Some("127.0.0.1")
        && url.port_or_known_default() == Some(port)
        && url.username().is_empty()
        && url.password().is_none()
        && url.path() == "/"
        && url.query().is_none()
}

#[tauri::command]
async fn preview(
    state: tauri::State<'_, pulse_rn::Preview>,
    id: String,
    area: String,
    expanded: Option<Vec<Vec<String>>>,
    target: Option<pulse_rn::PreviewTarget>,
) -> Result<serde_json::Value, String> {
    if area == "cancel" {
        state.cancel();
        return Ok(serde_json::Value::Null);
    }
    let bridge = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        bridge.read_targeted(id, area, expanded.unwrap_or_default(), target)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn start(app: &App, smoke: bool) -> Result<(), Error> {
    let (path, port) = if smoke {
        (PathBuf::from(":memory:"), 0)
    } else {
        (
            database(app)?,
            configured_port().map_err(|e| format!("Invalid PULSE_PORT: {e}"))?,
        )
    };
    // Never open a port served by a different process, even on loopback.
    // LaunchServices may start the updated app just before the old listener exits.
    let mut result = Inspector::bind(&path, port);
    for _ in 0..20 {
        if !result.as_ref().is_err_and(|e| {
            e.downcast_ref::<std::io::Error>()
                .is_some_and(|e| e.kind() == std::io::ErrorKind::AddrInUse)
        }) {
            break;
        }
        thread::sleep(std::time::Duration::from_millis(100));
        result = Inspector::bind(&path, port);
    }
    let inspector = result.map_err(|e| format!("127.0.0.1:{port} · {} · {e}", path.display()))?;
    app.manage(inspector.preview());
    let port = inspector.port();
    app.manage(setup::Setup::new(port, smoke)?);
    app.manage(android::Android::new(port, smoke));
    let url = Url::parse(&format!("http://127.0.0.1:{port}/"))?;
    let origin = url.origin();
    app.add_capability(
        tauri::ipc::CapabilityBuilder::new("desktop-debugger")
            .local(false)
            .window("main")
            .remote(url.to_string())
            .permission("allow-hermes")
            .permission("allow-language")
            .permission("allow-preview")
            .permission("allow-setup-project")
            .permission("allow-android-port"),
    )?;
    thread::Builder::new()
        .name("pulse-collector".into())
        .spawn(move || inspector.run_with_trace(smoke))?;
    menu(app, &path, smoke)?;
    let mut window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
        .title("Pulse RN")
        .inner_size(1280.0, 840.0)
        .min_inner_size(800.0, 540.0)
        .center()
        .background_color(Color(14, 16, 19, 255))
        .on_navigation(move |url| is_inspector(url, port))
        .on_page_load(move |window, event| {
            if smoke {
                eprintln!("Smoke: page {:?}", event.event());
            }
            if matches!(event.event(), tauri::webview::PageLoadEvent::Started) {
                window.state::<hermes::Debugger>().disconnect();
                window.state::<pulse_rn::Preview>().cancel();
                window.state::<setup::Setup>().cancel();
                if smoke {
                    eprintln!("Smoke: cleared previous session");
                }
            }
        })
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(move |webview, event| match event {
            DownloadEvent::Requested { url, .. } => {
                url.scheme() == "blob" && url.origin() == origin
            }
            DownloadEvent::Finished { success, .. } => {
                let _ = webview.eval(if success {
                    "toast(tr('Export saved to Downloads'))"
                } else {
                    "toast(tr('Could not save export'))"
                });
                true
            }
            _ => false,
        });
    if smoke {
        window = window
            .initialization_script(include_str!("../../tests/desktop-smoke.js"))
            .on_document_title_changed(|window, title| {
                if title.starts_with("Smoke failed: ") {
                    eprintln!("{title}");
                    window.app_handle().exit(1);
                }
                if title.starts_with("Smoke: ") {
                    eprintln!("{title}");
                }
                if title == "Pulse RN smoke passed" {
                    println!("{title}");
                    window.app_handle().exit(0);
                }
            });
        let handle = app.handle().clone();
        eprintln!("Smoke: starting webview");
        thread::spawn(move || {
            thread::sleep(std::time::Duration::from_secs(45));
            eprintln!("Timed out waiting for the inspector webview");
            handle.exit(1);
        });
    }
    window.build()?;
    Ok(())
}

fn main() {
    if env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == "--verify-update")
    {
        let main_build = env::args_os()
            .nth(2)
            .is_some_and(|arg| arg == "--main-build");
        if let Err(error) = update::release::verify_directory(Path::new("."), main_build) {
            eprintln!("Update verification failed: {error}");
            std::process::exit(1);
        }
        return;
    }
    let smoke = env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == "--smoke-test");
    tauri::Builder::default()
        .manage(hermes::Debugger::default())
        .invoke_handler(tauri::generate_handler![hermes::hermes, language::language, preview, setup::setup_project, android::android_port])
        .setup(move |app| {
            if let Err(error) = start(app, smoke) {
                if smoke { return Err(error); }
                let message = serde_json::to_string(&error.to_string())?;
                WebviewWindowBuilder::new(app, "startup-error", WebviewUrl::App("index.html".into()))
                    .title("Pulse RN")
                    .inner_size(560.0, 330.0)
                    .initialization_script(format!("addEventListener('DOMContentLoaded', () => document.getElementById('error').textContent = {message})"))
                    .build()?;
            }
            Ok(())
        })
        .on_window_event(move |window, event| {
            if matches!(event, WindowEvent::Destroyed) {
                window.app_handle().exit(if smoke { 1 } else { 0 });
            }
        })
        .run(tauri::generate_context!())
        .expect("Could not run Pulse RN");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_owned_root_and_its_fragments_can_navigate() {
        for url in ["http://127.0.0.1:7391/", "http://127.0.0.1:7391/#network"] {
            assert!(is_inspector(&url.parse().unwrap(), 7391));
        }
        for url in [
            "http://127.0.0.1:7392/",
            "http://localhost:7391/",
            "https://127.0.0.1:7391/",
            "http://127.0.0.1:7391/api/v1/sessions",
            "file:///tmp/index.html",
            "https://example.org/",
        ] {
            assert!(!is_inspector(&url.parse().unwrap(), 7391));
        }
    }
}
