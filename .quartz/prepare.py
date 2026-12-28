"""Подготовка статей хранилища Obsidian netzapret-wiki для сборки Quartz 4.

Не меняет исходные файлы репозитория — работает только с копией в целевом
каталоге `content/` внутри сборочной директории Quartz:
- копирует все статьи `.md` (кроме README.md и скрытых каталогов);
- переносит `Главная.md` в `index.md`, добавляет в её шапку панель со ссылками
  на скачивание NetZapret, GitHub и Telegram;
- переносит первый заголовок `# …` в YAML `title:` и убирает дубль H1 из тела
  (Quartz рисует `title` сам в компоненте ArticleTitle);
- прокидывает наше поле `кратко:` в `description:` (SEO meta description) и
  дату из `проверено: YYYY-MM-DD, ...` в `modified:` (дата обновления).
"""

from __future__ import annotations

import json
import os
import re
import shutil
import sys
import zipfile
from pathlib import Path

SKIP_DIRS = {".git", ".github", ".obsidian", ".quartz", "node_modules"}
SKIP_FILES = {"README.md"}

DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
WS_RE = re.compile(r"\s")


def quartz_slug(rel_no_ext: str) -> str:
    """Воспроизводит sluggify из Quartz (quartz/util/path.ts), чтобы пути raw/*.md совпадали со slug."""
    parts: list[str] = []
    for segment in rel_no_ext.split("/"):
        seg = WS_RE.sub("-", segment)
        seg = seg.replace("&", "-and-").replace("%", "-percent").replace("?", "").replace("#", "")
        parts.append(seg)
    return "/".join(parts).rstrip("/")

INDEX_HERO = """<div class="nz-hero">
  <a class="nz-btn nz-btn-primary" href="https://github.com/RixyPow/netzapret/releases/download/installer-v1.0.0/NetZapret-Setup.exe"><svg class="nz-ico" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7.5"/><path d="M4.75 7.25L8 10.5l3.25-3.25"/><path d="M2.5 12.75h11"/></svg>Скачать NetZapret (141 КБ)</a>
  <a class="nz-btn" href="https://github.com/RixyPow/netzapret/releases/latest">Портативный .zip</a>
  <a class="nz-btn" href="https://github.com/RixyPow/netzapret">GitHub</a>
  <a class="nz-btn" href="https://t.me/netzapret23">Telegram @netzapret23</a>
</div>
"""

INDEX_CARDS = """<div class="nz-cards">
  <a class="nz-card" href="./Режимы-работы">
    <span class="nz-card-title">Режимы работы и маршруты</span>
    <span class="nz-card-desc">«Десинк», «Туннель», «Гибрид» и как выбрать нужный</span>
  </a>
  <a class="nz-card" href="./YouTube">
    <span class="nz-card-title">YouTube и видео</span>
    <span class="nz-card-desc">Зарубежные узлы Google, QUIC и модуль YT FIX</span>
  </a>
  <a class="nz-card" href="./Туннель/Форматы-ключей-и-подписок">
    <span class="nz-card-title">Туннель, ключи и WARP</span>
    <span class="nz-card-desc">VLESS, AmneziaWG, YAML-подписки, WARP и локальный прокси</span>
  </a>
  <a class="nz-card" href="./Discord-и-игры">
    <span class="nz-card-title">Discord, голос и игры</span>
    <span class="nz-card-desc">Голосовые каналы, game filter, Riot и обучение маршрутов</span>
  </a>
  <a class="nz-card" href="./Разбор-отчёта">
    <span class="nz-card-title">Диагностика и разбор</span>
    <span class="nz-card-desc">Разбор по симптомам, проверка блокировок и коды NZ-*</span>
  </a>
  <a class="nz-card" href="./Моды">
    <span class="nz-card-title">Моды, MCP и сборка</span>
    <span class="nz-card-desc">Плагины .nzmod, AdBlock, Коллектор VPN, 65 инструментов MCP и nz</span>
  </a>
</div>
"""


def split_frontmatter(text: str) -> tuple[list[str], str]:
    normalized = text.replace("\r\n", "\n")
    if not normalized.startswith("---\n"):
        return [], normalized

    end = normalized.find("\n---\n", 4)
    if end == -1:
        if normalized.endswith("\n---"):
            end = len(normalized) - 4
            return normalized[4:end].splitlines(), ""
        return [], normalized

    fm_lines = normalized[4:end].splitlines()
    body = normalized[end + 5 :]
    return fm_lines, body


def extract_first_h1(body: str) -> tuple[str | None, str]:
    lines = body.splitlines()
    for i, line in enumerate(lines):
        stripped = line.strip()
        if not stripped:
            continue
        if stripped.startswith("# "):
            title = stripped[2:].strip()
            rest = "\n".join(lines[:i] + lines[i + 1 :]).lstrip("\n")
            return title, rest
        break
    return None, body


def read_yaml_scalar(fm_lines: list[str], key: str) -> str | None:
    prefix = f"{key}:"
    for line in fm_lines:
        if line.startswith(prefix):
            val = line[len(prefix) :].strip()
            if (val.startswith('"') and val.endswith('"')) or (val.startswith("'") and val.endswith("'")):
                val = val[1:-1]
            return val
    return None


def has_yaml_key(fm_lines: list[str], key: str) -> bool:
    prefix = f"{key}:"
    return any(line.startswith(prefix) for line in fm_lines)


