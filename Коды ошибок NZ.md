---
aliases: [коды ошибок, NZ-коды, errors.txt, EngineErrors, WinDivert коды, ошибки движков]
tags: [разбор, диагностика]
для: [пользователи, разработчики, помощник]
кратко: Справочник стабильных кодов ошибок NZ-* (WinDivert/WFP, sing-box/Wintun, порты, NTSTATUS, обновления и окно), которые попадают в «Диагностику», summary.txt и errors.txt отчёта для разбора.
проверено: 2026-12-17, код 9d197e2c
---

# Коды ошибок NZ

## Кратко

При отказе движка, драйвера, порта, обновления или окна NetZapret присваивает сбою
короткий стабильный код вида `NZ-…` — вместо сырых чисел Windows (`-2144206838`,
`-1073741515`, `1753`) и безликого «код 1» у `sing-box`. Один и тот же код
показывается в «Диагностике», в `summary.txt` и в отдельном файле `errors.txt`
внутри [[Разбор отчёта|отчёта для разбора]].

## Зачем

По одному коду `NZ-…` сразу видно, что случилось и чинится ли это перезапуском
движка или нужна полная перезагрузка Windows / исключение антивируса / смена
порта. Историческое сканирование всех журналов отчёта (`EngineErrors.ScanReport`)
находит коды даже тогда, когда пользователь уже перезагрузил компьютер и снял
отчёт после восстановления.

## Как работает

Классификатор (`EngineErrors` + `WinDivertDriver`) разбирает:

1. **Текущее состояние служб** (`supervisor.state.json` и `tg-ws-proxy-state.json`):
   код выхода процесса (для отрицательных NTSTATUS/HRESULT добавляется hex — как при отказе на старте, так и при внезапном завершении уже работавшего процесса с `e522bd5b`) и
   последнюю фатальную строку журнала.
2. **Все журналы отчёта** (`supervisor.log`, `winws2.log`, `sing-box.log`,
   `tg-ws-proxy.log`, `dnscrypt-proxy.log`, `mods/mod-*.log`, `update.log`,
   `update-failed.log`, `gui.log` и прошлые поколения `*.1.log`). Для `gui.log`
   (с `e522bd5b`), `supervisor*.log` (с `96697518`), а также `update.log`,
   `tg-ws-proxy*.log` и `sing-box*.log` (с `70ecfc45`, по датам строк и баннерам
   запуска супервизора) учитываются записи не старше 7 дней (`LogFreshness` /
   `GuiLogFreshness`), чтобы давние сбои не попадали в шапку свежего отчёта
   (сами файлы уходят в архив целиком). С `0e77cc69` для каждого кода в `errors.txt`
   выводится дата последнего вхождения (включая расчёт смещения `FATAL/ERROR[N]`
   от баннера запуска `sing-box`), а ошибки не из последнего запуска помечаются
   как «из прошлых запусков» и в `errors.txt`, и в `summary.txt`.

Часть кодов помечена как **постоянная** (`Permanent: true`): повторный запуск
процесса её не лечит, поэтому надзор ограничивается одним повтором, а не гоняет
бесконечный цикл перезапусков.

## В NetZapret

### WinDivert и `winws2` (`NZ-WD-*`)

