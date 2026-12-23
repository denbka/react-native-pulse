"use strict";
// The English UI text is the fallback. Translations are static, never applied
// to captured payloads, user identifiers, source files or stack traces.
const translations = {
  "Read matching keys as": [
    "Прочитать найденные ключи как",
    "Gefundene Schlüssel lesen als",
  ],
  "Original value": ["Исходное значение", "Originalwert"],
  "Stored text": ["Исходный текст", "Gespeicherter Text"],
  Number: ["Число", "Zahl"],
  Boolean: ["Логическое", "Wahrheitswert"],
  Bytes: ["Байты", "Bytes"],
  Auto: ["Авто", "Auto"],
  "Read as": ["Прочитать как", "Lesen als"],
  "MMKV returns the same data for false and empty text. Choose a type to read this key.":
    [
      "MMKV возвращает одинаковые данные для false и пустой строки. Выберите тип для чтения этого ключа.",
      "MMKV liefert für false und leeren Text dieselben Daten. Wähle einen Typ für diesen Schlüssel.",
    ],
  "Choose a key to read its value. Refresh reloads the key list.": [
    "Выберите ключ, чтобы увидеть значение. Кнопка «Обновить» заново загрузит список ключей.",
    "Wähle einen Schlüssel, um seinen Wert zu lesen. „Aktualisieren“ lädt die Schlüsselliste neu.",
  ],
  "Show values": ["Показать значения", "Werte anzeigen"],
  "Hide values": ["Скрыть значения", "Werte ausblenden"],
  "All stores": ["Все хранилища", "Alle Speicher"],
  "Search all keys": ["Искать по всем ключам", "Alle Schlüssel durchsuchen"],
  Keys: ["Ключи", "Schlüssel"],
  "Expand entries": ["Развернуть записи", "Einträge aufklappen"],
  "Collapse entries": ["Свернуть записи", "Einträge zuklappen"],
  Back: ["Назад", "Zurück"],
  "All entries": ["Все записи", "Alle Einträge"],
  "Starting at": ["С позиции", "Ab Position"],
  "Go to index": ["К индексу", "Zum Index"],
  "Array index": ["Индекс массива", "Array-Index"],
  "Open value": ["Открыть значение", "Wert öffnen"],
  "Next page": ["Следующая страница", "Nächste Seite"],
  "This entry is no longer available.": [
    "Запись больше недоступна.",
    "Dieser Eintrag ist nicht mehr verfügbar.",
  ],
  "Open a value or go to the next page to see more.": [
    "Откройте значение или перейдите на следующую страницу, чтобы увидеть остальные данные.",
    "Öffne einen Wert oder gehe zur nächsten Seite, um mehr zu sehen.",
  ],
  "Only skipped events reported": [
    "Только отчёт о пропусках",
    "Nur ausgelassene Ereignisse gemeldet",
  ],
  "Open State": ["Открыть состояние", "Zustand öffnen"],
  "Values hidden by the app": [
    "Значения скрыты приложением",
    "Werte durch die App ausgeblendet",
  ],
  Slices: ["Слайсы", "Slices"],
  "Expand slices": ["Развернуть слайсы", "Slices aufklappen"],
  "Collapse slices": ["Свернуть слайсы", "Slices zuklappen"],
  "Recording filters limit this tree.": [
    "Дерево ограничено фильтрами записи.",
    "Aufnahmefilter schränken diesen Baum ein.",
  ],
  "Edit paths": ["Изменить пути", "Pfade bearbeiten"],
  "Copy from another device": [
    "Скопировать с другого устройства",
    "Von einem anderen Gerät kopieren",
  ],
  "Copy the mode, switches and Pulse filters into this draft. This device keeps its own access rules and Remember setting.":
    [
      "В черновик попадут режим, переключатели и фильтры Pulse. Ограничения приложения и выбор «Запомнить» на этом устройстве сохранятся.",
      "Übernimm Modus, Schalter und Pulse-Filter in diesen Entwurf. Zugriffsregeln und die Auswahl zum Speichern bleiben auf diesem Gerät erhalten.",
    ],
  "The draft changed. Your edits were kept.": [
    "Черновик изменился. Ваши правки сохранены в нём.",
    "Der Entwurf wurde geändert. Deine Änderungen bleiben erhalten.",
  ],
  "Could not copy settings. Check the source device and try again.": [
    "Не удалось скопировать настройки. Проверьте связь с выбранным устройством и повторите попытку.",
    "Einstellungen konnten nicht kopiert werden. Prüfe das Quellgerät und versuche es erneut.",
  ],
  "Still waiting?": ["Приложение не появилось?", "Die App fehlt noch?"],
  "Check that Metro loads the selected entry file and __DEV__ is true.": [
    "Проверьте, что Metro загружает выбранную точку входа, а __DEV__ имеет значение true.",
    "Prüfe, ob Metro die gewählte Einstiegsdatei lädt und __DEV__ den Wert true hat.",
  ],
  "The agent must reach 127.0.0.1:{0}. If the port changed, update the agent or the manual endpoint.":
    [
      "Агенту нужен доступ к 127.0.0.1:{0}. Если порт изменился, обновите агент или укажите новый адрес при ручной настройке.",
      "Der Agent muss 127.0.0.1:{0} erreichen. Hat sich der Port geändert, aktualisiere den Agenten oder passe die Adresse im Code an.",
    ],
  "Check the Android port with ADB. A physical iPhone needs a tunnel to this computer.":
    [
      "Для Android проверьте порт через ADB. Для физического iPhone нужен туннель к компьютеру.",
      "Prüfe den Android-Port mit ADB. Ein echtes iPhone braucht einen Tunnel zu diesem Computer.",
    ],
  "Events received": ["События получены", "Ereignisse empfangen"],
  "Waiting for the first event": [
    "Ожидание первого события",
    "Warten auf das erste Ereignis",
  ],
  "Recording controls need a compatible local development agent.": [
    "Для управления записью нужен совместимый агент отладочной сборки с локальным подключением.",
    "Zur Steuerung der Aufnahme ist ein kompatibler Entwicklungsagent mit lokaler Verbindung erforderlich.",
  ],
  "Try an action in the app or choose a source in Recording.": [
    "Выполните действие в приложении или выберите источник в настройках записи.",
    "Führe eine Aktion in der App aus oder wähle unter „Aufnahme“ eine Quelle.",
  ],
  "Open session": ["Открыть сессию", "Sitzung öffnen"],
  "Connected apps": ["Подключённые приложения", "Verbundene Apps"],
  "Reopen the development app to resume the live connection. Saved sessions are still available.":
    [
      "Снова запустите отладочную сборку, чтобы восстановить связь. Сохранённые сессии по-прежнему доступны.",
      "Öffne den Entwicklungsbuild erneut, um die Verbindung wiederherzustellen. Gespeicherte Sitzungen bleiben verfügbar.",
    ],
  "The live session changed. Select the app again.": [
    "Текущая сессия изменилась. Выберите приложение ещё раз.",
    "Die laufende Sitzung hat sich geändert. Wähle die App erneut aus.",
  ],
  "Check Android devices": ["Проверить Android", "Android-Geräte prüfen"],
  "Manual ADB command": ["Команда ADB для терминала", "Manueller ADB-Befehl"],
  "Port {0} is free.": ["Порт {0} свободен.", "Port {0} ist frei."],
  "Port {0} is ready. Start the development app to connect its agent.": [
    "Порт {0} готов. Запустите отладочную сборку для подключения агента.",
    "Port {0} ist bereit. Starte die App im Entwicklungsmodus, um den Agenten zu verbinden.",
  ],
  "Port {0} leads elsewhere. Check adb reverse --list. Pulse kept the existing route.":
    [
      "Порт {0} ведёт на другой адрес. Проверьте adb reverse --list. Pulse сохранил прежний маршрут.",
      "Port {0} zeigt auf ein anderes Ziel. Prüfe adb reverse --list. Die bestehende Weiterleitung bleibt erhalten.",
    ],
  "Could not verify the port. Refresh before trying again.": [
    "Проверить порт не удалось. Обновите список перед повторной попыткой.",
    "Port konnte nicht bestätigt werden. Aktualisiere die Liste vor dem nächsten Versuch.",
  ],
  "Update Android SDK Platform-Tools to select this device.": [
    "Чтобы выбрать это устройство, обновите Android SDK Platform-Tools.",
    "Aktualisiere Android SDK Platform-Tools, um dieses Gerät auszuwählen.",
  ],
  "Unlock the phone and allow USB debugging, then refresh.": [
    "Разблокируйте устройство, разрешите отладку по USB и обновите список.",
    "Entsperre das Gerät, erlaube USB-Debugging und aktualisiere die Liste.",
  ],
  "Device offline. Reconnect it or wait for the emulator to start.": [
    "Устройство недоступно. Подключите его заново или дождитесь запуска эмулятора.",
    "Gerät offline. Verbinde es erneut oder warte, bis der Emulator gestartet ist.",
  ],
  "ADB not found. Install Android SDK Platform-Tools and reopen Pulse.": [
    "ADB не найден. Установите Android SDK Platform-Tools и перезапустите Pulse.",
    "ADB nicht gefunden. Installiere Android SDK Platform-Tools und starte Pulse neu.",
  ],
  "The device list changed. Refresh and choose a device again.": [
    "Список устройств изменился. Обновите его и выберите устройство ещё раз.",
    "Geräteliste hat sich geändert. Aktualisiere die Liste und wähle das Gerät erneut aus.",
  ],
  "ADB timed out. Check the USB connection and refresh.": [
    "ADB не ответил вовремя. Проверьте USB-подключение и обновите список.",
    "Zeitüberschreitung bei ADB. Prüfe die USB-Verbindung und aktualisiere die Liste.",
  ],
  "An Android check is in progress. Refresh in a moment.": [
    "Проверка Android ещё идёт. Обновите список чуть позже.",
    "Die Android-Prüfung läuft noch. Aktualisiere die Liste gleich noch einmal.",
  ],
  "Could not read the port. Check adb devices -l and USB permissions.": [
    "Нет доступа к порту. Проверьте adb devices -l и разрешения USB.",
    "Port konnte nicht geprüft werden. Prüfe adb devices -l und die USB-Berechtigungen.",
  ],
  "Start an emulator or connect a phone with USB debugging enabled, then refresh.":
    [
      "Запустите эмулятор или подключите телефон с включённой отладкой по USB и обновите список.",
      "Starte einen Emulator oder verbinde ein Telefon mit aktivem USB-Debugging und aktualisiere die Liste.",
    ],
  "Forward port": ["Пробросить порт", "Port weiterleiten"],
  "Checking Android port…": [
    "Проверяю порт Android…",
    "Android-Port wird geprüft…",
  ],
  "iOS Simulator connects directly to the local server.": [
    "Симулятор iOS подключается к локальному серверу напрямую.",
    "Der iOS-Simulator verbindet sich direkt mit dem lokalen Server.",
  ],
  "Remove other Pulse imports from this entry file before uninstalling. You can still update the agent.":
    [
      "Перед удалением уберите другие импорты Pulse из точки входа. Обновить агент можно уже сейчас.",
      "Entferne vor der Deinstallation weitere Pulse-Importe aus der Einstiegsdatei. Du kannst den Agenten weiterhin aktualisieren.",
    ],
  "Choose entry file…": ["Выбрать точку входа…", "Einstiegsdatei wählen…"],
  "Connect a React Native project": [
    "Подключите проект React Native",
    "React-Native-Projekt verbinden",
  ],
  "Select the entry file Metro loads, usually index.js or index.ts. Review one new line and a local copy of the agent before saving.":
    [
      "Выберите файл, который первым загружает Metro, обычно index.js или index.ts. Перед сохранением вы увидите новую строку и список файлов агента.",
      "Wähle die Datei, die Metro zuerst lädt, meist index.js oder index.ts. Prüfe vor dem Speichern die neue Zeile und die lokalen Agentendateien.",
    ],
  "Use the same file to update or remove the agent. Package files and lockfiles stay unchanged.":
    [
      "Для обновления или удаления выберите тот же файл. Pulse не меняет package.json и файлы фиксации версий.",
      "Wähle zum Aktualisieren oder Entfernen dieselbe Datei. package.json und Sperrdateien bleiben unverändert.",
    ],
  "Select an editable JS or TS entry file up to 1 MiB outside node_modules. Linked files are skipped.":
    [
      "Выберите обычный файл JS или TS размером до 1 МиБ вне node_modules. Ссылки на файлы не поддерживаются.",
      "Wähle eine JS- oder TS-Datei bis 1 MiB außerhalb von node_modules. Verknüpfungen werden übersprungen.",
    ],
  "Choose a file inside an app whose package.json has a name and a React Native or Expo dependency.":
    [
      "Выберите файл внутри приложения. В его package.json должны быть имя и зависимость react-native или expo.",
      "Wähle eine Datei in einer App, deren package.json einen Namen und eine Abhängigkeit von react-native oder expo enthält.",
    ],
  "Pulse is already referenced in this project. Keep the existing setup and start the dev build.":
    [
      "В проекте уже есть подключение Pulse. Сохраните его и запустите отладочную сборку.",
      "Dieses Projekt verweist bereits auf Pulse. Behalte die Einrichtung bei und starte den Entwicklungsbuild.",
    ],
  "The entry line or pulse-rn folder does not match the generated files. Review your changes before trying again.":
    [
      "Строка подключения или содержимое папки pulse-rn отличается от созданного мастером. Проверьте изменения и повторите попытку.",
      "Der Eintrag oder der Ordner pulse-rn weicht von den erzeugten Dateien ab. Prüfe die Änderungen und versuche es erneut.",
    ],
  "This preview expired or the project changed. Choose the file again to review it.":
    [
      "Проект изменился или план устарел. Выберите файл заново и проверьте изменения.",
      "Die Vorschau ist abgelaufen oder das Projekt hat sich geändert. Wähle die Datei erneut und prüfe sie.",
    ],
  "Setup stopped during a file change. Check the entry file, pulse-rn folder and any .pulse-rn-backup folders before continuing.":
    [
      "Запись прервалась. Проверьте точку входа, папку pulse-rn и папки .pulse-rn-backup перед продолжением.",
      "Beim Schreiben ist ein Fehler aufgetreten. Prüfe die Einstiegsdatei, pulse-rn und alle Ordner .pulse-rn-backup, bevor du fortfährst.",
    ],
  "Could not access the project. Check file permissions or use manual setup.": [
    "Нет доступа к проекту. Проверьте права на файлы или подключите агент вручную.",
    "Kein Zugriff auf das Projekt. Prüfe die Dateirechte oder richte den Agenten manuell ein.",
  ],
  "Remove this agent?": [
    "Удалить агент из проекта?",
    "Diesen Agenten entfernen?",
  ],
  "Review changes": ["Проверьте изменения", "Änderungen prüfen"],
  "Agent update available": [
    "Можно обновить агент",
    "Update für den Agenten verfügbar",
  ],
  "Agent already installed": [
    "Агент уже установлен",
    "Agent bereits installiert",
  ],
  "This removes the shown line and four files. Check other imports first. Saved sessions stay in Pulse.":
    [
      "Pulse удалит указанную строку и четыре файла. Сначала проверьте импорты в других файлах. История сессий сохранится.",
      "Die angezeigte Zeile und vier Dateien werden entfernt. Prüfe zuerst andere Importe. Gespeicherte Sitzungen bleiben in Pulse erhalten.",
    ],
  "Only development builds start the agent. Use test data. Pulse does not mask tokens or passwords.":
    [
      "Агент запускается только в отладочной сборке. Используйте тестовые данные. Pulse не скрывает токены и пароли.",
      "Der Agent startet nur im Entwicklungsbuild. Nutze Testdaten. Pulse maskiert weder Tokens noch Passwörter.",
    ],
  "The local agent or port differs. Update the generated files and keep the same project ID.":
    [
      "Агент или порт изменился. При обновлении файлов идентификатор проекта сохранится.",
      "Agent oder Port weichen ab. Beim Aktualisieren der Dateien bleibt die Projekt-ID erhalten.",
    ],
  "Run your development build to start recording.": [
    "Запустите отладочную сборку для начала записи.",
    "Starte den Entwicklungsbuild für die Aufnahme.",
  ],
  "Remove agent": ["Удалить агент", "Agent entfernen"],
  "Install agent": ["Установить агент", "Agent installieren"],
  "Update agent": ["Обновить агент", "Agent aktualisieren"],
  "Use the agent in your code": [
    "Как использовать агент в коде",
    "Agent im Code verwenden",
  ],
  "Import the existing instance next to your entry file. Adjust the relative path in other files.":
    [
      "Рядом с точкой входа импортируйте уже созданный экземпляр. Для других файлов измените относительный путь.",
      "Importiere die vorhandene Instanz neben der Einstiegsdatei. Passe in anderen Dateien den relativen Pfad an.",
    ],
  "Waiting for the app": ["Ожидание приложения", "Warten auf die App"],
  "Reload your development build once. Pulse will show the device here when it connects.":
    [
      "Перезагрузите отладочную сборку один раз. После подключения устройство появится здесь.",
      "Lade den Entwicklungsbuild einmal neu. Sobald die App verbunden ist, erscheint das Gerät hier.",
    ],
  "Agent removed. Reload the app to finish disconnecting.": [
    "Агент удалён. Перезагрузите приложение, чтобы завершить отключение.",
    "Agent entfernt. Lade die App neu, um die Verbindung zu beenden.",
  ],
  "Agent ready": ["Агент готов", "Agent bereit"],
  "Debug Hermes without the agent": [
    "Отладка Hermes без агента",
    "Hermes ohne Agent debuggen",
  ],
  Integrations: ["Интеграции", "Integrationen"],
  "Browse integrations": ["Открыть интеграции", "Integrationen ansehen"],
  "Find an integration": ["Найти интеграцию", "Integration suchen"],
  "View example": ["Показать пример", "Beispiel ansehen"],
  "Use the pulse instance returned by start(). Attach each adapter once.": [
    "Используйте объект pulse, который вернул start(). Подключайте каждый адаптер один раз.",
    "Verwende die von start() zurückgegebene pulse-Instanz. Binde jeden Adapter einmal ein.",
  ],
  "Use the local API to read sessions or send events from another tool.": [
    "Через локальный API можно читать сессии и отправлять события из других инструментов.",
    "Über die lokale API kannst du Sitzungen lesen und Ereignisse aus anderen Tools senden.",
  ],
  "Read-only storage": ["Снимок хранилища", "Speicheransicht"],
  "Custom state": ["Свой источник состояния", "Eigene Zustandsquelle"],
  "Native metadata": ["Системные метаданные", "Native Metadaten"],
  "Plugin SDK": ["SDK плагинов", "Plugin-SDK"],
  "Off · {0}": ["Выключено · {0}", "Aus · {0}"],
  "Locked by the app · {0}": [
    "Запрещено приложением · {0}",
    "Von der App gesperrt · {0}",
  ],
  "Set up recording": ["Настроить запись", "Aufnahme einrichten"],
  "Interact with a component to see updates. Check the component filter in Recording.":
    [
      "Взаимодействуйте с компонентом. Проверьте фильтр компонентов в настройках записи.",
      "Interagiere mit einer Komponente. Prüfe den Komponentenfilter in den Aufnahmeeinstellungen.",
    ],
  "Open a new WebSocket connection after enabling recording.": [
    "Включите запись WebSocket и откройте новое соединение.",
    "Öffne nach dem Aktivieren der Aufnahme eine neue WebSocket-Verbindung.",
  ],
  "Body recording was off for this request.": [
    "При отправке этого запроса запись тел была выключена.",
    "Bei dieser Anfrage war die Aufzeichnung der Inhalte deaktiviert.",
  ],
  "Repeat the request to capture a new body.": [
    "Повторите запрос для записи тела.",
    "Wiederhole die Anfrage, um den Inhalt aufzuzeichnen.",
  ],
  "Standalone matches this inspector. Older npm agents may start in Inspect and require code changes to switch modes.":
    [
      "Агент Standalone совместим с этим окном. Старые npm-агенты могут начинать с Inspect и требуют правки кода для смены режима.",
      "Standalone passt zu dieser Version. Ältere npm-Agenten können in Inspect starten und erfordern zum Umschalten Codeänderungen.",
    ],
  "Estimated JS frame interval": [
    "Интервал кадров JS",
    "JS-Bildintervall (ca.)",
  ],
  "Estimated frame interval": ["Интервал кадров", "Bildintervall (ca.)"],
  "Fetch mocking is unavailable for this session.": [
    "Подмена fetch в этой сессии недоступна.",
    "In dieser Sitzung ist kein Fetch-Mock verfügbar.",
  ],
  "Pass screenListeners to the stack navigator. Open a screen to record its transition.":
    [
      "Передайте screenListeners навигатору стека. Перейдите на экран, чтобы измерить длительность перехода.",
      "Übergib screenListeners an den Stack-Navigator. Öffne eine Ansicht, um die Übergangsdauer zu messen.",
    ],
  "With the npm agent and Reanimated, render this component once near the root. Enable Startup and FPS in Recording.":
    [
      "Для npm-агента с Reanimated добавьте компонент один раз у корня приложения. Включите «Запуск и FPS» в настройках записи.",
      "Rendere diese Komponente beim npm-Agenten mit Reanimated einmal nahe der Wurzel. Aktiviere „Start und FPS“ in der Aufnahme.",
    ],
  "Add this middleware to configureStore. Open State to search Redux slices. Dispatch an action to see it in Timeline.":
    [
      "Добавьте middleware в configureStore. Найдите слайс Redux в разделе «Состояние». Выполните действие и проверьте его в ленте.",
      "Füge die Middleware zu configureStore hinzu. Suche im Bereich „Zustand“ nach Redux-Slices. Löse eine Aktion aus und prüfe sie in der Zeitachse.",
    ],
  "Pass a store and a name. Change a field and check the live tree.": [
    "Передайте стор и его имя. Измените поле и откройте дерево состояния.",
    "Übergib einen Store und einen Namen. Ändere ein Feld und prüfe den aktuellen Zustand.",
  ],
  "Pass the query client. Run a query or mutation to check its status.": [
    "Передайте клиент и выполните запрос или мутацию, чтобы увидеть статус.",
    "Übergib den Query-Client. Starte eine Abfrage oder Mutation und prüfe ihren Status.",
  ],
  "Choose one line per store. Read original values in pages of 128 keys. Choose JSON to expand a stored string.":
    [
      "Выберите одну строку для каждого хранилища. На странице видно до 128 исходных значений. Выберите JSON, чтобы раскрыть строку как дерево.",
      "Wähle eine Zeile pro Speicher. Jede Seite zeigt bis zu 128 Originalwerte. Wähle JSON, um einen Text als Baum anzuzeigen.",
    ],
  "Provide only the fields you need, without wrapping operations or listing all keys.":
    [
      "Передайте только нужные поля. Методы хранилища и полный список ключей для этого не нужны.",
      "Gib nur die benötigten Felder frei. Methoden und andere Schlüssel bleiben unberührt.",
    ],
  "Return a snapshot for the live tree. Call the returned cleanup function when the store closes.":
    [
      "Верните снимок состояния. При закрытии стора вызовите полученную функцию отписки.",
      "Gib eine Momentaufnahme für die Live-Ansicht zurück. Rufe beim Schließen des Stores die Abmeldefunktion auf.",
    ],
  "Pass spy for actions and a snapshot reader for live values.": [
    "Передайте spy для действий и функцию чтения для дерева значений.",
    "Übergib spy für Aktionen und eine Lesefunktion für die Live-Werte.",
  ],
  "Pass the active store and the atom to watch. Give each atom its own label.":
    [
      "Передайте активный стор и атом для наблюдения. Дайте каждому атому отдельное имя.",
      "Übergib den aktiven Store und das gewünschte Atom. Gib jedem Atom einen eigenen Namen.",
    ],
  "Watch a query and its variables. Update the normalized cache to see the result.":
    [
      "Укажите запрос и переменные. Обновите нормализованный кэш, чтобы увидеть результат.",
      "Wähle eine Abfrage und ihre Variablen aus. Aktualisiere den normalisierten Cache, um das Ergebnis zu sehen.",
    ],
  "Pass an actor and trigger a transition.": [
    "Передайте актор и вызовите переход.",
    "Übergib einen Actor und löse einen Übergang aus.",
  ],
  "Pass the form instance. Change a field to inspect validation errors and state.":
    [
      "Передайте экземпляр формы. Измените поле, чтобы проверить состояние и ошибки валидации.",
      "Übergib das Formular. Ändere ein Feld, um Zustand und Validierungsfehler zu prüfen.",
    ],
  "Pass an app adapter with getAllKeys and getItem. Select a key in Keychain on iOS or Keystore on Android to see its test value.":
    [
      "Передайте адаптер приложения с getAllKeys и getItem. Выберите ключ в Keychain на iOS или Keystore на Android, чтобы увидеть тестовое значение.",
      "Übergib einen App-Adapter mit getAllKeys und getItem. Wähle in Keychain unter iOS oder Keystore unter Android einen Schlüssel, um den Testwert zu sehen.",
    ],
  "Install the optional pulse-rn-secure-metadata module and rebuild the native app. Call from an async function.":
    [
      "Установите дополнительный модуль pulse-rn-secure-metadata и пересоберите приложение. Вызовите из асинхронной функции.",
      "Installiere das optionale Modul pulse-rn-secure-metadata und erstelle einen neuen nativen Build. Rufe es in einer asynchronen Funktion auf.",
    ],
  "Register a named metric. Return a cleanup function from setup to release resources on stop.":
    [
      "Зарегистрируйте свою метрику. Для освобождения ресурсов при остановке верните функцию очистки из setup.",
      "Registriere einen eigenen Messwert. Gib in setup eine Funktion zurück, die beim Beenden Ressourcen freigibt.",
    ],
  Recording: ["Запись", "Aufnahme"],
  "Saved recording profiles": [
    "Сохранённые профили записи",
    "Gespeicherte Aufnahmeprofile",
  ],
  "No saved profiles. Choose Remember in Recording to reuse settings for an app and device.":
    [
      "Нет сохранённых профилей. Включите «Запомнить» в настройках записи для нужного приложения и устройства.",
      "Keine gespeicherten Profile. Aktiviere in der Aufnahme das Speichern für die gewünschte App und das Gerät.",
    ],
  "Reset profile for {0}": [
    "Сбросить профиль для {0}",
    "Profil für {0} zurücksetzen",
  ],
  "Reset saved profile?": [
    "Сбросить сохранённый профиль?",
    "Gespeichertes Profil zurücksetzen?",
  ],
  "Pulse will forget these settings and restore the app defaults on this device. Recordings will stay in Sessions.":
    [
      "Pulse удалит профиль и вернёт настройки приложения для этого устройства. Записи останутся в разделе «Сессии».",
      "Pulse löscht das Profil und stellt die App-Vorgaben für dieses Gerät wieder her. Aufnahmen bleiben unter Sitzungen erhalten.",
    ],
  "Could not reset. Refresh the list and check the profile.": [
    "Не удалось сбросить настройки. Обновите список и проверьте профиль.",
    "Zurücksetzen fehlgeschlagen. Aktualisiere die Liste und prüfe das Profil.",
  ],
  Performance: ["Производительность", "Leistung"],
  "Startup and FPS": ["Запуск и FPS", "Start und FPS"],
  "JS delays": ["Задержки JS", "JS-Verzögerungen"],
  "Automatic errors": ["Сбор ошибок", "Fehler automatisch erfassen"],
  "Only HTTP and HTTPS": ["Только HTTP и HTTPS", "Nur HTTP und HTTPS"],
  "HTTP and socket bodies": [
    "Тела HTTP и сообщений WebSocket",
    "HTTP- und WebSocket-Inhalte",
  ],
  "Actions in Timeline": ["Действия в ленте", "Aktionen in der Zeitachse"],
  "Values in Timeline": ["Значения в ленте", "Werte in der Zeitachse"],
  "Live state tree": ["Текущее состояние", "Aktueller Zustandsbaum"],
  "Operations in Timeline": ["Операции в ленте", "Vorgänge in der Zeitachse"],
  "Live storage tree": ["Содержимое хранилищ", "Aktuelle Speichereinträge"],
  "Live Keychain and Keystore": [
    "Значения Keychain и Keystore",
    "Werte aus Keychain und Keystore",
  ],
  "Recording filters": ["Фильтры записи", "Aufnahmefilter"],
  "Separate entries with commas. Empty fields allow everything the app permits.":
    [
      "Перечислите значения через запятую. Пустое поле оставляет только ограничения приложения.",
      "Einträge durch Kommas trennen. Bei leeren Feldern gelten nur die Vorgaben der App.",
    ],
  "Component names": ["Имена компонентов", "Komponentennamen"],
  "Skip URLs containing": [
    "Пропускать URL с текстом",
    "URLs mit diesem Text auslassen",
  ],
  "Live state paths": [
    "Пути в текущем состоянии",
    "Pfade im aktuellen Zustand",
  ],
  "Use * at either end of a name. Redux.cart.** selects a whole slice. In paths, * matches one segment and # a numeric index. Paths disable values in Timeline.":
    [
      "В начале или конце имени можно поставить *. Redux.cart.** выбирает весь слайс. В пути * заменяет один сегмент, а # — числовой индекс. При выборе путей значения состояния в ленте не сохраняются.",
      "Bei Namen ist * am Anfang und Ende möglich. Redux.cart.** wählt den ganzen Slice aus. In Pfaden steht * für ein Segment und # für einen numerischen Index. Pfadfilter deaktivieren Zustandswerte in der Zeitachse.",
    ],
  "Requests and timing": ["Запросы и замеры", "Anfragen und Messwerte"],
  "Bodies, renders and state": [
    "Тела, рендеры и состояние",
    "Inhalte, Renderings und Zustand",
  ],
  "Render costs and references": [
    "Стоимость рендера и ссылки",
    "Renderzeiten und Referenzen",
  ],
  "Locked by the app. Its filters always apply.": [
    "Заблокировано приложением. Его фильтры действуют всегда.",
    "Von der App gesperrt. Ihre Filter gelten immer.",
  ],
  "Only new events change. Reopen sockets to capture them. Use test data. Values are not redacted.":
    [
      "Настройки действуют на новые события. Для записи WebSocket откройте соединение заново. Используйте тестовые данные, значения не маскируются.",
      "Gilt für neue Ereignisse. Öffne WebSockets erneut. Nutze Testdaten, die Werte werden nicht maskiert.",
    ],
  "Remember for {0} on this device": [
    "Запомнить для {0} на этом устройстве",
    "Für {0} auf diesem Gerät speichern",
  ],
  "This session only. Set appId to remember settings across reloads.": [
    "Только для этой сессии. Чтобы запомнить настройки после перезагрузки, укажите appId.",
    "Nur für diese Sitzung. Gib appId an, um die Einstellungen über Neustarts hinweg zu speichern.",
  ],
  "Use app defaults": [
    "Сбросить до настроек приложения",
    "App-Vorgaben wiederherstellen",
  ],
  "Active · {0}": ["Действует · {0}", "Aktiv · {0}"],
  "Unavailable in this runtime · {0}": [
    "В этой среде недоступно · {0}",
    "In dieser Umgebung nicht verfügbar · {0}",
  ],
  "Settings changed. Reopen Recording.": [
    "Настройки изменились. Снова откройте «Запись».",
    "Einstellungen geändert. Öffne „Aufnahme“ erneut.",
  ],
  "Import JSON": ["Импорт JSON", "JSON importieren"],
  "Export JSON": ["Экспорт JSON", "JSON exportieren"],
  "Use up to 32 entries of 160 characters per filter and 24 KiB in total.": [
    "До 32 значений по 160 символов на фильтр и 24 КиБ в сумме.",
    "Bis zu 32 Einträge mit je 160 Zeichen pro Filter und 24 KiB insgesamt.",
  ],
  "These settings are already selected.": [
    "Эти параметры уже выбраны.",
    "Diese Einstellungen sind bereits ausgewählt.",
  ],
  "Profile loaded. Review it before applying.": [
    "Профиль загружен. Проверьте параметры перед применением.",
    "Profil geladen. Prüfe es vor dem Anwenden.",
  ],
  "Choose a valid Pulse recording profile up to 24 KiB.": [
    "Выберите профиль записи Pulse размером до 24 КиБ.",
    "Wähle ein gültiges Pulse-Aufnahmeprofil mit höchstens 24 KiB.",
  ],
  "Could not save. Check the connection and reopen Recording.": [
    "Не удалось сохранить. Проверьте соединение и снова откройте «Запись».",
    "Speichern fehlgeschlagen. Prüfe die Verbindung und öffne „Aufnahme“ erneut.",
  ],
  "Connect a compatible development agent on localhost and follow its live session.":
    [
      "Подключите совместимый агент в отладочной сборке через localhost и откройте текущую сессию.",
      "Verbinde einen kompatiblen Entwicklungsagenten über localhost und öffne die Live-Sitzung.",
    ],
  "The live session changed. Reopen Recording.": [
    "Текущая сессия сменилась. Снова откройте «Запись».",
    "Die Live-Sitzung hat sich geändert. Öffne „Aufnahme“ erneut.",
  ],
  "Live inspection is off for this source. Check Recording and app permissions.":
    [
      "Просмотр текущих данных отключён. Проверьте настройки записи и ограничения приложения.",
      "Live-Ansicht für diese Quelle deaktiviert. Prüfe die Aufnahme und die App-Vorgaben.",
    ],
  "2 · Start once in the entry file": [
    "2 · Запустите один раз в точке входа",
    "2 · Einmal in der Einstiegsdatei starten",
  ],
  "Reload once and select your device. Open Recording to switch from Light to Inspect or Profile without a reload.":
    [
      "Перезагрузите приложение один раз и выберите устройство. В разделе «Запись» переключайтесь с Light на Inspect или Profile без перезапуска.",
      "Lade die App einmal neu und wähle dein Gerät. Wechsle unter „Aufnahme“ von Light zu Inspect oder Profile, ohne erneut zu laden.",
    ],
  "Optional · Screen timings": [
    "Дополнительно · Время открытия экранов",
    "Optional · Ladezeiten von Ansichten",
  ],
  "Average JS FPS": ["Средний JS FPS", "Ø JS FPS"],
  "Average UI FPS": ["Средний UI FPS", "Ø UI FPS"],
  "Latest sample": ["Последний замер", "Letzte Messung"],
  Minimum: ["Минимум", "Minimum"],
  "Last 60 seconds": ["Последние 60 секунд", "Letzte 60 Sekunden"],
  "JS FPS counts requestAnimationFrame callbacks over about one second. UI FPS uses a separate Reanimated callback. The two threads can run at different rates.":
    [
      "JS FPS считает вызовы requestAnimationFrame примерно за секунду. UI FPS измеряется отдельно через Reanimated. Частота двух потоков может различаться.",
      "JS FPS zählt requestAnimationFrame-Aufrufe über etwa eine Sekunde. UI FPS wird separat über Reanimated gemessen. Die Raten können voneinander abweichen.",
    ],
  "Mount PulseUIFrames in a development build to measure UI FPS.": [
    "Для замера UI FPS добавьте PulseUIFrames в отладочную сборку.",
    "Für UI FPS die Komponente PulseUIFrames im Entwicklungsbuild einbinden.",
  ],
  "Memory samples are unavailable from this runtime.": [
    "Среда выполнения не передаёт данные о памяти.",
    "Die Laufzeitumgebung liefert keine Speicherdaten.",
  ],
  "Session summary": ["Сводка сессии", "Sitzungsübersicht"],
  socket: ["WebSocket", "WebSocket"],
  "Current state": ["Текущее состояние", "Aktueller Zustand"],
  "Available in a live desktop session.": [
    "Доступно при подключении приложения к Pulse RN на компьютере.",
    "In einer aktiven Desktop-Sitzung verfügbar.",
  ],
  "No live response. Check the agent version and connection.": [
    "Нет ответа. Проверьте подключение и версию агента.",
    "Keine Antwort. Prüfe Verbindung und Agentenversion.",
  ],
  "Waiting for the agent…": ["Ожидание агента…", "Warte auf den Agenten…"],
  "Live state is disabled in the agent.": [
    "Просмотр текущего состояния отключён в агенте.",
    "Die Live-Ansicht des Zustands ist im Agenten deaktiviert.",
  ],
  "Update the agent to 0.6.0 or later to inspect secure storage.": [
    "Для просмотра защищённых хранилищ обновите агент до версии 0.6.0 или новее.",
    "Aktualisiere den Agenten auf Version 0.6.0 oder neuer, um geschützte Speicher einzusehen.",
  ],
  "Collapse a branch before opening another.": [
    "Сверните одну из веток, чтобы открыть другую.",
    "Klappe zuerst einen anderen Zweig zu.",
  ],
  "The snapshot is too large to display in full.": [
    "Снимок слишком большой, показана только часть дерева.",
    "Der Schnappschuss ist zu groß für eine vollständige Anzeige.",
  ],
  "Waiting for a read or write through this library.": [
    "Прочитайте или запишите значение через эту библиотеку.",
    "Warte auf einen Lese- oder Schreibvorgang über diese Bibliothek.",
  ],
  "No store connected. Add pulse.redux to your middleware or register a state adapter, then reload the app.":
    [
      "Стор не подключён. Добавьте pulse.redux в middleware или подключите адаптер состояния и перезагрузите приложение.",
      "Kein Store verbunden. Ergänze pulse.redux in der Middleware oder verbinde einen Zustandsadapter und lade die App neu.",
    ],
  "Current library entries": [
    "Текущие записи библиотек",
    "Aktuelle Einträge der Bibliotheken",
  ],
  Refresh: ["Обновить", "Aktualisieren"],
  "Hide value": ["Скрыть значение", "Wert ausblenden"],
  "Show value": ["Показать значение", "Wert anzeigen"],
  "Filter keys and values": [
    "Поиск по ключам и значениям",
    "Schlüssel und Werte filtern",
  ],
  "Live only": ["Без записи", "Nur live"],

  "Memory & FPS": ["Память и FPS", "Speicher & FPS"],
  Insights: ["Подсказки", "Hinweise"],
  Timeline: ["События", "Zeitachse"],
  Profiler: ["Профилировщик", "Profiler"],
  "Auto CPU profiling": [
    "Автопрофилирование CPU",
    "Automatisches CPU-Profiling",
  ],
  "Start profiling": ["Включить", "Profiling starten"],
  "Select the Hermes app running this session. Sampling adds overhead. Captures stay in this window until you change sessions.":
    [
      "Выберите приложение Hermes для текущей сессии. Профилирование создаёт дополнительную нагрузку. Результаты останутся в этом окне до смены сессии.",
      "Wähle die Hermes-App dieser Sitzung. Die Aufzeichnung erhöht die Last. Ergebnisse bleiben bis zum Sitzungswechsel in diesem Fenster.",
    ],
  "Select the Metro target running this Pulse session.": [
    "Выберите в Metro приложение, в котором запущена эта сессия Pulse.",
    "Wähle in Metro die App, in der diese Pulse-Sitzung läuft.",
  ],
  "No timer signal. Update the Pulse agent and enable thread monitoring.": [
    "Нет сигнала таймера. Обновите агент Pulse и включите мониторинг JS (thread: true).",
    "Kein Timer-Signal. Aktualisiere den Pulse-Agenten und aktiviere die JS-Überwachung (thread: true).",
  ],
  "The app reloaded. Start profiling again.": [
    "Приложение перезагрузилось. Включите профилирование заново.",
    "Die App wurde neu geladen. Starte das Profiling erneut.",
  ],
  "Profiling stopped at a debugger pause.": [
    "Профилирование остановлено из-за паузы в отладчике.",
    "Das Profiling wurde bei einer Debugger-Pause beendet.",
  ],
  "CPU profiling unavailable. {0}": [
    "Профилирование CPU недоступно. {0}",
    "CPU-Profiling nicht verfügbar. {0}",
  ],
  "This source is no longer available.": [
    "Этот исходный файл больше недоступен.",
    "Diese Quelldatei ist nicht mehr verfügbar.",
  ],
  "No active CPU samples in this interval.": [
    "За этот интервал нет сэмплов активного кода.",
    "Keine aktiven CPU-Samples in diesem Zeitraum.",
  ],
  "Top functions by share of {0} samples during the delay. Each stack shows the most frequent call path.":
    [
      "Функции по доле сэмплов за время задержки. Всего сэмплов — {0}. Для каждой функции показан самый частый стек вызовов.",
      "Funktionen nach Anteil an {0} Samples während der Verzögerung. Jeder Stack zeigt den häufigsten Aufrufpfad.",
    ],
  Overview: ["Обзор", "Übersicht"],
  Sessions: ["Сессии", "Sitzungen"],
  Screens: ["Экраны", "Ansichten"],
  "Re-renders": ["Ререндеры", "Renderings"],
  Network: ["Сеть", "Netzwerk"],
  State: ["Состояние", "Zustand"],
  Storage: ["Хранилища", "Datenspeicher"],
  Errors: ["Ошибки", "Fehler"],
  Debugger: ["Отладчик", "Debugger"],
  "Request failed": ["Ошибка запроса", "Anfrage fehlgeschlagen"],
  "Copy failed": ["Не удалось скопировать", "Kopieren fehlgeschlagen"],
  Settings: ["Настройки", "Einstellungen"],
  "Visible screens": ["Видимые экраны", "Sichtbare Ansichten"],
  "Show all": ["Показать все", "Alle anzeigen"],
  "Choose which screens to show on this device. Recording continues for hidden screens.":
    [
      "Выберите экраны для этого устройства. Запись продолжится и для скрытых экранов.",
      "Wähle die sichtbaren Ansichten. Die Aufzeichnung läuft auch für ausgeblendete Ansichten weiter.",
    ],
  Workspace: ["Область работы", "Arbeitsbereich"],
  Developer: ["Разработка", "Entwicklung"],
  Inspector: ["Инспектор", "Inspektor"],
  Done: ["Готово", "Fertig"],
  Cancel: ["Отмена", "Abbrechen"],
  "Keep at least one screen visible.": [
    "Оставьте хотя бы один экран.",
    "Mindestens eine Ansicht muss sichtbar bleiben.",
  ],
  "Changes will last until reload.": [
    "Изменения действуют до перезагрузки.",
    "Änderungen gelten bis zum Neuladen.",
  ],
  "Quick start": ["Быстрый старт", "Schnellstart"],
  "Server online": ["Сервер доступен", "Server online"],
  Disconnected: ["Нет связи", "Getrennt"],
  "Toggle sidebar": ["Переключить боковую панель", "Seitenleiste umschalten"],
  "Connect app": ["Подключить", "App verbinden"],
  "Server offline": ["Сервер недоступен", "Server offline"],
  Connected: ["Подключено", "Verbunden"],
  "No agent traffic from this device": [
    "Нет сигналов от агента на этом устройстве",
    "Kein Signal vom Agenten auf diesem Gerät",
  ],
  "Return to the selected device": [
    "Вернуться к выбранному устройству",
    "Zum gewählten Gerät zurückkehren",
  ],
  "History · Follow live": ["Архив · К эфиру", "Verlauf · Zur Live-Ansicht"],
  "Pause updates": ["Остановить обновление", "Aktualisierung pausieren"],
  "Resume updates": ["Продолжить обновление", "Aktualisierung fortsetzen"],
  "Paused · Resume": ["Пауза · Продолжить", "Pause · Fortsetzen"],
  "Your session will show startup, memory, frame rate and screen timings.": [
    "Здесь появятся время запуска, память, частота кадров и время открытия экранов.",
    "Hier erscheinen Startzeit, Speicherverbrauch, Bildrate und Ladezeiten.",
  ],
  "Your recordings will appear here when the first event arrives.": [
    "Записи появятся после первого события.",
    "Nach dem ersten Ereignis erscheinen deine Aufnahmen hier.",
  ],
  "Pulse RN will look for performance issues in recorded events.": [
    "Pulse RN проверит события на признаки проблем с производительностью.",
    "Pulse RN untersucht die Ereignisse auf Leistungsprobleme.",
  ],
  "See requests, renders and state changes in the order they happen.": [
    "Здесь будут запросы, рендеры и изменения состояния в порядке их возникновения.",
    "Hier siehst du Anfragen, Renderings und Zustandsänderungen in zeitlicher Reihenfolge.",
  ],
  "Keep the app in the foreground to collect frame rate and available memory samples.":
    [
      "Оставьте приложение открытым для сбора частоты кадров и доступных замеров памяти.",
      "Lass die App im Vordergrund, um Bildrate und verfügbare Speicherwerte zu erfassen.",
    ],
  "Add the agent’s screenListeners to your navigator and open a screen.": [
    "Добавьте screenListeners агента в навигатор и откройте экран.",
    "Ergänze die screenListeners des Agenten im Navigator und öffne eine Ansicht.",
  ],
  "Connect MMKV or a persistence adapter to browse saved entries.": [
    "Подключите MMKV или адаптер персиста для просмотра сохранённых записей.",
    "Verbinde MMKV oder einen Persistenzadapter, um gespeicherte Einträge zu prüfen.",
  ],
  "Connect an app adapter to inspect Keychain entries.": [
    "Подключите адаптер приложения для просмотра записей Keychain.",
    "Verbinde einen App-Adapter für Keychain-Einträge.",
  ],
  "Connect an app adapter to inspect Keystore entries.": [
    "Подключите адаптер приложения для просмотра записей Keystore.",
    "Verbinde einen App-Adapter für Keystore-Einträge.",
  ],
  "Errors captured by the agent will appear here.": [
    "Здесь появятся ошибки, которые зафиксирует агент.",
    "Hier erscheinen die erfassten Fehler.",
  ],
  "Select a recording to import a CPU profile.": [
    "Выберите запись для импорта профиля CPU.",
    "Wähle zum Import eines CPU-Profils eine Aufnahme.",
  ],
  "Waiting for events": ["Ждём события", "Warte auf Ereignisse"],
  "No app connected": ["Приложение не подключено", "Keine App verbunden"],
  "The agent is connected.": ["Агент подключён.", "Der Agent ist verbunden."],
  "Start the Pulse RN agent in your development build.": [
    "Запустите агент Pulse RN в отладочной сборке.",
    "Starte den Pulse RN-Agenten im Entwicklungsbuild.",
  ],
  "Open saved sessions": [
    "Открыть сохранённые сессии",
    "Gespeicherte Sitzungen öffnen",
  ],
  "Select a device": ["Выбрать устройство", "Gerät auswählen"],
  Devices: ["Устройства", "Geräte"],
  "First JS frame": ["Первый кадр JS", "Erstes JS-Bild"],
  "Startup time": ["Время запуска", "Startzeit"],
  "JS heap": ["Куча JS", "JS-Heap"],
  "Process PSS": ["PSS процесса", "Prozess-PSS"],
  "Avg. memory": ["Средняя память", "Ø Speicher"],
  "UI frame rate": ["Частота кадров UI", "UI-Bildrate"],
  "JS frame rate": ["Частота кадров JS", "JS-Bildrate"],
  "Avg. FPS": ["Средний FPS", "Ø FPS"],
  "Screen open": ["Открытие экрана", "Ladezeit"],
  "Performance over time": ["Динамика показателей", "Leistungsverlauf"],
  Memory: ["Память", "Speicher"],
  "Frame rate": ["Частота кадров", "Bildrate"],
  ms: ["мс", "ms"],
  Component: ["Компонент", "Komponente"],
  Screen: ["Экран", "Ansicht"],
  Updates: ["Обновления", "Updates"],
  Opens: ["Открытия", "Aufrufe"],
  Mean: ["Среднее", "Mittel"],
  Mounts: ["Монтажи", "Mounts"],
  Total: ["Всего", "Gesamt"],
  "No matches": ["Нет совпадений", "Keine Treffer"],
  "View all": ["Показать все", "Alle anzeigen"],
  "Copy snippet": ["Скопировать", "Kopieren"],
  "Plugin metrics": ["Метрики плагинов", "Plugin-Messwerte"],
  Plugin: ["Плагин", "Plugin"],
  Metric: ["Метрика", "Messwert"],
  Samples: ["Замеры", "Messungen"],
  "Local HTTP API · v1": ["Локальный HTTP API · v1", "Lokale HTTP-API · v1"],
  "Hide matching…": ["Скрыть совпадения…", "Treffer ausblenden…"],
  "· Live": ["· В эфире", "· Live"],
  "Delete session": ["Удалить сессию", "Sitzung löschen"],
  Build: ["Сборка", "Build"],
  Device: ["Устройство", "Gerät"],
  Source: ["Источник", "Quelle"],
  Recorded: ["Записано", "Aufnahme"],
  Failed: ["Сбой", "Fehler"],
  "Older events have expired. Metrics reflect the retained history.": [
    "Старые события удалены. Расчёты учитывают сохранённую историю.",
    "Ältere Ereignisse sind abgelaufen. Die Messwerte beziehen sich auf die gespeicherten Daten.",
  ],
  "The agent dropped events. This report is incomplete.": [
    "Агент пропустил часть событий. Отчёт неполный.",
    "Der Agent hat Ereignisse verworfen. Der Bericht ist unvollständig.",
  ],
  "Export report": ["Экспорт отчёта", "Bericht exportieren"],
  "Select a component to see individual commits and likely triggers. Times include children and exclude mounts.":
    [
      "Выберите компонент для просмотра коммитов и вероятных причин обновлений. Время включает дочерние компоненты. Первичный рендер исключён.",
      "Wähle eine Komponente für Commits und mögliche Auslöser. Die Zeit umfasst Kinder und schließt Mounts aus.",
    ],
  "Times show mean opening duration. Select a screen for sample counts and p95.":
    [
      "Показано среднее время открытия. Выберите экран для просмотра числа замеров и p95.",
      "Angezeigt wird die mittlere Ladezeit. Wähle eine Ansicht für Anzahl und p95.",
    ],
  Close: ["Закрыть", "Schließen"],
  "No devices detected. Start your development app with the Pulse agent.": [
    "Устройств пока нет. Запустите отладочную сборку с агентом Pulse.",
    "Keine Geräte erkannt. Starte die Entwicklungs-App mit dem Pulse-Agenten.",
  ],
  "Connecting…": ["Подключение…", "Verbinden…"],
  Request: ["Запрос", "Anfrage"],
  Response: ["Ответ", "Antwort"],
  "No HTTP response received.": [
    "HTTP-ответ не получен.",
    "Keine HTTP-Antwort erhalten.",
  ],
  "No headers recorded.": ["Заголовки не записаны.", "Keine Header erfasst."],
  "The transport failed before receiving a response.": [
    "Соединение прервалось до получения ответа.",
    "Die Verbindung brach vor der Antwort ab.",
  ],
  "This response has no body.": [
    "У этого ответа нет тела.",
    "Diese Antwort enthält keinen Inhalt.",
  ],
  No: ["Нет", "Nein"],
  "Transport error": ["Ошибка соединения", "Verbindungsfehler"],
  "The request failed before an HTTP response arrived.": [
    "Запрос завершился до получения HTTP-ответа.",
    "Die Anfrage scheiterte vor der HTTP-Antwort.",
  ],
  "The agent did not record a separate message for this event.": [
    "Агент не записал отдельное сообщение для этого события.",
    "Der Agent hat keine eigene Meldung für dieses Ereignis erfasst.",
  ],
  "Stack trace": ["Стек вызовов", "Stacktrace"],
  "No stack trace recorded.": [
    "Стек вызовов не записан.",
    "Kein Stacktrace erfasst.",
  ],
  "Related request": ["Связанный запрос", "Zugehörige Anfrage"],
  Message: ["Сообщение", "Meldung"],
  "Network request": ["Сетевой запрос", "Netzwerkanfrage"],
  "Likely triggers from React DevTools. Select a row for preceding events. Timing alone does not establish cause.":
    [
      "Вероятные причины по данным React DevTools. Выберите строку, чтобы увидеть предыдущие события. Совпадение по времени не доказывает связь.",
      "Mögliche Auslöser aus React DevTools. Wähle eine Zeile für vorherige Ereignisse. Zeitliche Nähe allein belegt keine Ursache.",
    ],
  "Render phase": ["Фаза рендера", "Rendering-Phase"],
  "All phases": ["Все фазы", "Alle Phasen"],
  "Component absent from this session": [
    "Компонента нет в этой сессии",
    "Komponente fehlt in dieser Sitzung",
  ],
  "Render commits": ["Коммиты рендера", "Rendering-Commits"],
  "Commit #": ["Коммит №", "Commit #"],
  "Instance #": ["Экземпляр №", "Instanz #"],
  "Connect your app": ["Подключение приложения", "App verbinden"],
  "For breakpoints and stepping, open": [
    "Для точек останова и пошаговой отладки откройте раздел",
    "Für Haltepunkte und Einzelschritte öffne den",
  ],
  "with a Hermes development build running in Metro. You can skip the agent setup below.":
    [
      "с отладочной сборкой Hermes в Metro. Агент для этого не нужен.",
      "mit einem Hermes-Entwicklungsbuild in Metro. Dafür ist kein Agent erforderlich.",
    ],
  Standalone: ["Без npm", "Ohne npm"],
  "Run one setup command in your React Native project. Start the agent only once.":
    [
      "Выполните одну команду в проекте React Native. Запускайте агент только один раз.",
      "Führe einen Befehl im React-Native-Projekt aus. Starte den Agenten nur einmal.",
    ],
  "1 · Connect the development device": [
    "1 · Подключите устройство",
    "1 · Gerät verbinden",
  ],
  "For React Navigation stacks, pass the returned agent's screenListeners to the navigator. Use startScreen(name) for custom timings.":
    [
      "Для стеков React Navigation передайте screenListeners агента навигатору. Для своего таймера используйте startScreen(name).",
      "Übergib bei React Navigation die screenListeners an den Navigator. Nutze startScreen(name) für eigene Messungen.",
    ],
  "Use test data only. Pulse RN does not mask tokens or passwords. Even in light mode, URLs, headers and errors can expose credentials in recordings and exports.":
    [
      "Используйте только тестовые данные. Pulse RN не маскирует токены и пароли. Даже в режиме light они могут попасть в записи и экспорт из URL, заголовков и сообщений об ошибках.",
      "Nutze nur Testdaten. Pulse RN maskiert weder Tokens noch Passwörter. Selbst im Modus light können Zugangsdaten aus URLs, Headern und Fehlermeldungen in Aufzeichnungen und Exporten erscheinen.",
    ],
  "Opening debugger…": ["Открываем отладчик…", "Debugger öffnen…"],
  "Loading device…": ["Загружаем устройство…", "Gerät laden…"],
  "Latest ↓": ["К новым ↓", "Aktuell ↓"],
  "Inspector offline. Retrying…": [
    "Нет связи с инспектором. Повторяем…",
    "Inspektor offline. Neuer Versuch…",
  ],
  "Delete session?": ["Удалить сессию?", "Sitzung löschen?"],
  "Copied to clipboard": ["Скопировано", "In Zwischenablage kopiert"],
  "Previous 500 ms": ["Предыдущие 500 мс", "Vorherige 500 ms"],
  "No recorded state, network, error or screen events.": [
    "Нет событий состояния, сети, ошибок или экранов.",
    "Keine Zustands-, Netzwerk-, Fehler- oder Ansichtsereignisse.",
  ],
  "High priority": ["Высокий приоритет", "Hohe Priorität"],
  Review: ["Проверить", "Prüfen"],
  "Distinct errors": ["Разные ошибки", "Fehlergruppen"],
  "Automatic findings": ["Результаты анализа", "Automatische Analyse"],
  "Current session": ["Текущая сессия", "Aktuelle Sitzung"],
  "No thresholds exceeded in retained events.": [
    "В сохранённых событиях пороги не превышены.",
    "Keine Grenzwerte überschritten.",
  ],
  "These checks highlight patterns worth investigating. The report uses only retained events.":
    [
      "Подсказки указывают, что стоит проверить. Отчёт учитывает только сохранённые события.",
      "Die Hinweise zeigen mögliche Probleme. Der Bericht nutzt die gespeicherten Ereignisse.",
    ],
  "Event type": ["Тип события", "Ereignistyp"],
  "All events": ["Все события", "Alle Ereignisse"],
  From: ["От", "Von"],
  End: ["Конец", "Ende"],
  To: ["До", "Bis"],
  Apply: ["Применить", "Anwenden"],
  Reset: ["Сбросить", "Zurücksetzen"],
  "Peak process PSS": ["Пик PSS процесса", "Max. Prozess-PSS"],
  "Peak sampled memory": ["Пик памяти", "Max. Speicher"],
  "UI frames/s": ["Кадры UI/с", "UI-Bilder/s"],
  "JS frames/s": ["Кадры JS/с", "JS-Bilder/s"],
  "Missed deadlines": ["Пропуски кадров", "Frist verpasst"],
  "Delays ≥ 50 ms": ["Задержки ≥ 50 мс", "Verzögerung ≥ 50 ms"],
  "Memory & resource checkpoints": [
    "Контрольные точки памяти и ресурсов",
    "Messpunkte für Speicher und Ressourcen",
  ],
  "Use pulse.checkpoint('After close') on each pass through a flow.": [
    "При каждом проходе вызывайте pulse.checkpoint('After close').",
    "Rufe bei jedem Durchlauf pulse.checkpoint('After close') auf.",
  ],
  "HWUI missed deadlines": ["Пропуски кадров HWUI", "Verpasste HWUI-Fristen"],
  "JS event loop delays": [
    "Задержки цикла событий JS",
    "Verzögerung der JS-Ereignisschleife",
  ],
  Time: ["Время", "Zeit"],
  Delay: ["Задержка", "Verzögerung"],
  "Nearby activity": ["События рядом", "Zeitnahe Ereignisse"],
  Renders: ["Рендеры", "Renderings"],
  Marker: ["Метка", "Markierung"],
  "max {0}": ["макс. {0}", "max. {0}"],
  "latest · {0}": ["последнее · {0}", "zuletzt · {0}"],
  "Activity covers the last timer interval (100 ms plus the delay). Timing alone cannot establish the cause.":
    [
      "Для каждой задержки показаны события с предыдущего срабатывания таймера (100 мс плюс задержка). Совпадение по времени не доказывает причину.",
      "Die Ereignisse stammen aus dem jeweiligen Timer-Intervall (100 ms plus Verzögerung). Zeitliche Nähe allein belegt keine Ursache.",
    ],
  "No nearby events. Check a CPU profile.": [
    "Нет событий рядом. Проверьте профиль CPU.",
    "Keine zeitnahen Ereignisse. Prüfe ein CPU-Profil.",
  ],
  "The longest render was {0}, including its children.": [
    "Дольше всего рендерился {0}. Время включает дочерние компоненты.",
    "Das längste Rendering entfiel auf {0}, einschließlich der untergeordneten Komponenten.",
  ],
  "Check what triggered the render of {0}.": [
    "Проверьте, что вызвало рендер {0}.",
    "Prüfe, was das Rendering von {0} ausgelöst hat.",
  ],
  "Check subscribers to {0}.": [
    "Проверьте подписчиков на {0}.",
    "Prüfe die Abonnenten von {0}.",
  ],
  "Check whether {0} runs synchronously.": [
    "Проверьте, выполняется ли {0} синхронно.",
    "Prüfe, ob {0} synchron ausgeführt wird.",
  ],
  "Check the stack trace for {0}.": [
    "Проверьте стек вызовов для ошибки {0}.",
    "Prüfe den Stacktrace für {0}.",
  ],
  "Check response processing on the JS thread.": [
    "Проверьте обработку ответа в потоке JS.",
    "Prüfe die Verarbeitung der Antwort im JS-Thread.",
  ],
  "Check for synchronous JS work, app suspension or debugger pauses.": [
    "Проверьте синхронные операции JS, приостановку приложения и паузы в отладчике.",
    "Prüfe synchrone JS-Aufgaben, eine angehaltene App und Pausen im Debugger.",
  ],
  "No samples of this type in the session.": [
    "В сессии нет таких замеров.",
    "Keine Messwerte dieses Typs.",
  ],
  "Frames are from Android gfxinfo. Deadlines require FrameDeadline in the device trace.":
    [
      "Данные кадров из Android gfxinfo. Для анализа нужно поле FrameDeadline в трассировке устройства.",
      "Bilddaten aus Android gfxinfo. Die Analyse erfordert FrameDeadline im Geräteprotokoll.",
    ],
  "A delayed timer may also reflect suspension or debugger activity. Rising checkpoints are a retention signal, not proof of a leak.":
    [
      "На таймер могут влиять паузы и отладчик. Рост значений стоит проверить, но он сам по себе не доказывает утечку.",
      "Pausen oder der Debugger können Timer verzögern. Steigende Werte sind ein Hinweis, aber kein Beleg für ein Speicherleck.",
    ],
  "HTTP filter": ["Фильтр HTTP", "HTTP-Filter"],
  "All responses": ["Все ответы", "Alle Antworten"],
  "Visible error sources": ["Источники ошибок", "Fehlerquellen"],
  "Local JS": ["Локальные JS", "Lokales JS"],
  Console: ["Консоль", "Konsole"],
  Native: ["Нативные", "Nativ"],
  Direction: ["Направление", "Richtung"],
  "All directions": ["Оба направления", "Alle Richtungen"],
  "HAR · all requests": ["HAR · все запросы", "HAR · alle Anfragen"],
  "Top endpoints": ["Частые запросы", "Häufige Anfragen"],
  "Remove mock": ["Убрать подмену", "Mock entfernen"],
  "Action → subsequent component updates": [
    "Действие → обновления компонентов",
    "Aktion → nachfolgende Updates",
  ],
  "Closest preceding action within 150 ms. Timing suggests a relationship, not causation.":
    [
      "Ближайшее действие за предыдущие 150 мс. Связь нужно проверить отдельно.",
      "Letzte Aktion innerhalb von 150 ms. Zeitliche Nähe allein belegt keine Ursache.",
    ],
  "No updates in the correlation window.": [
    "В этом интервале обновлений нет.",
    "Keine Updates im Zeitfenster.",
  ],
  "Operations by store": ["Операции по хранилищам", "Vorgänge je Speicher"],
  "ms total": ["мс всего", "ms gesamt"],
  "Copy cURL": ["Скопировать cURL", "cURL kopieren"],
  "Mock fetch": ["Подменить fetch", "Fetch simulieren"],
  "Rule queued · requires allowMocks and a new batch": [
    "Правило ожидает новой отправки событий и allowMocks",
    "Regel wartet auf allowMocks und die nächste Übertragung",
  ],
  "ms avg": ["мс в среднем", "ms im Mittel"],
  "No requests yet.": ["Запросов пока нет.", "Noch keine Anfragen."],
  "Copied · review before replaying": [
    "Скопировано · проверьте перед запуском",
    "Kopiert · vor der Ausführung prüfen",
  ],
  "Exact method and URL, one rule per session. Requires allowMocks: true. Status 0 simulates offline. Use test data only.":
    [
      "Точные метод и URL, одно правило на сессию. Требуется allowMocks: true. Статус 0 имитирует отсутствие сети. Используйте тестовые данные.",
      "Exakte Methode und URL, eine Regel pro Sitzung. Erfordert allowMocks: true. Status 0 simuliert fehlendes Netz. Nutze Testdaten.",
    ],
  Status: ["Статус", "Status"],
  "Delay, ms": ["Задержка, мс", "Verzögerung, ms"],
  "Set mock": ["Применить", "Mock setzen"],
  "Invalid JSON": ["Некорректный JSON", "Ungültiges JSON"],
  Library: ["Библиотека", "Bibliothek"],
  "All libraries": ["Все библиотеки", "Alle Bibliotheken"],
  Operations: ["Операции", "Vorgänge"],
  Unavailable: ["Недоступно", "Nicht verfügbar"],
  Label: ["Метка", "Bezeichnung"],
  Kind: ["Тип", "Typ"],
  Protection: ["Защита", "Schutz"],
  Algorithm: ["Алгоритм", "Algorithmus"],
  Bits: ["Биты", "Bits"],
  "User auth": ["Авторизация", "Anmeldung"],
  Required: ["Требуется", "Erforderlich"],
  "No visible entries": ["Нет доступных записей", "Keine sichtbaren Einträge"],
  "Metadata provider unavailable or locked": [
    "Источник недоступен или заблокирован",
    "Anbieter gesperrt oder nicht verfügbar",
  ],
  "Library activity": ["История вызовов", "Bibliotheksaufrufe"],
  operations: ["операций", "Vorgänge"],
  Completed: ["Завершение", "Abschluss"],
  Operation: ["Операция", "Vorgang"],
  Duration: ["Длительность", "Dauer"],
  "Use pulse.observeStorage with this area to see library operations.": [
    "Используйте pulse.observeStorage с нужной областью для записи вызовов.",
    "Nutze pulse.observeStorage für diesen Bereich, um Aufrufe zu sehen.",
  ],
  "Read-only metadata": ["Метаданные · только чтение", "Metadaten · nur lesen"],
  "The separate system snapshot shows up to 100 labels per provider. Open an app entry above to inspect its value.":
    [
      "В отдельном системном снимке до 100 меток на источник. Чтобы увидеть значение, откройте запись приложения выше.",
      "Die separate Systemansicht zeigt bis zu 100 Bezeichnungen pro Anbieter. Öffne oben einen App-Eintrag, um seinen Wert zu sehen.",
    ],
  "Import a Hermes or CDP CPU profile to replace this session’s graph.": [
    "Импорт профиля CPU Hermes или CDP заменит график сессии.",
    "Importiere ein Hermes- oder CDP-CPU-Profil, um den Sitzungsgraphen zu ersetzen.",
  ],
  " Native crash reports appear in Timeline at the specified time or at the end of the session.":
    [
      " Нативные отчёты появятся в ленте событий на указанной отметке или в конце сессии.",
      " Native Absturzberichte erscheinen in der Zeitachse zum angegebenen Zeitpunkt oder am Sitzungsende.",
    ],
  "Import CPU profile": ["Импорт профиля CPU", "CPU-Profil importieren"],
  "Import crash report": ["Импорт отчёта о сбое", "Absturzbericht importieren"],
  "Crash time, ms": ["Время сбоя, мс", "Absturzzeit, ms"],
  "Hermes & native reports": [
    "Hermes и нативные отчёты",
    "Hermes und native Berichte",
  ],
  "Upload .cpuprofile or a Hermes sampling JSON. Maximum size 16 MiB.": [
    "Загрузите .cpuprofile или JSON профилировщика Hermes до 16 МиБ.",
    "Lade eine .cpuprofile-Datei oder Hermes-JSON bis 16 MiB.",
  ],
  "All samples": ["Все замеры", "Alle Messungen"],
  "Flamegraph ·": ["Флеймграф ·", "Flammendiagramm ·"],
  samples: ["замеров", "Messungen"],
  "Reset zoom": ["Сбросить масштаб", "Zoom zurücksetzen"],
  "Select a frame to zoom. Width represents sample count. Percentages refer to the full profile.":
    [
      "Выберите кадр для приближения. Ширина соответствует числу замеров. Проценты даны от всего профиля.",
      "Wähle einen Frame zum Zoomen. Die Breite zeigt die Anzahl der Messungen. Prozentangaben beziehen sich auf das gesamte Profil.",
    ],
  "Hot frames": ["Горячие кадры", "Häufigste Frames"],
  Frame: ["Кадр", "Frame"],
  Inclusive: ["Включая дочерние", "Inklusive"],
  Self: ["Собственное", "Eigen"],
  "Self %": ["Свои %", "Eigen %"],
  "End must follow start": [
    "Конец должен быть не раньше начала",
    "Ende muss nach dem Start liegen",
  ],
  "Entries expired. Refresh the list.": [
    "Записи удалены. Обновите список.",
    "Einträge abgelaufen. Liste aktualisieren.",
  ],
  "Loading…": ["Загрузка…", "Laden…"],
  "Step over": ["Шаг с обходом", "Überspringen"],
  "Step into": ["Шаг с заходом", "Hineinspringen"],
  "Step out": ["Шаг с выходом", "Herausspringen"],
  "Metro port": ["Порт Metro", "Metro-Port"],
  "Refresh targets": ["Обновить список", "Ziele aktualisieren"],
  Attach: ["Подключить", "Verbinden"],
  "Debug with Hermes": ["Отладка с Hermes", "Mit Hermes debuggen"],
  "Start a development build with Metro, then select your device above. No Pulse agent required.":
    [
      "Запустите отладочную сборку с Metro и выберите устройство сверху. Агент Pulse не требуется.",
      "Starte einen Entwicklungsbuild mit Metro und wähle oben dein Gerät. Der Pulse-Agent ist optional.",
    ],
  "Open a source file": ["Откройте файл", "Quelldatei öffnen"],
  "Click a line number": ["Нажмите номер строки", "Zeilennummer anklicken"],
  "Inspect the paused app": ["Проверьте переменные", "Variablen prüfen"],
  "Pause on exceptions": ["Пауза при исключениях", "Bei Ausnahmen anhalten"],
  "Filter sources": ["Фильтр файлов", "Quellen filtern"],
  "Find file  ·  ⌘ / Ctrl P": [
    "Найти файл · ⌘ / Ctrl P",
    "Datei suchen · ⌘ / Strg P",
  ],
  "Remove all breakpoints": [
    "Удалить все точки останова",
    "Alle Haltepunkte entfernen",
  ],
  Line: ["Строка", "Zeile"],
  "Go to line": ["Перейти к строке", "Zur Zeile"],
  "Source code": ["Исходный код", "Quellcode"],
  "Evaluate in selected frame": [
    "Вычислить в выбранном кадре",
    "Im gewählten Frame auswerten",
  ],
  "Evaluate in frame…": ["Вычислить в кадре…", "Im Frame auswerten…"],
  "Runs JavaScript in the paused app. Expressions can change app state.": [
    "Запускает JavaScript в приостановленном приложении. Выражения могут изменить состояние.",
    "Führt JavaScript in der pausierten App aus. Ausdrücke können den Zustand ändern.",
  ],
  "Ignore exceptions": ["Игнорировать исключения", "Ausnahmen ignorieren"],
  "Pause on uncaught": ["Только неперехваченные", "Bei unbehandelten"],
  "Pause on all throws": ["При всех исключениях", "Bei allen Ausnahmen"],
  Sources: ["Исходники", "Quellen"],
  Breakpoints: ["Точки останова", "Haltepunkte"],
  Clear: ["Очистить", "Leeren"],
  "Click a line number to toggle a breakpoint": [
    "Нажмите на номер строки, чтобы переключить точку останова",
    "Zeilennummer anklicken, um einen Haltepunkt umzuschalten",
  ],
  "Call stack": ["Стек вызовов", "Aufrufstapel"],
  Variables: ["Переменные", "Variablen"],
  Detach: ["Отключить", "Trennen"],
  "Looking for devices…": ["Поиск устройств…", "Geräte suchen…"],
  "No devices": ["Нет устройств", "Keine Geräte"],
  "Metro is running. Open a Hermes development build, then refresh.": [
    "Metro работает. Откройте отладочную сборку Hermes и обновите список.",
    "Metro läuft. Öffne einen Hermes-Entwicklungsbuild und aktualisiere die Liste.",
  ],
  "No connection": ["Нет связи", "Keine Verbindung"],
  "Waiting for scripts…": ["Ожидание скриптов…", "Warte auf Skripte…"],
  Resume: ["Продолжить", "Fortsetzen"],
  Pause: ["Пауза", "Pause"],
  Paused: ["Пауза", "Pausiert"],
  Running: ["Выполняется", "Läuft"],
  "Attaching…": ["Подключение…", "Verbinden…"],
  "Pause to inspect variables.": [
    "Приостановите выполнение, чтобы увидеть переменные.",
    "Zum Prüfen der Variablen pausieren.",
  ],
  Generated: ["Сгенерирован", "Generiert"],
  Project: ["Проект", "Projekt"],
  "Filter for more files": [
    "Уточните фильтр для поиска других файлов",
    "Filtere nach weiteren Dateien",
  ],
  "No matching sources": ["Нет подходящих файлов", "Keine passenden Quellen"],
  "Hermes did not return this script’s source.": [
    "Hermes не вернул исходный код.",
    "Hermes hat keinen Quelltext geliefert.",
  ],
  "Loading source…": ["Загрузка исходного кода…", "Quellcode laden…"],
  Remove: ["Убрать", "Entfernen"],
  Set: ["Установить", "Setzen"],
  Original: ["Исходный", "Original"],
  "Remove breakpoint": ["Удалить точку останова", "Haltepunkt entfernen"],
  "No mapped statement on this line. Choose a line with executable code.": [
    "В этой строке нет исполняемого кода. Выберите другую строку.",
    "Keine ausführbare Anweisung in dieser Zeile. Wähle eine andere.",
  ],
  "No JavaScript frames": ["Нет кадров JavaScript", "Keine JavaScript-Frames"],
  "No own properties": [
    "Нет собственных свойств",
    "Keine eigenen Eigenschaften",
  ],
  Error: ["Ошибка", "Fehler"],
  Language: ["Язык", "Sprache"],
  System: ["Системный", "System"],
  Filter: ["Фильтр", "Filter"],
  "Hide matching": ["Скрыть совпадения", "Treffer ausblenden"],
  "{0} of {1} sidebar screens visible": [
    "Видимых экранов — {0} из {1}",
    "{0} von {1} Ansichten sichtbar",
  ],
  "Waiting for {0}. Select another device above or reopen the app.": [
    "Ждём {0}. Выберите другое устройство сверху или снова откройте приложение.",
    "Warte auf {0}. Wähle oben ein anderes Gerät oder öffne die App erneut.",
  ],
  "No memory samples in this session": [
    "Нет замеров памяти",
    "Keine Speichermessungen in dieser Sitzung",
  ],
  "No FPS samples in this session": [
    "Нет замеров FPS",
    "Keine FPS-Messungen in dieser Sitzung",
  ],
  "{0} distinct errors · grouped by message": [
    "Групп ошибок по сообщению — {0}",
    "Fehlergruppen nach Meldung · {0}",
  ],
  "{0} events": ["Событий — {0}", "Ereignisse · {0}"],
  "{0} event": ["Событий — {0}", "{0} Ereignis"],
  "{0} screens": ["Экранов — {0}", "Ansichten · {0}"],
  "{0} components": ["Компонентов — {0}", "Komponenten · {0}"],
  "{0} renders": ["Рендеров — {0}", "Renderings · {0}"],
  "{0} entries": ["Записей — {0}", "Einträge · {0}"],
  "Request headers": ["Заголовки запроса", "Anfrageheader"],
  "Response headers": ["Заголовки ответа", "Antwortheader"],
  "Request body": ["Тело запроса", "Anfrageinhalt"],
  "Response body": ["Тело ответа", "Antwortinhalt"],
  "No request body recorded.": [
    "Тело запроса не записано.",
    "Kein Anfrageinhalt erfasst.",
  ],
  "No response body recorded.": [
    "Тело ответа не записано.",
    "Kein Antwortinhalt erfasst.",
  ],
  "The server returned HTTP {0}.": [
    "Сервер вернул HTTP {0}.",
    "Der Server antwortete mit HTTP {0}.",
  ],
  "Delete all events for {0} from this database?": [
    "Удалить из этой базы все события сборки {0}?",
    "Alle Ereignisse für {0} aus dieser Datenbank löschen?",
  ],
  Earlier: ["Ранее", "Vorher"],
  high: ["высокий", "hoch"],
  medium: ["средний", "mittel"],
  startup: ["запуск", "Start"],
  sample: ["замер", "Messung"],
  render: ["рендер", "Rendering"],
  screen: ["экран", "Ansicht"],
  network: ["сеть", "Netzwerk"],
  state: ["состояние", "Zustand"],
  storage: ["хранилище", "Speicher"],
  error: ["ошибка", "Fehler"],
  metric: ["метрика", "Messwert"],
  dropped: ["пропущено", "verworfen"],
  in: ["входящие", "Eingang"],
  out: ["исходящие", "Ausgang"],
  open: ["открытие", "Öffnen"],
  close: ["закрытие", "Schließen"],
  failed: ["с ошибкой", "Fehler"],
  mount: ["монтаж", "Mount"],
  update: ["обновление", "Update"],
  "No Metro targets on port {0}. Check the port, start Metro and refresh.": [
    "Нет приложений Metro на порту {0}. Проверьте порт, запустите Metro и обновите список.",
    "Keine Ziele an Port {0}. Prüfe den Port, starte Metro und aktualisiere die Liste.",
  ],
  "Show more": ["Показать ещё", "Mehr anzeigen"],
  "F9 toggle breakpoint": ["F9 точка останова", "F9 Haltepunkt umschalten"],
  "breakpoint on line": ["точку останова в строке", "Haltepunkt in Zeile"],
  "Hermes moved this breakpoint to": [
    "Hermes переместил точку останова в",
    "Hermes verschob den Haltepunkt auf",
  ],
  "source line": ["строку исходника", "Quellzeile"],
  "generated line": ["строку сгенерированного кода", "generierte Zeile"],
  "Export saved to Downloads": [
    "Отчёт сохранён в «Загрузки»",
    "Export unter Downloads gespeichert",
  ],
  "Could not save export": [
    "Не удалось сохранить файл",
    "Export konnte nicht gespeichert werden",
  ],
  "Check for updates…": ["Проверить обновления…", "Nach Updates suchen…"],
  Installation: ["Установка", "Installation"],
  "Possible retention": [
    "Возможное удержание памяти",
    "Mögliche Speicherbindung",
  ],
  "Repeat after idle and GC. Review subscriptions, caches and pending resources.":
    [
      "Повторите замер после простоя и сборки мусора. Проверьте подписки, кеши и ресурсы.",
      "Nach Leerlauf und GC wiederholen. Prüfe Abonnements, Caches und offene Ressourcen.",
    ],
  "JS event loop delay": ["Задержка цикла JS", "JS-Verzögerung"],
  "Check nearby synchronous work and app backgrounding.": [
    "Проверьте синхронные операции и переход приложения в фон.",
    "Prüfe synchrone Arbeit und Hintergrundaktivität.",
  ],
  "Frame deadlines missed": [
    "Пропущены сроки отрисовки",
    "Bildfristen überschritten",
  ],
  "Profile UI work around slow frames.": [
    "Проверьте работу интерфейса во время задержек.",
    "Untersuche die UI-Arbeit bei langsamen Bildern.",
  ],
  "Check parent updates and selector stability.": [
    "Проверьте обновления родителя и стабильность селекторов.",
    "Prüfe Eltern-Updates und die Stabilität der Selektoren.",
  ],
  "Repeated request": ["Повторяющийся запрос", "Wiederholte Anfrage"],
  "Check retries, polling and overlapping requests.": [
    "Проверьте повторы, периодические опросы и параллельные запросы.",
    "Prüfe Wiederholungen, Polling und parallele Anfragen.",
  ],
  "Unstable reference": ["Нестабильная ссылка", "Instabile Referenz"],
  "Check prop identity before applying memoization.": [
    "Перед мемоизацией проверьте, как меняются ссылки в props.",
    "Prüfe vor der Memoisierung die Identität der Props.",
  ],
  "Slow opening": ["Медленное открытие", "Lange Ladezeit"],
  "Inspect network and JS work during the transition.": [
    "Проверьте сеть и работу JS при переходе.",
    "Prüfe Netzwerk und JS während des Übergangs.",
  ],
  "Repeated error": ["Повторяющаяся ошибка", "Wiederholter Fehler"],
  "Inspect the stack and actions before the latest failure.": [
    "Проверьте стек и действия перед последним сбоем.",
    "Prüfe Stack und Aktionen vor dem letzten Fehler.",
  ],
  "{0} updates within 1 second": [
    "Обновлений за секунду — {0}",
    "{0} Updates in einer Sekunde",
  ],
  "{0} occurrences": ["Повторений — {0}", "{0} Vorkommen"],
  "{0} calls in 2 seconds": [
    "Запросов за 2 секунды — {0}",
    "{0} Aufrufe in zwei Sekunden",
  ],
  "{0} ms at the slowest opening": [
    "Самое долгое открытие — {0} мс",
    "Längste Ladezeit · {0} ms",
  ],
  "{0} delays · worst {1} ms": [
    "Задержек — {0} · максимум {1} мс",
    "{0} Verzögerungen · maximal {1} ms",
  ],
  "{0} across {1} checkpoints": [
    "{0} за {1} замеров",
    "{0} über {1} Messpunkte",
  ],
  "{0} Android HWUI frames": [
    "Кадров Android HWUI — {0}",
    "{0} Android-HWUI-Bilder",
  ],
};
const languages = {
  auto: "System",
  en: "English",
  ru: "Русский",
  de: "Deutsch",
};
const languageKey = "pulse.language.v1";
let preference = "auto",
  locale = "en";
