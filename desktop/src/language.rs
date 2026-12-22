use std::sync::atomic::{AtomicU8, Ordering};
use tauri::{menu::Submenu, State, Wry};

static LANGUAGE: AtomicU8 = AtomicU8::new(0);

pub fn msg<'a>(en: &'a str, ru: &'a str, de: &'a str) -> &'a str {
    match LANGUAGE.load(Ordering::Relaxed) {
        1 => ru,
        2 => de,
        _ => en,
    }
}

pub fn check_label() -> &'static str {
    msg(
        "Check for updates…",
        "Проверить обновления…",
        "Nach Updates suchen…",
    )
}

#[tauri::command]
pub fn language(menu: State<'_, Submenu<Wry>>, locale: String) {
    let lang = match locale.as_str() {
        "ru" => 1,
        "de" => 2,
        "en" => 0,
        _ => return,
    };
    LANGUAGE.store(lang, Ordering::Relaxed);
    let _ = menu.set_text(msg("Inspector", "Инспектор", "Inspektor"));
    for (id, label) in [
        (
            "connect",
            msg("Connect app…", "Подключить приложение…", "App verbinden…"),
        ),
        ("settings", msg("Settings…", "Настройки…", "Einstellungen…")),
        (
            "refresh",
            msg(
                "Reload inspector",
                "Перезагрузить инспектор",
                "Inspektor neu laden",
            ),
        ),
        (
            "data",
            msg(
                "Show data folder",
                "Показать папку данных",
                "Datenordner anzeigen",
            ),
        ),
        (
            "sdk",
            msg(
                "Show SDK and examples",
                "Открыть SDK и примеры",
                "SDK und Beispiele anzeigen",
            ),
        ),
        (
            "downloads",
            msg("Show downloads", "Показать загрузки", "Downloads anzeigen"),
        ),
        ("check-update", check_label()),
        (
            "auto-update",
            msg(
                "Automatic updates",
                "Автообновления",
                "Automatische Updates",
            ),
        ),
    ] {
        let Some(item) = menu.get(id) else { continue };
        if let Some(text) = item.as_menuitem() {
            if text.is_enabled().unwrap_or(false) {
                let _ = text.set_text(label);
            }
        } else if let Some(check) = item.as_check_menuitem() {
            let _ = check.set_text(label);
        }
    }
}
