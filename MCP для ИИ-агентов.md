---
aliases: [MCP, mcp-мод, ИИ-агент, автоматическая починка, A/B/A-тест, IModAutomation]
tags: [моды, диагностика, маршруты, надзор]
для: [пользователи, разработчики, помощник]
кратко: Официальный мод MCP подключает ИИ-агентов (Claude Desktop, Claude Code, Cursor, Codex, Antigravity) к NetZapret по локальному Streamable HTTP или stdio-мостику для диагностики, сетевых проб, A/B/A-тестов, полной настройки туннеля и обхода по программам, отправки отчётов с описанием проблемы разработчику и взаимодействия с активными модами (AdBlock и др.).
проверено: 2026-12-09, код 0f3ba8cd
---

# MCP для ИИ-агентов

## Кратко

Мод `NetZapret.McpMod` (`examples/mcp-mod/`, текущая версия `1.2.0`) поднимает локальный MCP-сервер (Model Context Protocol, спецификация `2025-03-26`) прямо внутри `NetZapret.exe` поверх контракта `IModAutomation` в `NetZapret.ModApi`. Через него ИИ-агент может разбирать поломки, читать очищенные журналы, разбирать секции пресета и гонять `winws2 --dry-run`, смотреть живое состояние туннеля через Clash API, собирать архив поддержки и отправлять его разработчику с самостоятельно составленным описанием проблемы (`send_support_report`), запускать живое «Наблюдение» (ETW), полный блокчек по каталогу, сетевые пробы и атомарные A/B/A-тесты, взаимодействовать с другими активными модами (например, проверять и добавлять домены в исключения `AdBlock (DNS)` без перезапуска VPN), а при включённом праве управления — править все «Настройки туннеля» (включая обход по программам `*.exe`, проверку трафика, интервалы сторожа и проверок, адрес/таймаут пинга и память серверов через `manage_tunnel_settings`), пресеты, `Game Filter`, фейки, маршруты сервисов (включая особые маршруты пинов/TG Proxy), пакеты `RouteBundle`, свои DNS/посредники, пользовательские правила, маршруты программ, пины и бекапы `hosts`, TG Proxy, моды и перезапускать движки (всего **59 инструментов**).

> **Статус живой проверки:**
> - **47 базовых инструментов (`1.0.0`, `b398cf2b`)** проверены вживую 2026-12-03 – 2026-12-04 на NetZapret 1.7.1 (`127.0.0.1:21095`): проверены `401` без токена, `403` при чужом `Origin`, `initialize`, `tools/list`, `ping`, чтение и диагностика (0 утечек секретов среди 179 серверов, TG Proxy и логов), `resources/read`, `prompts/get`, `probe_site`, `check_dns`, `fix_site(apply=false)`, `run_blockcheck`, `get_hosts_and_pins`, `check_and_refresh_pins`, полный обратимый цикл `manage_hosts_pins`, `get_tg_proxy_status`, `control_tg_proxy`, `list_mods`, `set_mod_enabled` (`molt`: `false → true`), `set_adapter_dns` с автооткатом, `capture_watch` / `control_watch`, живой `aba_test` (26,4 с, `ok=True`, `rolledBackToA=True`) и полный цикл правил/программ/списков/`GameFilter`.
> - **10 инструментов `1.1.0` и мост автоматизации модов (`edbf0f18`)** и **2 новых инструмента `1.2.0` (`send_support_report` и `manage_tunnel_settings`, `0f3ba8cd`)** проверены сборкой `Release -warnaserror`, модульными тестами (`McpModTests`, `ModsRuntimeTests`, `AdBlockModTests`, включая загрузку реальных `.nzmod` в `ModRuntime`, проверку валидации настроек туннеля и сквозную отправку отчёта с зачисткой секретов на локальный loopback `HttpListener`) и проверкой опубликованных архивов на GitHub (`HTTP 200` + `SHA-256`). **Вживую в запущенном `build\NetZapret.exe` и на боевом Cloudflare Worker приёмника отчётов эти инструменты пока не проверялись.**

## Зачем

1. **Автономная диагностика и починка.** Когда перестаёт открываться сайт, сервис или игра, ИИ-агент сам собирает факты (`get_status`, `where`, `run_doctor`, `probe_site`, `get_watch`), проверяет гипотезу через A/B/A-тест и применяет минимальное исправление.
2. **Защита от потери связи с самим агентом.** Облачный ИИ-агент ходит в свой API через интернет пользователя. Если рискованная правка (смена режима, пресета, DNS, сервера или `KillSwitch`) обрывает сеть, встроенный таймер автоотката (`ConfigSnapshotStore`) сам возвращает прежние настройки и перезапускает движки.
3. **Изоляция секретов.** Ссылки подписок, ключи VPN (`vless://`, UUID, пароли), секрет Clash API и учётные данные `health-in`/TG-прокси фильтруются хостом (`ModAutomationHost`) ещё до границы `ModApi` и агенту недоступны.