try {
  const stored = localStorage.getItem(languageKey);
  if (Object.hasOwn(languages, stored)) preference = stored;
} catch {}
function tr(key, ...args) {
  const translated =
    locale === "en" || !Object.hasOwn(translations, key)
      ? key
      : (translations[key]?.[locale === "ru" ? 0 : 1] ?? key);
  return args.length
    ? translated.replace(/\{(\d+)\}/g, (_, n) => String(args[n]))
    : translated;
}
function useLanguage(value) {
  if (!Object.hasOwn(languages, value)) return;
  preference = value;
  const preferred =
    value === "auto"
      ? (navigator.language || "en").toLowerCase().split("-")[0]
      : value;
  locale = ["ru", "de"].includes(preferred) ? preferred : "en";
  document.documentElement.lang = locale;
  if (document.readyState === "complete") syncMenu();
}
function syncMenu() {
  window.__TAURI_INTERNALS__?.invoke?.("language", { locale }).catch(() => {});
}
function findingText(value) {
  const parts = value.split(" · ");
  const first = parts[0];
  for (const [pattern, key] of [
    [/^(\d+) occurrences$/, "{0} occurrences"],
    [/^(\d+) updates within 1 second$/, "{0} updates within 1 second"],
    [/^(\d+) ms at the slowest opening$/, "{0} ms at the slowest opening"],
    [/^(\d+) calls in 2 seconds$/, "{0} calls in 2 seconds"],
    [/^(\d+) Android HWUI frames$/, "{0} Android HWUI frames"],
    [/^(.+) across (\d+) checkpoints$/, "{0} across {1} checkpoints"],
    [/^(\d+) delays · worst (\d+) ms$/, "{0} delays · worst {1} ms"],
  ]) {
    const match = pattern.exec(value) || pattern.exec(first);
    if (match) return tr(key, ...match.slice(1)) + value.slice(match[0].length);
  }
  return (
    tr(first) +
    value.slice(first.length).replace("instance #", tr("Instance #"))
  );
}
useLanguage(preference);
if (document.readyState !== "complete")
  window.addEventListener?.("load", syncMenu, { once: true });