| Код | Исходная ошибка | Причина и что делать | Постоянная |
|---|---|---|---|
| `NZ-WD-002` | Win32 `2` (`ERROR_FILE_NOT_FOUND`) | Нет `Monkey64.sys` (карантин антивируса — исключить папку и перераспаковать) либо файл на месте, но образ драйвера застрял в памяти ядра (часто после Riot Vanguard / Valorant — нужна полная **«Перезагрузка»** Windows, не «Завершение работы») | да (если файл на месте) |
| `NZ-WD-005` | Win32 `5` (`ERROR_ACCESS_DENIED`) | Нет прав администратора или антивирус блокирует `winws2.exe` / `Monkey64.sys` | да |
| `NZ-WD-087` | Win32 `87` (`ERROR_INVALID_PARAMETER`) | Неверный синтаксис фильтра WinDivert в пресете или пользовательском фильтре | да |
| `NZ-WD-433` | Win32 `433` (`ERROR_NO_SUCH_DEVICE`) | Устройство WinDivert занято другим обходом (GoodbyeDPI, чужой `winws` / Zapret GUI) или зависло после остановки — закрыть чужой обход, отключить его службу, при необходимости перезагрузить ПК | нет |
| `NZ-WD-577` | Win32 `577` (`ERROR_INVALID_IMAGE_HASH`) | Windows отклонила цифровую подпись `Monkey64.sys` (повреждённый файл или политика Secure Boot) — перераспаковать архив и перезагрузить ПК | да |
| `NZ-WD-654` | Win32 `654` (`ERROR_DRIVER_FAILED_PRIOR_UNLOAD`) | Прежняя версия драйвера осталась в памяти ядра (в т. ч. при Riot Vanguard) — полная **«Перезагрузка»** Windows | да |
| `NZ-WD-1058` | Win32 `1058` (`ERROR_SERVICE_DISABLED`) | Служба драйвера `Monkey`/`WinDivert` или системная служба базовой фильтрации (`BFE`) отключена — включить `BFE` и перезагрузить ПК | да |
| `NZ-WD-1072` | Win32 `1072` (`ERROR_SERVICE_MARKED_FOR_DELETE`) | Служба драйвера помечена на удаление, но прежний экземпляр ещё в памяти — закрыть сторонние обходы и сделать полную **«Перезагрузку»** Windows | да |
| `NZ-WD-1275` | Win32 `1275` (`ERROR_DRIVER_BLOCKED`) | Загрузка `Monkey64.sys` заблокирована защитой ядра / HVCI («Целостность памяти»), списком уязвимых драйверов или антивирусом | да |
| `NZ-WD-1753` | Win32 `1753` (`EPT_S_NOT_REGISTERED`) | Остановлена или отключена «Служба базовой фильтрации» (`BFE`) — запустить `BFE` в `services.msc` и перезапустить движки | да |
| `NZ-WD-WFP-INUSE` | `0x8032000A` (`FWP_E_IN_USE`), `0x80320009` (`FWP_E_ALREADY_EXISTS`) | Объекты фильтрации WFP остались заняты в драйвере WinDivert или подсистеме WFP/BFE: `WinwsService` (с `110e4848`) один раз выгружает наш драйвер `Monkey` и повторяет запуск; если драйвер уже успел выгрузиться сам (`1060`/`1062`, с `e66122de`), надзор выдерживает паузу освобождения WFP и всё равно один раз повторяет запуск внутри `StartAsync` (не замерено вживую); если ошибка повторяется после реальной выгрузки `Monkey` (или рядом есть Riot Vanguard), с `8fbc5b27` сбой сразу считается постоянным — нужна полная **«Перезагрузка»** Windows (на Win 11 `26200`/`26300` может возникать и без античита, блокируя даже `FwpmTransactionCommit0` с новыми GUID); с `9d197e2c` диагноз также проверяет `OtherBypassScan` и называет найденный рядом чужой обход (работающий процесс или службу автозапуска вроде `zapret`), предлагая отключить её перед перезагрузкой (не замерено вживую); с `621894f5` красная строка остаётся, но всплывающий тост «Отправить отчёт?» не поднимается | при Vanguard или после неудачной выгрузки `Monkey` — да; иначе — нет |
| `NZ-WFP-INUSE` | `kill switch: не удалось применить правила, код 0x8032000A` / `0x80320009` | Подсистема фильтрации Windows (WFP / служба BFE) залипла и не даёт применять правила «Защиты DNS» или Kill Switch (с `8fbc5b27`, на практике наблюдается на Win 11 `26300` вместе с `NZ-WD-WFP-INUSE`) — нужна полная **«Перезагрузка»** Windows | да |
| `NZ-WD-WFP-LAYER` | `0x80320001` / `0x80320003` / `0x80320004` (`FWP_E_*`) | Не найден слой или callout WFP — остановить движки, подождать несколько секунд и запустить снова (иначе перезагрузка) | нет |
| `NZ-WD-DUP` | `already running with the same filter` | Уже запущена вторая копия `winws2` с тем же фильтром — закрыть лишний `winws2.exe` в диспетчере задач (или Zapret GUI) | нет |
| `NZ-WD-CONFIG` | `cannot open`, `error loading`, `invalid/unknown option` | `winws2` не смог прочитать список, Lua-модуль или параметр пресета — проверить целостность папки или выбрать встроенный пресет | да |
| `NZ-WD-LUA-PANIC` | SEH-коды LuaJIT `0xE24C4A00..0xE24C4A05` (например, `-498316798` / `0xE24C4A02`, `LUA_ERRRUN`) | Неперехваченная ошибка LuaJIT внутри `winws2` вне `lua_pcall` (в сборке `v1.0.8-128-g43b95e9-native` вызвана коммитом `7b0d8ce`, откаченным в `bol-van/zapret2` `16c72de` / `v1.0.9`; в NetZapret `1.11.2`, `ba635b2a`, `winws2` временно откачен на `v1.0.8-103-g63c6fe1-native` до выхода `v1.0.9-native`) — надзор перезапустит движок автоматически; при частых падениях обновить NetZapret | нет |

