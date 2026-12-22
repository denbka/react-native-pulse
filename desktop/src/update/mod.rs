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
use super::language::{check_label, msg};

fn notice(text: &str, error: bool) {
    MessageDialog::new()
        .set_title(msg(
            "Pulse RN updates",
            "Обновления Pulse RN",
            "Pulse RN-Updates",
        ))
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
    menu.set_text(msg(
        "Checking for updates…",
        "Проверка обновлений…",
        "Suche nach Updates…",
    ))?;
    let cache = handle.path().app_cache_dir()?.join("next-update");
    let Some(update) = release::check(&VERSION.parse()?, &cache, || {
        let _ = menu.set_text(msg(
            "Downloading update…",
            "Загрузка обновления…",
            "Update wird geladen…",
        ));
    })?
    else {
        if manual {
            notice(
                &format!(
                    "Pulse RN {VERSION} {}",
                    msg("is up to date.", "уже обновлена.", "ist aktuell.")
                ),
                false,
            );
        }
        return Ok(());
    };
    if !manual && disabled.exists() {
        return Ok(());
    }
    menu.set_text(msg("Update ready", "Обновление готово", "Update verfügbar"))?;
    let restart = msg(
        "Install and restart",
        "Установить и перезапустить",
        "Installieren und neu starten",
    );
    let choice = MessageDialog::new()
        .set_title(msg("Pulse RN update ready","Обновление Pulse RN готово","Pulse RN-Update bereit"))
        .set_description(format!("Pulse RN {} {}",update.version,msg(
        "is ready to install. Restarting briefly pauses recording. Your recordings stay on this computer. Choose Later to install from the Inspector menu.",
        "готова к установке. Во время перезапуска запись ненадолго прервётся. Сохранённые сессии останутся на компьютере. Если нажмёте «Позже», обновление можно установить из меню «Инспектор».",
        "ist bereit. Der Neustart unterbricht die Aufzeichnung kurz. Deine Aufnahmen bleiben erhalten. Mit „Später“ kannst du das Update über das Menü „Inspektor“ installieren.")))
        .set_buttons(MessageButtons::OkCancelCustom(restart.into(), msg("Later","Позже","Später").into()))
        .show();
    if choice == MessageDialogResult::Custom(restart.into()) || choice == MessageDialogResult::Ok {
        menu.set_text(msg(
            "Installing update…",
            "Установка обновления…",
            "Update wird installiert…",
        ))?;
        if let Err(e) = install::install(&update, dest) {
            notice(
                &format!(
                    "{}\\n{e}",
                    msg(
                        "Could not install Pulse RN. Make sure the app is in a writable folder.",
                        "Не удалось установить Pulse RN. Проверьте права на запись в папку.",
                        "Installation fehlgeschlagen. Prüfe die Schreibrechte für den Ordner."
                    )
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
    let check = MenuItem::with_id(app, "check-update", check_label(), true, None::<&str>)?;
    let auto = CheckMenuItem::with_id(
        app,
        "auto-update",
        msg(
            "Automatic updates",
            "Автообновления",
            "Automatische Updates",
        ),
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
                notice(
                    msg(
                        "Unable to save the update preference.",
                        "Не удалось сохранить настройку обновлений.",
                        "Update-Einstellung konnte nicht gespeichert werden.",
                    ),
                    true,
                );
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
                            &format!(
                                "{} Pulse RN {VERSION}.\\n{err}",
                                msg(
                                    "Could not update",
                                    "Не удалось обновить",
                                    "Update fehlgeschlagen für"
                                )
                            ),
                            true,
                        );
                    }
                }
                let _ = check.set_text(check_label());
                let _ = check.set_enabled(true);
            }
        })?;
    Ok(())
}
