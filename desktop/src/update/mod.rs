mod install;
pub mod release;

use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use std::{
    fs,
    path::Path,
    sync::mpsc::{self, RecvTimeoutError},
    thread,
    time::Duration,
};
use tauri::{
    menu::{CheckMenuItem, MenuItem, Submenu},
    App, AppHandle, Manager,
};

type Result<T> = std::result::Result<T, super::Error>;
const VERSION: &str = env!("CARGO_PKG_VERSION");
const CHECK: &str = "Check for updates…";
const RESTART: &str = "Install and restart";

fn notice(text: &str, error: bool) {
    MessageDialog::new()
        .set_title("Pulse RN updates")
        .set_description(text)
        .set_level(if error {
            MessageLevel::Error
        } else {
            MessageLevel::Info
        })
        .show();
}

fn run_check(
    handle: &AppHandle,
    menu: &MenuItem<tauri::Wry>,
    dest: &Path,
    manual: bool,
    disabled: &Path,
) -> Result<()> {
    menu.set_text("Checking for updates…")?;
    let cache = handle.path().app_cache_dir()?.join("next-update");
    let Some(update) = release::check(&VERSION.parse()?, &cache, || {
        let _ = menu.set_text("Downloading update…");
    })?
    else {
        if manual {
            notice(&format!("Pulse RN {VERSION} is up to date."), false);
        }
        return Ok(());
    };
    if !manual && disabled.exists() {
        return Ok(());
    }
    menu.set_text("Update ready")?;
    let choice = MessageDialog::new()
        .set_title("Pulse RN update ready")
        .set_description(format!(
            "Pulse RN {} is ready to install. Restarting briefly pauses recording. Your saved sessions stay on this computer.\n\nChoose Later to keep working and install from Inspector → Check for updates.",
            update.version
        ))
        .set_buttons(MessageButtons::OkCancelCustom(RESTART.into(), "Later".into()))
        .show();
    if choice == MessageDialogResult::Custom(RESTART.into()) || choice == MessageDialogResult::Ok {
        menu.set_text("Installing update…")?;
        if let Err(e) = install::install(&update, dest) {
            notice(
                &format!(
                    "Could not install Pulse RN. Make sure the app is in a writable folder.\n{e}"
                ),
                true,
            );
            return Ok(());
        }
        let _ = fs::remove_file(cache);
        handle.request_restart();
    }
    Ok(())
}

pub fn attach(app: &App, menu: &Submenu<tauri::Wry>) -> tauri::Result<()> {
    let Some(dest) = install::destination() else {
        return Ok(());
    };
    let disabled = app.path().app_config_dir()?.join("disable-auto-updates");
    let check = MenuItem::with_id(app, "check-update", CHECK, true, None::<&str>)?;
    let auto = CheckMenuItem::with_id(
        app,
        "auto-update",
        "Automatic updates",
        true,
        !disabled.exists(),
        None::<&str>,
    )?;
    menu.append_items(&[
        &tauri::menu::PredefinedMenuItem::separator(app)?,
        &check,
        &auto,
    ])?;
    // Only native menu events and this timer can start an update. No HTTP
    // routes, webview privileges, background services or child CLI required.
    let (tx, rx) = mpsc::sync_channel(1);
    let flag = disabled.clone();
    app.on_menu_event(move |_, event| match event.id().as_ref() {
        "check-update" => {
            let _ = tx.try_send(());
        }
        "auto-update" => {
            let Ok(enabled) = auto.is_checked() else {
                return;
            };
            let saved = if enabled {
                fs::remove_file(&flag)
            } else {
                fs::create_dir_all(flag.parent().unwrap()).and_then(|_| fs::write(&flag, b""))
            };
            if saved.is_err() {
                let _ = auto.set_checked(!enabled);
                notice("Unable to save the update preference.", true);
            }
        }
        _ => {}
    });
    let handle = app.handle().clone();
    thread::Builder::new()
        .name("pulse-updates".into())
        .spawn(move || {
            let mut wait = Duration::from_secs(6);
            loop {
                let manual = match rx.recv_timeout(wait) {
                    Ok(()) => true,
                    Err(RecvTimeoutError::Disconnected) => return,
                    Err(RecvTimeoutError::Timeout) => false,
                };
                wait = Duration::from_secs(24 * 60 * 60);
                if !manual && disabled.exists() {
                    continue;
                }
                let _ = check.set_enabled(false);
                if let Err(err) = run_check(&handle, &check, &dest, manual, &disabled) {
                    eprintln!("Pulse RN update: {err}");
                    if manual {
                        notice(
                            &format!("Could not update Pulse RN {VERSION}.\n{err}"),
                            true,
                        );
                    }
                }
                let _ = check.set_text(CHECK);
                let _ = check.set_enabled(true);
            }
        })?;
    Ok(())
}