### Туннель: `sing-box` и Wintun (`NZ-SB-*`)

| Код | Исходная ошибка | Причина и что делать | Постоянная |
|---|---|---|---|
| `NZ-SB-WINTUN-MEM` | Wintun Code 38 (`previous version of the driver is still in memory`) | Драйвер `wintun.sys` застрял в памяти ядра (часто после Riot Vanguard / Valorant) — нужна полная **«Перезагрузка»** Windows | да |
| `NZ-SB-TUN-EXISTS` | `Cannot create a file when that file already exists` | Адаптер [[TUN]] занят оставшимся процессом `sing-box.exe` — остановить движки, снять лишний `sing-box.exe` в диспетчере задач | нет |
| `NZ-SB-TUN-ADDR-INUSE` | `configure tun interface: set ipv4/ipv6 address: The object already exists` | Адрес адаптера [[TUN]] (`172.19.0.1/30`) уже занят другим поднятым VPN-клиентом (например, Happ, v2rayN, Hiddify) — отключить другой VPN и запустить движки снова; с `abfbd4f2` не вызывает тост «Отправить отчёт?» | да |
| `NZ-SB-WINTUN-LOAD` | Ошибка создания адаптера `wintun` (`Access is denied`, `A required privilege is not held by the client` / `ERROR_PRIVILEGE_NOT_HELD`, `The device is not ready for use` / `ERROR_NOT_READY`, `The wait operation timed out` / `WAIT_TIMEOUT`, `digital signature`, `Failed to setup adapter`, `The system cannot find the file specified` и др.) | Windows не дала поднять Wintun — проверить права администратора, исключения антивируса (для `ERROR_NOT_READY` с `2b6c752c` отдельная подсказка про ESET/Kaspersky), привилегии `SeDebugPrivilege` / `SeLoadDriverPrivilege` (`whoami /priv`, с `e42371e2` отдельная подсказка и упоминание Riot Vanguard при наличии `vgk`) и оставшиеся процессы `sing-box.exe` в диспетчере задач; при повторении выполнить полную **«Перезагрузку»** ПК (отдельный `wintun.dll` не нужен: `sing-box` несёт драйвер в себе) | да (для `WAIT_TIMEOUT` — нет) |
| `NZ-SB-PORT-INUSE` | `address already in use` | Локальный порт туннеля (Clash API, локальный прокси или DNS) занят другой программой — перезапустить движки для подбора свободного порта или закрыть конфликтующую программу | нет |
| `NZ-SB-PORT-FORBIDDEN` | `forbidden by its access permissions` (`WSAEACCES`) | Порт попал в зарезервированный диапазон Windows / Hyper-V / WinNAT — перезапустить движки (автоподбор сдвинет порт) или сменить порт в настройках | нет |
| `NZ-SB-CACHE` | `open cache`, `engine-cache.db`, `bbolt` | Файл кэша `runtime\engine-cache.db` занят или повреждён — остановить движки, удалить `runtime\engine-cache.db` и запустить снова | нет |
| `NZ-SB-NO-IFACE` | `no available network interface`, `default interface not found` | Нет активного сетевого адаптера — проверить Wi-Fi или кабель | нет |
| `NZ-SB-CONFIG` | `decode/parse config`, `initialize outbound/inbound/dns`, `unknown outbound` | `sing-box` отклонил собранный конфиг (обычно неподдерживаемый параметр сервера подписки или режима DNS) — проверить вкладки «VPN» и «DNS» | да |

### Прочие службы, порты и системные коды (`NZ-PORT-*`, `NZ-DNS-*`, `NZ-SYS-*`, `NZ-START-*`)

