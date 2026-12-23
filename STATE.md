# Состояние работы

В локальной сборке доступна [установка из окна Pulse](docs/portable.md#подключение-из-окна-pulse) или [один вызов вручную](README.md#connect-a-react-native-app). Режим, источники и фильтры меняются в окне Pulse. Используйте вместе агент и окно из этого дерева. Настройки доступа по-прежнему задаёт приложение.

[Чтение групп ключей](reports/product-loop-g003-i006.md) · [Типы MMKV](reports/product-loop-g003-i005.md) · [Значения Keychain и Keystore](reports/product-loop-g003-i004.md) · [MMKV и подключение персиста](reports/product-loop-g003-i003.md) · [Большие значения](reports/product-loop-g003-i002.md) · [Содержимое Redux и Query](reports/product-loop-g003-i001.md) · [Слайсы Redux](reports/product-loop-g002-i006.md) · [Возврат связи](reports/product-loop-g002-i005.md) · [Настройки другого устройства](reports/product-loop-g002-i004.md) · [Первая запись](reports/product-loop-g002-i003.md) · [Подключение Android](reports/product-loop-g002-i002.md) · [Установка и проверка на Hermes](reports/product-loop-g002-i001.md) · [Первый цикл из шести итераций](reports/product-loop-g001-i006.md) · [Решения по функциям](research/features.md) · [Метрики](METRICS.md) · [Перед выпуском](BACKLOG.md)

Контекст и этапы хранятся в [отчётах](reports/). Локальный журнал `.product-loop/state.json` исключён из Git. В чистой копии сверить последнюю запись с кодом и локальными проверками. Публикация в этот цикл не входит.

<!-- product-loop:begin -->
## Product Loop

- **Цель** — Показывать разработчику содержимое всех слайсов Redux и ключи со значениями подключённых хранилищ в дев-сборке. Убрать фильтры из приложения, дать управление из Pulse, подключать разные MMKV и произвольные адаптеры сохранения без собственного кода обхода.
- **Статус** — active
- **Узел** — Code Review
- **Итераций начато** — 6
- **Следующий шаг** — Проверить изменения на дефекты, риски и совместимость
- **Последний переход** — Тесты пройдены? → Code Review
- **Последние тесты** — npm run test:storage, test:state, test:ui, test:live-hermes, typecheck, нативное окно WebKit, настоящий MMKV через JSI, отдельная проверка примера сайта и три сборки справочника.
<!-- product-loop:end -->
