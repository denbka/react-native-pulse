# Архитектура

## Запуск и границы

| Путь | Ответственность и проверка |
| --- | --- |
| `src/main.rs`, `src/lib.rs` | CLI и один локальный HTTP-сервер для CLI и Tauri. Сборка через `cargo build --locked`. Запуск с изоляцией данных через `PULSE_DB=:memory: PULSE_PORT=0 cargo run --locked -- serve`. |
| `src/ui/` | WebView без отдельного сборщика. Rust встраивает статические файлы и объединяет модули в `/app.js`. URL ресурсов после переноса из `ui/` прежние. |
| `src/model.rs`, `src/store.rs`, `src/presence.rs`, `src/preview.rs` | Проверка входа, история SQLite, доступность устройств, одноразовые снимки в памяти. Снимки доступны окну по IPC. [Контракт HTTP](docs/api.md). |
| `agent/` | Корень npm-пакета, типы и необязательный адаптер Reanimated. Metro разрешает локальные импорты статически. При добавлении модуля обновить список файлов npm и сборку `standalone_agent`. |
| `desktop/`, `native/secure/` | Отдельный crate Tauri со своим build.rs, SDK с нативной автолинковкой. Пути заданы упаковщиком и SDK. `cargo build --locked --manifest-path desktop/Cargo.toml` собирает десктоп. |
| `tests/` | Node-тесты модулей и интеграций, сценарий реального окна `tests/desktop-smoke.js` для `desktop/target/debug/pulse-rn-desktop --smoke-test`. Rust-тесты внутренних структур остаются рядом с закрытыми модулями. |
| `plugins/`, `examples/`, `ci/`, `scripts/` | Каталог SDK, потребители, пороги CI и сборка. Стабильные пути используются в переносимой поставке. |

После `npm ci --ignore-scripts` запустить `npm run typecheck` и выбрать затронутые сценарии через `node --test --test-name-pattern='…' tests/api.test.js`. Перед HTTP-проверкой пересобрать CLI, иначе тест запустит прежний бинарник. Для Rust использовать `cargo test --locked <имя_модуля>`. Проверенная среда — Node 22 и Rust 1.100.1. Rust 1.86 не поддерживает используемый здесь Vec::extract_if.

Публичные руководства и лендинг собираются отдельно в ReactNativePerformanceInspector-docs. [Критерии ранней версии](docs/roadmap.md) оставлены для истории. Текущие этапы указаны в [плане](ROADMAP.md).

<!-- product-loop:begin -->
## Product Loop

- **Подход** — ui/* → src/ui/*, desktop/smoke.js → tests/desktop-smoke.js. Обновить include, импорты, packaging и фильтр CI. Оставить агент npm, нативный модуль и Tauri на публичных путях.
- **Откат** — Откатить коммит переноса целиком. Внешние URL, схемы SQLite, имена SDK и архивов не меняются.
- **Карта проекта** — ui/* → src/ui/*, desktop/smoke.js → tests/desktop-smoke.js. Пакеты SDK и Tauri остаются на прежних путях.
<!-- product-loop:end -->
