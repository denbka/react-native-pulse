# Расширения Pulse RN

## Плагин внутри приложения

`pulse.use` получает функцию и передаёт ей [публичный Agent](../agent/index.d.ts). Верните функцию очистки, если плагин создаёт подписки. Метод `use` вернёт отписку, а `stop` автоматически очистит оставшиеся подписки.

```js
const unsubscribe = pulse?.use(({metric, state, captureError}) => {
  const remove = cache.onChange(event => {
    metric('Catalog cache', 'Items', event.count, 'items')
    state('Catalog cache', 'refresh', {count: event.count})
    if (event.error) captureError(event.error, 'Catalog cache')
  })
  return remove
})
```

Числа появятся в **Plugins**, изменения в **State**, исключения в **Errors**. Ещё один [самодостаточный пример](../examples/plugin.js) измеряет задержки таймера. Произвольный код из полученного JSON в интерфейсе инспектора не выполняется.

### Контракт v1

```js
const uninstall = pulse?.install({
  id: 'cache',
  api: 1,
  setup({ metric, state, error }) {
    metric('Items', cache.size, 'items')
    return cache.onChange(event => {
      if (event.error) error(event.error)
      else state('refresh', { count: event.count })
    })
  }
})
```

Установите уникальный id по шаблону `^[a-z][a-z0-9._-]{0,47}$`. Верните из setup функцию очистки или undefined. JS-плагины выполняются с правами приложения. Для локального числового расчёта в интерфейсе инспектора есть [пример WASM](../plugins/frame-ms.wat). Экспортируйте `analyze(startupMs, meanMemoryMiB, avgFps, meanScreenMs)` с числовым результатом. Пропуски передаются как NaN. Импорты запрещены, размер модуля до 64 КиБ, время работы в Web Worker ограничено 1,5 с.

## Внешний плагин по HTTP

Базовый адрес по умолчанию — `http://127.0.0.1:7391/api/v1`. Для записи отправляйте UTF-8 JSON с `Content-Type: application/json`. Клиентом может быть локальный процесс на любом языке. Сервер не предоставляет межсайтовый доступ для сторонних веб-страниц. Авторизации нет. Считайте все данные доступными локальным процессам. Плагин должен маскировать конфиденциальную информацию **до** отправки.

```sh
curl -fsS http://127.0.0.1:7391/api/v1/events \
  -H 'Content-Type: application/json' \
  --data-binary '{
    "session":{"id":"example-001","build":"1.0.0","device":"test rig","source":"custom"},
    "events":[
      {"type":"startup","at":810,"kind":"cold","ms":810},
      {"type":"sample","at":1000,"memory":84.5,"fps":57},
      {"type":"metric","at":1100,"plugin":"Cache","name":"Hits","value":43,"unit":"items"}
    ]
  }'
```

Успешный ответ содержит `{"accepted":3}` и может содержать `mock` для RN. Повтор с тем же ID добавляет новые события. Автоматического удаления дублей нет. Используйте отдельный ID на запуск. Для дополнения текущей RN-сессии можно передать объект `pulse.session` вместе с событиями внешнего плагина. Из ответа `GET /sessions` берите только `id`, `build`, `device`, `source`. Имя сборки, устройство и источник фиксируются при первой записи.