| Код | Исходная ошибка | Причина и что делать | Постоянная |
|---|---|---|---|
| `NZ-PORT-INUSE` | `WSAEADDRINUSE` (`os error 10048`) | Локальный порт вспомогательной службы (`tg-ws-proxy`, `dnscrypt-proxy`, мода) занят другой программой — с `efc27907` диагностика и ошибка называют конкретный процесс и PID (например, сторонний `TgWsProxy_windows`); закрыть конфликтующую программу или сменить порт | да |
| `NZ-PORT-FORBIDDEN` | `WSAEACCES` (`os error 10013`) при привязке порта (`bind`/`listen`) | Порт вспомогательной службы зарезервирован Windows / Hyper-V / WinNAT — сменить порт в настройках | да |
| `NZ-FW-BLOCKED` | `WSAEACCES` (`os error 10013`) при исходящем `TCP connect` / `dial tcp` / `connectex` | Брандмауэр Windows, WFP, антивирус или сторонняя VPN-служба (например, Cloudflare WARP) запретили исходящее подключение движка (`sing-box`, `tg-ws-proxy`) — проверить правила брандмауэра и сторонние VPN-службы | нет |
| `NZ-DNS-NO-SERVER` | `No servers configured`, `Unable to retrieve`, `cannot be resolved` | `dnscrypt-proxy` не получил список или сертификаты серверов — проверить сеть или выбрать другой резолвер на вкладке «DNS» | нет |
| `NZ-SYS-DLL` | `0xC0000135` (`STATUS_DLL_NOT_FOUND`) | Не хватает DLL (`WinDivert.dll` или системной библиотеки) — проверить карантин антивируса, добавить папку в исключения Defender и перераспаковать архив | да |
| `NZ-SYS-ACCESS` | `0xC0000022` (`STATUS_ACCESS_DENIED`) | Windows или антивирус запретили запуск исполняемого файла движка — добавить папку в исключения Defender и запускать от администратора | да |
| `NZ-SYS-CRASH` | `0xC0000005`, `0xC0000374`, `0xC0000409` | Аварийное падение процесса движка (ошибка памяти) — перезапустить движки; если повторяется, прислать отчёт | нет |
| `NZ-ENGINE-MISSING` | — | Исполняемый файл движка отсутствует в `engines` — проверить карантин Defender и перераспаковать архив | — |
| `NZ-START-FAIL` | — | Windows не дала стартовать процессу — проверить права администратора и антивирус | — |
| `NZ-START-TIMEOUT` | — | Служба запустилась, но не прошла проверку готовности за отведённый срок (20 с по умолчанию, 40 с для `sing-box` с `71d10e17`; в `sing-box.log` пишется заметка о неответившем Clash API) — смотреть журнал службы | — |

### Обновления и окно (`NZ-UPD-*`, `NZ-GUI-*`)

| Код | Источник | Причина и что делать |
|---|---|---|
| `NZ-UPD-LOCKED` | `update.log` / `update-failed.log` (`ERROR 32`) | Файл движка или драйвера был занят при замене — остановить движки (или перезагрузить ПК) и обновиться снова |
| `NZ-UPD-ACCESS` | `update.log` / `update-failed.log` (`ERROR 5`) | Антивирус или нехватка прав помешали замене файлов — добавить папку NetZapret в исключения Defender |
| `NZ-UPD-FAILED` | `update-failed.log` | Обновление завершилось с ошибкой, часть файлов не заменилась — смотреть `update.log` и `update-failed.log` |
| `NZ-GUI-CRASH` | `logs/gui.log` | Необработанное исключение окна NetZapret — смотреть стек в `gui.log` |

## Где в коде

- `src/NetZapret.Supervisor/EngineErrors.cs` — `DiagnoseSystemExit`, `DiagnoseWinws`, `DiagnoseSingBox`, `DiagnoseAuxService`, `DescribeKnownCode`, `ScanReport`, `FormatReport`.
- `src/NetZapret.Zapret/WinDivertDriver.cs` — `Diagnose`, `IsDriverFailureLine`, `IsPermanentError` для всех `NZ-WD-*`.
- `src/NetZapret.Supervisor/SupportReport.cs` — запись блока кодов ошибок в `summary.txt` и файла `errors.txt`.