## Как работает

- **Транспорт.**
  - **Streamable HTTP** строго на `http://127.0.0.1:<порт>/mcp` (по умолчанию порт `21095`). Проверяются заголовки `Host`, `Origin` (против CSRF и DNS rebinding из браузера) и `Authorization: Bearer <токен>` (сравнение за постоянное время).
  - **stdio-мостик (`NetZapret.McpBridge.exe`).** Лёгкий консольный процесс без прав администратора для ИИ-клиентов, которые поддерживают только `stdio`. Читает порт и токен из `mods\mcp\data\mcp-settings.json` и пересылает JSON-RPC в локальный HTTP-порт.
- **Три независимых уровня прав** на вкладке **«MCP (ИИ)»** в окне NetZapret:
  1. **Чтение и диагностика** (по умолчанию вкл.) — статус, безопасные настройки, снимок «Настроек туннеля» с контекстными заметками и памятью серверов (`manage_tunnel_settings(action="get")` и ресурс `netzapret://tunnel/settings`), `Doctor`, `where`, списки сервисов/правил/программ/пресетов/рецептов/фейков/серверов/DNS, пины и файл `hosts` (`get_hosts_and_pins`, `restore_hosts_backup(action="list")`), свои DNS (`manage_custom_dns(action="list")`), разбор пресетов и сухая проверка `winws2 --dry-run` (`inspect_preset(action="inspect"|"dry_run")`), живое состояние туннеля Clash API без залпов (`get_live_tunnel`), сборка очищенного архива поддержки (`create_support_report`), экспорт и предпросмотр пакетов маршрутов (`manage_route_bundles(action="export"|"import_preview")`), статус TG Proxy без секретов (`get_tg_proxy_status`), список установленных модов (`list_mods`), действия активных модов (`list_mod_actions` и `invoke_mod_action` для read-only действий с `RequiresControl=false`, например `adblock:check_domain`), очищенные журналы, `watch.log`, снимок сети.
  2. **Тестирование сети и A/B/A** (по умолчанию вкл.) — `probe_site`, `probe_batch`, `run_blockcheck` (полный блокчек по каталогу сервисов с учётом `Bulk` и `NotWorthChecking`), `check_and_refresh_pins` (проверка, автообновление и подбор пинов через посредников), `check_dns`, `check_youtube`, `check_server` (одиночный замер через `health-in` с паузой 3 с, без залпов), `speed_test`, `fix_site` (подбор, в т. ч. с привязкой к списку сервиса `serviceOrList` и режимом `telegram=true`), `check_updates(action="check")` (релиз GitHub + каталог модов), `capture_watch` (живой захват «Наблюдения» ETW на заданное окно), `aba_test`.
  3. **Управление и правки** (по умолчанию **выкл.**) — `set_user_rule` (`domain`/`process`/`ip`/`hostlist`/`ipset` + особые маршруты `service-pin`/`relay-pin`/`tg-proxy`), `add_program_route` / `update_program_route`, `set_service_route` (включая `special`/`pin`), `save_own_list`, `manage_route_bundles(action="import_apply")`, `manage_hosts_pins`, `restore_hosts_backup(action="restore")`, `manage_custom_dns(action="save"|"remove")`, `inspect_preset(action="duplicate"|"rename")`, `manage_tunnel_settings` (`update`, `add_bypass_program`, `remove_bypass_program`, `clear_server_memory`), `select_live_server` (мгновенное переключение сервера в группе Clash API без перезапуска движков), `send_support_report` (сборка или выбор строго `reports\netzapret-report-*.zip`, очистка описания через `LogSecrets.Scrub` и отправка разработчику через `ReportSender` с резервным маршрутом через `health-in`), `set_adapter_dns` (`AdapterDns.ApplyAsync`: `Keep`/`Automatic`/`Resolver`), `control_tg_proxy`, `set_mod_enabled`, `check_updates(action="install_mod")` (установка официального/одобренного мода из каталога с проверкой SHA-256), `invoke_mod_action` для управляющих действий модов (`RequiresControl=true`, например `adblock:allow_domain` / `remove_allowed` / `set_enabled`), `control_watch`, `update_settings`, `control_engines` (`EngineControl`) и снимки отката.