| Метод | Путь относительно /api/v1 | Результат |
|---|---|---|
| GET | `/sessions` | Массив записей с `created` и `updated` в Unix мс и номером пакета `revision`. Признак `active` равен `true`, если текущий процесс принял события этой сессии за последние 15 секунд. В новой базе возвращается пустой массив |
| GET | `/summary/{id}` | Объект `{session,summary}` |
| GET | `/rows/{id}/{type}` | До 96 кратких строк для network, state, storage, error или socket. Ответ содержит `total`, `anchor` и `events`. Передавайте тот же `anchor` и смещение `offset` при прокрутке. Новые записи не двигают строки, вытеснение старых уменьшает `total` |
| GET | `/rows/{id}/network?method=failed&q=timeout` | Поиск `q` по JSON сохранённых событий, включая тела. Фильтр `method` принимает HTTP-метод или `failed` для статуса 0 или от 400. Для state и storage доступен `name` |
| GET | `/event/{id}/{seq}` | Одно полное событие по номеру `seq`. Ответ 404, если запись вытеснена или принадлежит другой сессии |
| GET | `/endpoints/{id}` | До 25 частых сочетаний метода и URL без параметров запроса с числом вызовов и средним временем |
| GET | `/events/{id}/{type}` | До 50 событий от последних записанных к более ранним. Каждое содержит дополнительный `seq` |
| GET | `/events/{id}/render?name=ProductCard` | История компонента по точному имени с URL-кодированием |
| GET | `/activity/{id}?at=1200` | До 12 последних событий state, screen, network и error в диапазоне от 700 до 1200 мс включительно |
| GET | `/analysis/{id}` | Предупреждения, тенденции, связи действий и рендеров, группы ошибок и хранилищ |
| GET | `/timeline/{id}?from=0&to=10000&kind=render` | До 100 событий по времени, параметры необязательны. Для следующей страницы передайте `after` из ответа |
| GET | `/events/{id}/storage?name=Auth` | Фильтр по имени хранилища. Для state фильтрует по plugin |
| GET | `/vault/{id}/keychain` или `/vault/{id}/keystore` | Снимки в events и наблюдаемые вызовы в operations |
| GET | `/profile/{id}` и `/plugins` | Дерево профиля и каталог расширений соответственно |
| GET | `/runs?ids=ID1,ID2` | Метрики отдельных запусков для автоматизации |
| POST | `/import/{id}/cpu` или `/import/{id}/crash?at=1200` | application/octet-stream, до 16 МиБ. Для аварии at — время в мс от старта сессии |
| POST | `/mock/{id}` | JSON до 16 КиБ, например `{"method":"GET","url":"https://example.test","status":503,"delay":50,"body":{}}`. JSON `null` снимает правило. Для применения в fetch нужен `allowMocks: true` |
| POST | `/events` | Атомарное добавление от 1 до 512 событий, максимум 512 КиБ в запросе |
| DELETE | `/sessions/{id}` | Удаление сессии вместе с событиями |

У страницы событий форма `{events, before}`. Пока `before` не равен `null`, добавляйте возвращённое число как параметр `?before=123` или `&before=123` к тому же запросу. События упорядочены по записи в базу. Для совмещения по времени используйте `at`.

Для ID разрешены буквы ASCII, цифры, дефис и подчёркивание, длина от 1 до 96. Префикс `demo-` зарезервирован. Источники записи — `rn`, `android` и `custom`. Метки должны быть непустыми, до 256 байт, без управляющих символов. Неверный пакет отклоняется целиком. Основные статусы ошибок — 400 для данных, 403 для запрещённого доступа, 404 для неизвестного маршрута или сессии, 413 для превышения лимита, 415 для неподходящего Content-Type.

## Поля событий

Каждое событие содержит `type` и `at`, целое число миллисекунд от старта сессии от 0 до 1 000 000 000. Длительности `ms` неотрицательные. Отсутствующие измерения передавайте как `null`. Произвольные дополнительные поля верхнего уровня не поддерживаются.

| type | Остальные поля | Число последних записей на сессию |
|---|---|---:|
| startup | `kind` — название способа измерения, `ms` | 1 |
| sample | `memory` в МиБ и/или `fps` от 0 до 1000 | 7200 |
| screen | `name`, `ms` | 2000 |
| render | `name`, `instance` и `commit` как целые без знака, `phase` равна `mount` или `update`, `ms` или `null`, `reasons` — массив до 16 меток, опционально `detail: {parent,self_ms,refs}` | 20000 |
| network | `method`, `url`, числовой `status`, `ms`, объекты `request` и `response` с `headers` и `body` | 5 000 |
| error | `name`, `message`, `stack` как строка или `null` | 500 |
| state | `plugin`, `name`, `changes` в формате JSON | 500 |
| metric | `plugin`, `name`, число `value` и строка `unit` до 32 байт | 2000 |
| storage | `area` (storage, keychain, keystore), `name`, `operation`, `key`, `ms`, `ok`, `size`, `value`. Для двух защищённых областей размер и значение должны быть null | 500 |
| keychain, keystore | `source`, `count`, `available`, `rows` до 100 строк метаданных с полями name, kind и необязательными protection, algorithm, bits, auth | 20 каждого вида |
| socket | `url`, `direction` (open, close, in, out), `body` | 500 |
| dropped | `count` — положительное целое, количество событий, пропущенных агентом | 2000 |

Лимиты применяются отдельно к каждому типу в каждой сессии. Для очистки старых сессий используйте **Sessions**. В сводке `evicted` отражает число записей, удалённых из-за лимитов, `dropped` — сумму доступных уведомлений агента о потерях. Сводка пересчитывается по сохранившимся событиям. В `samples` лежат тройки `[at, memory, fps]`, в `screens` и `renders` данные сгруппированы по именам. Для `metrics` ключом служит комбинация плагина, имени и единиц измерения. Примеры ответов и граничных условий есть в [тестах API](../tests/api.test.js).
