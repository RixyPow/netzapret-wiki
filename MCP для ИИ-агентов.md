---
aliases: [MCP, mcp-мод, ИИ-агент, автоматическая починка, A/B/A-тест, IModAutomation]
tags: [моды, диагностика, маршруты, надзор]
для: [пользователи, разработчики, помощник]
кратко: Официальный мод MCP подключает ИИ-агентов (Claude Desktop, Cursor, Codex, Antigravity) к NetZapret по локальному Streamable HTTP или stdio-мостику для диагностики, сетевых проб, A/B/A-тестов и полного управления настройками, правилами и программами.
проверено: 2026-12-04, код 7490173d
---

# MCP для ИИ-агентов

## Кратко

Мод `NetZapret.McpMod` (`examples/mcp-mod/`) поднимает локальный MCP-сервер (Model Context Protocol, спецификация `2025-03-26`) прямо внутри `NetZapret.exe` поверх нового контракта `IModAutomation` в `NetZapret.ModApi`. Через него ИИ-агент может разбирать поломки, читать очищенные журналы, запускать живое «Наблюдение» (ETW), полный блокчек по каталогу, сетевые пробы и атомарные A/B/A-тесты, а при включённом праве управления — править настройки, пресеты, `Game Filter`, фейки, маршруты сервисов, пользовательские правила, маршруты программ, пины и `hosts`, TG Proxy, включать/выключать моды и перезапускать движки (всего 47 инструментов).

> Живая проверка 2026-12-03 – 2026-12-04 на NetZapret 1.7.1 (`127.0.0.1:21095`, `b398cf2b`): проверены `401` без токена, `403` при чужом `Origin`, `initialize`, первый `tools/list` (47 инструментов, `HTTP 200`), `ping`, все инструменты чтения и диагностики (0 утечек секретов среди 179 серверов, TG Proxy и логов), `resources/read`, `prompts/get`, `probe_site`, `check_dns`, `fix_site(apply=false)`, `run_blockcheck` (с почерками поломок), `get_hosts_and_pins`, `check_and_refresh_pins` (`check` и `pick` без записи), полный обратимый цикл `manage_hosts_pins` (`pin` → `disable_lines` → `enable_lines` → `unpin` с бекапами и сбросом DNS), `get_tg_proxy_status`, `control_tg_proxy` (`sync`, `stop`, `start`, `restart`, `tune(save=false)` — 0 утечек секретов), `list_mods`, защита от самоотключения и реальный цикл `set_mod_enabled` (`molt`: `false → true`), `set_adapter_dns` (`Resolver → Automatic`, взвод 90-секундного автоотката и возврат `Resolver` на адаптере через `manage_snapshots(rollback)`), `capture_watch` и `control_watch` (`start`/`status`/`stop` — живой захват ETW), живой `aba_test` с `settingsPatchB` и ожиданием готовности `supervisor-state.json` (26,4 с, `ok=True`, `rolledBackToA=True`, фазы A1/B/A2), а также полный цикл пользовательских правил, маршрутов программ, своего списка, `GameFilter` и снимков отката.

## Зачем

1. **Автономная диагностика и починка.** Когда перестаёт открываться сайт, сервис или игра, ИИ-агент сам собирает факты (`get_status`, `where`, `run_doctor`, `probe_site`, `get_watch`), проверяет гипотезу через A/B/A-тест и применяет минимальное исправление.
2. **Защита от потери связи с самим агентом.** Облачный ИИ-агент ходит в свой API через интернет пользователя. Если рискованная правка (смена режима, пресета, DNS, сервера или `KillSwitch`) обрывает сеть, встроенный таймер автоотката (`ConfigSnapshotStore`) сам возвращает прежние настройки и перезапускает движки.
3. **Изоляция секретов.** Ссылки подписок, ключи VPN (`vless://`, UUID, пароли), секрет Clash API и учётные данные `health-in`/TG-прокси фильтруются хостом (`ModAutomationHost`) ещё до границы `ModApi` и агенту недоступны.

## Как работает

- **Транспорт.**
  - **Streamable HTTP** строго на `http://127.0.0.1:<порт>/mcp` (по умолчанию порт `21095`). Проверяются заголовки `Host`, `Origin` (против CSRF и DNS rebinding из браузера) и `Authorization: Bearer <токен>` (сравнение за постоянное время).
  - **stdio-мостик (`NetZapret.McpBridge.exe`).** Лёгкий консольный процесс без прав администратора для ИИ-клиентов, которые поддерживают только `stdio`. Читает порт и токен из `mods\mcp\data\mcp-settings.json` и пересылает JSON-RPC в локальный HTTP-порт.