- **Мост автоматизации других модов (`list_mod_actions` / `invoke_mod_action`).** Любой активный мод NetZapret может объявить свои действия через `IModContext.RegisterAutomationAction(ModAutomationAction)` (см. [[Как писать моды]]). Первым подключён `AdBlock (DNS)` (`1.0.2`+): агент видит 5 его действий (`status`, `check_domain`, `allow_domain`, `remove_allowed`, `set_enabled`), может проверить, не режет ли AdBlock домен на уровне DNS, и добавить сайт в исключения горячо без перезапуска VPN. Проверка прав динамическая: read-only действия (`RequiresControl=false`) работают под тумблером чтения, изменяющие (`RequiresControl=true`) требуют права управления.
- **Отправка отчёта разработчику (`send_support_report` и промпт `send_bug_report`).** Агент сначала собирает диагностику (`get_status`, `run_doctor`, пробы и журнал), затем сам составляет структурированное техническое описание проблемы (`description`, до 2000 символов, без секретов) и отправляет очищенный архив через `ReportSender` на Cloudflare Worker (напрямую, а при недоступности — через `health-in`). Для защиты от чтения посторонних файлов `archivePath` ограничен строго файлами `reports\netzapret-report-*.zip`, а описание и контакт дополнительно пропускаются через `LogSecrets.Scrub`.
- **Обратная совместимость с NetZapret `1.7.1`–`1.8.0`.** Все вызовы методов `IModAutomation` и свойства `ModSettingsPatch`, появившиеся в `1.7.2` и `1.8.1`, изолированы в отдельных методах с `[MethodImpl(MethodImplOptions.NoInlining)]`: если пользователь обновит мод `mcp` до `1.2.0` на более старой сборке NetZapret, все базовые инструменты продолжат работать, а при вызове новых инструментов или параметров вернётся понятная подсказка об обновлении NetZapret.
- **Атомарный A/B/A-тест (`AbaTestRunner`).** Выполняет `Снимок A → Замер A1 (с фиксацией IP пробы) → Применение B + перезапуск → Замер B по тем же IP → Гарантированный откат к A в finally + перезапуск → Контрольный замер A2`. Сравнивает `A1`, `B`, `A2` и отличает реальное улучшение (`B_BETTER`) от нестабильной сети (`UNSTABLE_BASELINE`).
- **Методика для агента (`instructions` и промпты).** В ответе `initialize` сервер отдаёт `AgentInstructions` и пять готовых промптов (`fix_service`, `fix_game`, `fix_youtube`, `compare_presets_aba`, `send_bug_report`). В методике жёстко закреплена **лестница починки (VPN — последним)**:
  1. Сбор фактов до любых правок (`get_status`, `where`, `run_doctor`, `list_services`, `list_user_rules`, `get_hosts_and_pins`, `probe_site` / `probe_batch` / `run_blockcheck`).
  2. Не добавлять домены «по памяти» — реальные поддомены, CDN и голые IP брать из `list_services`, `get_watch` или живого захвата ETW (`capture_watch` / `control_watch`).
  3. Порядок обхода: проверить, не выключен ли маршрут (`off`) и нет ли битого пина в `hosts` → проверить **десинк** и перебрать рецепты (`list_presets_and_recipes`, `fix_site(apply=false)`, `aba_test` с `serviceChangesB`, в том числе проверяя конкретный сбойный IP CDN через `pinnedIp`, как `seqovl-4pda` / `multidisorder`) → если десинк не помог, проверить пины (`check_and_refresh_pins(action="pick", apply=false)`) → переводить сервис в **VPN (`tunnel`)** только после замера, показавшего, что десинк и пины не помогают (или мешает геоблок).
  4. На живом разборе SoundCloud 2026-12-04 через MCP: главный домен открывался, но `i1.sndcdn.com @ 18.165.122.107` зависал на штатном `hostfakesplit_multi` (4 с); перебор рецептов показал, что `seqovl-4pda` пробивает этот адрес за 25–28 мс без VPN.
  5. Изменения вносить по одному, перезапускать движки (`control_engines`), перепроверять проблемные хосты и подтверждать правку через `manage_snapshots(action="confirm")`.

## В NetZapret