def yaml_quote(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def sanitize_fm_lines(fm_lines: list[str]) -> list[str]:
    """Оборачивает в кавычки скалярные значения с `: ` внутри (иначе js-yaml падает)."""
    out: list[str] = []
    for line in fm_lines:
        if ":" in line and not line.startswith((" ", "\t", "-")):
            key, val = line.split(":", 1)
            vs = val.strip()
            if vs and not vs.startswith(("[", "{", '"', "'")) and (": " in vs or vs.endswith(":")):
                out.append(f"{key}: {yaml_quote(vs)}")
                continue
        out.append(line)
    return out


def transform_markdown(text: str, stem: str, is_index: bool) -> str:
    fm_lines, body = split_frontmatter(text)
    h1, body = extract_first_h1(body)

    title = "База знаний" if is_index else (h1 or stem)
    new_fm = sanitize_fm_lines(fm_lines)

    if not has_yaml_key(new_fm, "title"):
        new_fm.insert(0, f"title: {yaml_quote(title)}")

    if not has_yaml_key(new_fm, "description"):
        short = read_yaml_scalar(fm_lines, "кратко")
        if short:
            new_fm.append(f"description: {yaml_quote(short)}")
        elif is_index:
            new_fm.append(
                f"description: {yaml_quote('Открытая база знаний по NetZapret — диспетчеру трафика для Windows (Zapret 2, sing-box, Telegram Proxy, DNS, моды и диагностика).')}"
            )

    if not has_yaml_key(new_fm, "modified"):
        checked = read_yaml_scalar(fm_lines, "проверено")
        if checked:
            m = DATE_RE.search(checked)
            if m:
                new_fm.append(f"modified: {m.group(1)}")

    if is_index:
        # Добавляем alias «Главная», чтобы [[Главная]] тоже вела на корень сайта.
        patched_aliases = False
        for idx, line in enumerate(new_fm):
            if line.startswith("aliases:") and "[" in line and "]" in line:
                if "Главная" not in line:
                    new_fm[idx] = line.replace("[", "[Главная, ", 1)
                patched_aliases = True
                break
        if not patched_aliases:
            new_fm.append("aliases: [Главная, Оглавление, Начало]")
        # Кнопки скачивания сразу после первого абзаца, карточки разделов — перед «Порядок чтения».
        if "\n\n" in body:
            first_para, rest = body.split("\n\n", 1)
            body = f"{first_para}\n\n{INDEX_HERO}\n{rest}"
        else:
            body = f"{INDEX_HERO}\n{body}"
        if "\n## Порядок чтения" in body:
            body = body.replace("\n## Порядок чтения", f"\n{INDEX_CARDS}\n## Порядок чтения", 1)
        else:
            body = f"{body}\n\n{INDEX_CARDS}"

    fm_block = "---\n" + "\n".join(new_fm) + "\n---\n\n"
    return fm_block + body


def prepare(src_dir: Path, dst_dir: Path, static_dir: Path | None = None) -> tuple[int, int]:
    if dst_dir.exists():
        shutil.rmtree(dst_dir)
    dst_dir.mkdir(parents=True, exist_ok=True)

    raw_dir: Path | None = None
    zip_path: Path | None = None
    if static_dir is not None:
        raw_dir = static_dir / "raw"
        if raw_dir.exists():
            shutil.rmtree(raw_dir)
        raw_dir.mkdir(parents=True, exist_ok=True)
        zip_path = static_dir / "netzapret-wiki.zip"

    count = 0
    zip_entries: list[tuple[Path, str]] = []

    for root, dirs, files in os.walk(src_dir):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not d.startswith("."))
        rel_root = Path(root).relative_to(src_dir)

        for fname in sorted(files):
            if not fname.endswith(".md"):
                continue

            src_file = Path(root) / fname
            rel_posix = (rel_root / fname).as_posix() if rel_root != Path(".") else fname
            zip_entries.append((src_file, f"netzapret-wiki/{rel_posix}"))

            if rel_root == Path(".") and fname in SKIP_FILES:
                continue

            is_index = rel_root == Path(".") and fname == "Главная.md"
            target_rel = Path("index.md") if is_index else rel_root / fname
            target_file = dst_dir / target_rel
            target_file.parent.mkdir(parents=True, exist_ok=True)

            raw = src_file.read_text(encoding="utf-8-sig")
            transformed = transform_markdown(raw, src_file.stem, is_index=is_index)
            target_file.write_text(transformed, encoding="utf-8", newline="\n")

            if raw_dir is not None:
                rel_no_ext = target_rel.with_suffix("").as_posix()
                slug = "index" if is_index else quartz_slug(rel_no_ext)
                raw_target = raw_dir / f"{slug}.md"
                raw_target.parent.mkdir(parents=True, exist_ok=True)
                raw_target.write_text(raw.replace("\r\n", "\n"), encoding="utf-8", newline="\n")

            count += 1

    zip_size = 0
    if zip_path is not None:
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
            for src_file, arcname in zip_entries:
                zf.write(src_file, arcname=arcname)
        zip_size = zip_path.stat().st_size

    return count, zip_size


def main() -> None:
    if len(sys.argv) not in (3, 4):
        sys.exit("Использование: prepare.py <src_wiki_dir> <dst_quartz_content_dir> [dst_quartz_static_dir]")

    src = Path(sys.argv[1]).resolve()
    dst = Path(sys.argv[2]).resolve()
    static_dir = Path(sys.argv[3]).resolve() if len(sys.argv) == 4 else None
    total, zip_size = prepare(src, dst, static_dir)
    if static_dir is not None:
        print(f"Подготовлено статей: {total} -> {dst}; raw/ и netzapret-wiki.zip ({zip_size // 1024} КБ) -> {static_dir}")
    else:
        print(f"Подготовлено статей: {total} -> {dst}")


if __name__ == "__main__":
    main()
