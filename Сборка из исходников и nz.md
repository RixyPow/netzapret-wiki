---
aliases: [сборка, сборка из исходников, nz, инструмент разбора, известные ограничения, build.cmd, pack.cmd]
tags: [разработка, сборка, диагностика]
для: [разработчики, помощник, пользователи]
кратко: Как собрать NetZapret из исходников (требования к .NET 10 и внешним движкам в tools/), список команд консольного инструмента разбора nz, переключателя nz-dev и актуальные известные ограничения программы.
проверено: 2027-01-02, код efe92b03
---

# Сборка из исходников и nz

## Кратко

Для обычной работы сборка не нужна — достаточно готового архива со страницы
релизов GitHub (`NetZapret-<версия>.zip`). Сборка из исходников нужна, если вы
правите код или хотите использовать консольный инструмент разбора `nz` (он в
пользовательский архив не входит).

## Зачем

1. **Прозрачность и проверка сборки.** Любой разработчик может собрать
   `NetZapret.exe` самостоятельно (`git checkout v<версия>` → `pack.cmd`) и
   сверить SHA-256 исполняемого файла с хэшем в примечаниях к выпуску (хэш
   архива `.zip` зависит от версий внешних движков в `tools\`).
2. **Быстрая диагностика без окна (`nz`).** Консольная утилита `tools/nz` не
   просит прав администратора и не держит своей логики — она вызывает те же
   библиотеки `src/`, что и окно WPF, поэтому даёт ровно те же ответы.

## Как собрать из исходников

### 1. .NET SDK 10 (LTS)

```bash
winget install Microsoft.DotNet.SDK.10
```

### 2. Внешние движки в `tools\`

Бинарные файлы сторонних движков в git не хранятся и подкладываются в папку
`tools\` (подробности раскладки и сверки — в `tools/README.md` и [[Движки]]):

| Движок | Откуда взять | Актуальная версия в поставке | Куда положить |
| --- | --- | --- | --- |
| **sing-box extended** (`windows-amd64`) | [shtorm-7/sing-box-extended](https://github.com/shtorm-7/sing-box-extended/releases) | `1.14.10-extended-2.7.6` | Распаковать в `tools\` (драйвер Wintun вшит в `sing-box.exe`) |
| **winws2** (родная сборка без Cygwin) | [zapret2-fork](https://git.zapret.moe/zapretdiscordyoutube/zapret2-fork/releases) (loop-uh) | `v1.0.9-386-g6e61f5f-native` | `tools\winws2.exe` |
| **tg-ws-proxy-rs** (`x86_64-pc-windows-gnu`) | [valnesfjord/tg-ws-proxy-rs](https://github.com/valnesfjord/tg-ws-proxy-rs/releases) | `2.9.1` | `tools\tg-ws-proxy-rs-<версия>\` с файлом `LICENSE` |
| **dnscrypt-proxy** (`win64`) | [DNSCrypt/dnscrypt-proxy](https://github.com/DNSCrypt/dnscrypt-proxy/releases) | `2.1.22` | `tools\dnscrypt-proxy-<версия>\` с файлом `LICENSE` |

* Обычный `sing-box` вместо `extended` не подойдёт: он не поддерживает `xhttp`, выход MASQUE (WARP) и маскировку AmneziaWG.
* Остальные файлы десинка (WinDivert, списки, модули Lua, образцы пакетов, шаблоны фильтра, каталог сервисов) уже лежат в репозитории копией Zapret GUI `22.0.1.143` в `vendor/zapret-gui`, а пресеты и собственные списки — в `presets\` и `config\lists\`. Подписанные списки `dnscrypt` лежат в `config\dnscrypt\`.
* Без `sing-box` работает всё, кроме VPN; без `winws2` — всё, кроме десинка; без `tg-ws-proxy` — всё, кроме вкладки «TG Proxy»; без `dnscrypt-proxy` — всё, кроме шифрованных резолверов (`build.cmd` соберётся без `tg-ws-proxy`, `pack.cmd` — нет).

### 3. Сборка, тесты и упаковка

```bash
dotnet build                                   # библиотеки src/, Platform.Linux, nz и netzapretd (net10.0)
dotnet test                                    # кроссплатформенные тесты библиотек (NetZapret.sln)
dotnet test gui/NetZapret.Gui.sln              # тесты действующего окна WPF (Windows, net10.0-windows)
dotnet test gui/NetZapret.App.sln              # headless-тесты нового окна Avalonia 12 (net10.0, Windows/Linux)
dotnet test installer/NetZapret.Installer.sln --configuration Release -warnaserror  # веб-установщик NetZapret-Setup.exe (~141 КБ, .NET Framework 4.8)
```

Собранная локальная копия и выпускной архив:

```bash
build.cmd                                      # останавливает движки, раскладывает окно и движки в build\
tools\dev\nz-dev.cmd -Target fork -Ui avalonia # сборка и тестовый запуск нового окна Avalonia 12 под защитой сторожа (вживую ещё не проверено)
pack.cmd                                       # собирает выпускной архив dist\NetZapret-<версия>.zip
release.cmd 1.9.1                              # публикация релиза (только на чистом git-дереве)
```

`build.cmd` раскладывает результат в `build\`, а не в `bin\`: запуск из `bin\`
мешал бы пересборке, пока загруженные сборки удерживаются процессом.

## Инструмент разбора `nz`

`tools/nz` собирается из исходников и в архив релиза не входит. Каждая команда
имеет английское и русское имя:

```bash
nz status                        # состояние: режим, пресет, движки, статус netzapretd (состояние)
nz daemon [ping|status|stop]     # проверить или остановить фоновый демон netzapretd по Unix-сокету (демон)
nz start | stop | restart        # запуск / остановка / перезапуск через netzapretd (Unix-сокет) или открытое окно
nz doctor [--net]                # те же проверки, что раздел «Диагностика»; --net добавляет свидетелей сети и captive portal (диагностика)
nz check <сайт…> [--ab] [--flaky] [--direct]  # проверка одного или нескольких сайтов; --ab: парно без обхода -> с обходом (проверить)
nz where <цель>                  # куда пойдёт и через что разрешится домен, программа или IP (куда)
nz routes [fix]                  # противоречия с пинами и перекрытия приоритета маршрутов; fix — автопочинка порядка (маршруты)
nz fix <сайт>                    # автоподбор пути: как есть, напрямую, десинк, пин, VPN (починить)
nz dns                           # опрос DNS-провайдеров и проверка подмен
nz dns-mode [авто|напрямую|туннель]  # показать или сменить путь DNS движка (днс)
nz voice                         # голос Discord: адреса звука из журнала против списка (голос)
nz youtube [tune]                # зарубежные узлы видео YouTube и автонастройка (ютуб)
nz watch                         # живое ETW-наблюдение за соединениями (наблюдение)
nz report                        # собрать архив отчёта для разбора в reports\ (отчёт)
nz catalog                       # пересобрать снимок каталога Zapret GUI, ~5 мин (каталог)
nz zapret-gui [take]             # сверить или снять копию файлов Zapret GUI в vendor/zapret-gui
```

`nz start`, `nz stop` и `nz restart` сами движки не запускают — они кладут
заявку в `runtime\engines.request.json` открытому окну (включая окно в трее).
Поднять и остановить движки без окна умеет сам `NetZapret.exe --start` и
`NetZapret.exe --stop` (нужны права администратора). С `5bdb6122` (24.12) в `nz`
добавлены сквозная отмена по `Ctrl+C`, очистка секретов в ошибках верхнего
уровня через `LogSecrets.Scrub`, откат конфига при сбое перезапуска движков
в `youtube tune` и `discord tune`, согласование `nz check` с `BlockCheck.Session`,
живое чтение режима через Clash API, проверка неизвестных аргументов и строгие
коды возврата.

## Известные ограничения

* **Программы через VPN и программы мимо VPN.** Вывести программу целиком **мимо**
  VPN (торренты, игры, загрузчики) можно в «Настройках туннеля» → «Программы
  мимо VPN» (`TunnelBypassPrograms`, нативное `process_name → direct` в
  `sing-box`, с версии `1.9.0`; вживую проверено в «Гибриде», «Туннеле» и
  «Игнорировать исключения», под торрент-нагрузкой с входящими пирами не
  замерено). Отправка произвольной программы целиком **через VPN** в «Гибриде»
  остаётся ограниченной устройством Windows: в выборочном режиме `sing-box`
  видит процесс только у соединений, уже попавших в TUN (полного перехвата в
  «Гибриде» нет намеренно — см. [[Режимы работы]] и [[Маршруты]]).
* **Протоколы VPN и транспорт:**
  * Для `VLESS + REALITY` работает автовыбор постквантового `X25519MLKEM768`
    с отпечатком Firefox и `stream-one` для XHTTP (подтверждено на Xray 26.11.9
    и живых серверах).
  * `XDNS` (mKCP поверх DNS) движок не поддерживает — такие серверы пропускаются
    с пояснением.
  * Для **AmneziaWG 3** параметры дополнения, хвостов и таймеров передаются
    в движок, но защита заголовков (`HeaderProtectionKey`) на проверке
    рукопожатие не проходила даже между двумя локальными движками (с живым
    сервером AmneziaWG 3 не проверялось).
  * `TUIC`, `Hysteria` (v1), `AnyTLS`, `WireGuard` и `AmneziaWG` проверены
    приёмкой конфига самим `sing-box`, но не на живых серверах (своих серверов
    этих протоколов у проекта нет). Смена портов у `Hysteria2` (port hopping)
    проверена на локальном сервере, но не у стороннего провайдера.
* **Cloudflare WARP:** на чистой машине в РФ первичная регистрация на
  `api.cloudflareclient.com` часто не проходит напрямую — может понадобиться
  рецепт десинка или минутный запуск через другой VPN; после регистрации запись
  сохраняется в `runtime\engine-cache.db`. Под нагрузкой WARP идёт по одному
  каналу HTTP/2 и неровен — для повседневной работы подписка надёжнее ([[WARP]]).
* **Поставка:** основной релиз — портативный архив `.zip`; отдельно опубликован
  веб-установщик `installer/` ([`installer-v1.0.0`](https://github.com/RixyPow/netzapret/releases/tag/installer-v1.0.0),
  `NetZapret-Setup.exe`, ~141 КБ на встроенном `.NET Framework 4.8`, помечен как
  `Pre-release`, чтобы не пересекаться с автообновлением). Он скачивает
  актуальный выпуск с GitHub в 4 потока, сверяет SHA-256, ставит в
  `%LOCALAPPDATA%\NetZapret` (сохраняя личные настройки при установке поверх)
  и запускает `NetZapret.exe`; дальше программа обновляется сама из окна
  ([[Обновления и защита секретов]]).
* **Покрытие тестами:** на `efe92b03` (02.01.2027, `.NET 10`) — **4 314** тестов ядра (`NetZapret.Core.Tests`, включая `Nfqws2ServiceTests`, `SupervisorLockTests` на реальном Linux `flock`, перенесённые тесты `SubscriptionBook`/`SupervisorArguments`/`TunnelConfig`, тесты `nfqws2`/`nftables`, `NetZapret.Platform.Linux` и Unix-сокет IPC), **668** тестов окна WPF (`NetZapret.Gui.Tests`), **10** headless-тестов нового окна Avalonia 12 (`NetZapret.App.Tests`) и **26** тестов веб-установщика (`NetZapret.Installer.Tests`). В CI обе джобы — `build` (`windows-latest`) и `build-linux` (`ubuntu-latest`, собирает и гоняет `NetZapret.sln`, `gui/NetZapret.App.sln`, `bash -n tools/linux/*.sh` и живой обмен `netzapretd <-> nz` по Unix-сокету) — прошли зелёными (прогон `53229725759`). Для первого живого теста в Linux-ВМ добавлены скрипты `tools/linux/` (`setup-engines.sh`, `smoke-test.sh`, `dev-run.sh`, `install.sh`, `netzapretd.service`) и инструкция `docs/linux-testing.md`. Настоящие TUN, WinDivert, Linux `nfqws2`/`nftables`/`systemd` и интерактивное окно `NetZapret.App` в автотестах не поднимаются и на живой ОС ещё не проверялись.

## Где в коде

* `NetZapret.sln`, `gui/NetZapret.Gui.sln`, `gui/NetZapret.App.sln`, `installer/NetZapret.Installer.sln` — решения и проекты тестов.
* `build.cmd`, `pack.cmd`, `release.cmd`, `tools/dev/nz-dev.ps1`, `tools/linux/` — локальная сборка, dev-переключатель, набор скриптов под Linux, упаковка архива и выпуск.
* `tools/nz/Program.cs` — разбор всех команд `nz`.
* `tools/README.md` — требования к бинарникам в `tools\` и хроника версий движков.