| Компонент | Назначение |
|---|---|
| `src/NetZapret.ModApi/ModAutomation.cs` | Публичный контракт `IModAutomation` (доступен через `IModContext.Automation`, обратно совместим с `ApiVersion = 1`) |
| `src/NetZapret.Supervisor/ConfigSnapshotStore.cs` | Снимки `netzapret.json`, `rules.user.yaml`, `config/lists/own/**` и таймер автоотката |
| `src/NetZapret.Supervisor/AbaTestRunner.cs` | Атомарный оркестратор A/B/A-тестов с фиксацией IP и откатом в `finally` |
| `gui/NetZapret.Gui/Mods/ModAutomationHost.cs`, `ModAutomationHost.Extended.cs`, `ModAutomationHost.Extended2.cs` | Реализация `IModAutomation` в хосте с фильтрацией секретов, `hosts`/пинами и бекапами, своими DNS, инспекцией пресетов и `--dry-run`, живым Clash API, полными настройками туннеля и памятью серверов, `SupportReport` и отправкой отчёта через `ReportSender`, `RouteBundles`, обновлениями/каталогом, TG Proxy, модами и мостом действий модов, блокчеком, ETW-наблюдением и `EngineControl` |
| `examples/mcp-mod/` | Официальный мод `NetZapret.McpMod` (`McpProtocolHandler`, `McpHttpServer`, `McpModEntry`) и `bridge/NetZapret.McpBridge` |
| `mods\mcp\data\mcp-settings.json` | Локальные настройки мода (вкл/выкл, порт, Bearer-токен, уровни прав, автооткат) |

Ограничения безопасности:
- По умолчанию сам сервер **выключен**, а право «Управление и правки» снято.
- Изменение `AdapterDns` (`Keep` / `Automatic` / `Resolver`) идёт строго через штатный `AdapterDns.ApplyAsync` (как на вкладке DNS), защищено таймером автоотката и при откате снимка повторно применяет прежний режим `AdapterDns`.
- Вкладку «MCP (ИИ)» можно открыть из бокового меню, трея и поиска `Ctrl+K`; на ней есть кнопки копирования готового JSON-конфига (HTTP и `stdio`), команд подключения для **Claude Code CLI** и **Codex CLI**, счётчик вызовов/ошибок с очисткой журнала и кнопка мгновенного отката последнего снимка.

## Что ломается

- **Агент получает ошибку прав при попытке что-то починить.** По умолчанию тумблер «3. Управление и правки» выключен — включите его на вкладке «MCP (ИИ)».
- **Изменения откатились сами через 90 секунд.** Сработала защита автоотката (`AutoRollbackGuard`), потому что агент или пользователь не вызвал подтверждение (`manage_snapshots(action="confirm")` или кнопку «Подтвердить изменения» на вкладке мода).
- **`stdio`-мостик пишет, что не может подключиться.** Проверьте, что окно NetZapret запущено (может быть в трее) и на вкладке «MCP (ИИ)» сервер включён.

## Для помощника

- **«Как заставить ИИ-агента самого чинить NetZapret?»** Установите мод MCP (см. [[Моды]]), откройте вкладку «MCP (ИИ)», включите сервер и тумблер «Управление и правки», нажмите «Скопировать HTTP конфиг» (или «stdio-мостик конфиг») и вставьте блок в настройки своего ИИ-клиента. После этого можно писать агенту: «У меня не грузится Discord / игра X — проверь и почини NetZapret».
- **«Не сольёт ли ИИ мои ключи VPN или ссылку подписки?»** Нет: ссылки подписок, ключи серверов, пароли Clash API / `health-in` / TG-прокси отрезаются хостом ещё до передачи в мод; агент видит только имена (теги) серверов, страны и задержки.
- **«Что будет, если агент сломает интернет и сам отвалится?»** Для проверки гипотез агент использует `aba_test` с безусловным откатом в `finally`, а для рискованных правок работает таймер автоотката (по умолчанию 90 с): без подтверждения NetZapret сам вернёт настройки к последнему снимку и перезапустит движки.

## Где в коде

- `src/NetZapret.ModApi/IMod.cs`, `src/NetZapret.ModApi/ModAutomation.cs`
- `src/NetZapret.Supervisor/ConfigSnapshotStore.cs`, `src/NetZapret.Supervisor/AbaTestRunner.cs`, `src/NetZapret.Supervisor/ReportSender.cs`
- `gui/NetZapret.Gui/Mods/ModAutomationHost.cs`, `gui/NetZapret.Gui/Mods/ModAutomationHost.Extended.cs`, `gui/NetZapret.Gui/Mods/ModAutomationHost.Extended2.cs`, `gui/NetZapret.Gui/Mods/ModRuntime.cs`
- `examples/mcp-mod/McpProtocolHandler.cs`, `McpHttpServer.cs`, `McpModEntry.cs`, `McpSettings.cs`, `bridge/Program.cs`
- `examples/adblock-mod/AdBlockModEntry.cs` (регистрация действий автоматизации)
- `tests/NetZapret.Core.Tests/AbaAndSnapshotTests.cs`, `tests/NetZapret.Gui.Tests/McpModTests.cs`, `tests/NetZapret.Gui.Tests/AdBlockModTests.cs`