- **Три независимых уровня прав** на вкладке **«MCP (ИИ)»** в окне NetZapret:
  1. **Чтение и диагностика** (по умолчанию вкл.) — статус, безопасные настройки, `Doctor`, `where`, списки сервисов/правил/программ/пресетов/рецептов/фейков/серверов/DNS, пины и файл `hosts` (`get_hosts_and_pins`), статус TG Proxy без секретов (`get_tg_proxy_status`), список установленных модов (`list_mods`), очищенные журналы, `watch.log`, снимок сети.
  2. **Тестирование сети и A/B/A** (по умолчанию вкл.) — `probe_site`, `probe_batch`, `run_blockcheck` (полный блокчек по каталогу сервисов с учётом `Bulk` и `NotWorthChecking`), `check_and_refresh_pins` (проверка, автообновление и подбор пинов через посредников), `check_dns`, `check_youtube`, `check_server` (одиночный замер через `health-in` с паузой 3 с, без залпов), `speed_test`, `fix_site` (подбор), `capture_watch` (живой захват «Наблюдения» ETW на заданное окно), `aba_test`.
  3. **Управление и правки** (по умолчанию **выкл.**) — `set_user_rule` (`domain`/`process`/`ip`/`hostlist`/`ipset`), `add_program_route` / `update_program_route` (папка программы с двумя списками доменов/адресов и автопополнением по «Наблюдению»), `set_service_route`, `save_own_list`, `manage_hosts_pins` (наборы каталога, свои пины, вкл/выкл/удаление строк `hosts`, откат по бекапу со сбросом DNS), `set_adapter_dns` (`AdapterDns.ApplyAsync`: `Keep`/`Automatic`/`Resolver`), `control_tg_proxy` (старт/стоп/перезапуск, смена транспорта/подбора/портов, автоподбор), `set_mod_enabled` (вкл/выкл модов без обхода окна доверия для неподтверждённых `.dll` и с защитой от случайного самоотключения MCP), `control_watch` (запуск/остановка фонового «Наблюдения» ETW), `update_settings` (режим, пресет, `Game Filter`, `CaptureWidth`, `FakeSwap`, автонастройка YouTube, DNS/DNSCrypt/роутер/DnsLeakGuard/`AdapterDns`, сервер VPN/WARP/KillSwitch/TlsFragment/RealityMlkem/FakeIpMemory/пулы Selective Routing, локальный прокси, TG Proxy), `control_engines` (`EngineControl`) и снимки отката.
- **Атомарный A/B/A-тест (`AbaTestRunner`).** Выполняет `Снимок A → Замер A1 (с фиксацией IP пробы) → Применение B + перезапуск → Замер B по тем же IP → Гарантированный откат к A в finally + перезапуск → Контрольный замер A2`. Сравнивает `A1`, `B`, `A2` и отличает реальное улучшение (`B_BETTER`) от нестабильной сети (`UNSTABLE_BASELINE`).
- **Методика для агента (`instructions` и промпты).** В ответе `initialize` сервер отдаёт `AgentInstructions` и четыре готовых промпта (`fix_service`, `fix_game`, `fix_youtube`, `compare_presets_aba`). В методике жёстко закреплена **лестница починки (VPN — последним)**:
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
| `gui/NetZapret.Gui/Mods/ModAutomationHost.cs`, `ModAutomationHost.Extended.cs` | Реализация `IModAutomation` в хосте с фильтрацией секретов, `hosts`/пинами, TG Proxy, модами, блокчеком, ETW-наблюдением и `EngineControl` |
| `examples/mcp-mod/` | Официальный мод `NetZapret.McpMod` (`McpProtocolHandler`, `McpHttpServer`, `McpModEntry`) и `bridge/NetZapret.McpBridge` |
| `mods\mcp\data\mcp-settings.json` | Локальные настройки мода (вкл/выкл, порт, Bearer-токен, уровни прав, автооткат) |

Ограничения безопасности:
- По умолчанию сам сервер **выключен**, а право «Управление и правки» снято.
- Изменение `AdapterDns` (`Keep` / `Automatic` / `Resolver`) идёт строго через штатный `AdapterDns.ApplyAsync` (как на вкладке DNS), защищено таймером автоотката и при откате снимка повторно применяет прежний режим `AdapterDns`.
- Вкладку «MCP (ИИ)» можно открыть из бокового меню, трея и поиска `Ctrl+K`; на ней есть кнопки копирования готового JSON-конфига (HTTP и `stdio`) и кнопка мгновенного отката последнего снимка.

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
- `src/NetZapret.Supervisor/ConfigSnapshotStore.cs`, `src/NetZapret.Supervisor/AbaTestRunner.cs`
- `gui/NetZapret.Gui/Mods/ModAutomationHost.cs`, `gui/NetZapret.Gui/Mods/ModAutomationHost.Extended.cs`, `gui/NetZapret.Gui/Mods/ModRuntime.cs`
- `examples/mcp-mod/McpProtocolHandler.cs`, `McpHttpServer.cs`, `McpModEntry.cs`, `McpSettings.cs`, `bridge/Program.cs`
- `tests/NetZapret.Core.Tests/AbaAndSnapshotTests.cs`, `tests/NetZapret.Gui.Tests/McpModTests.cs`
