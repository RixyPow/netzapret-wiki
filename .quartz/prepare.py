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
from pathlib import Path

SKIP_DIRS = {".git", ".github", ".obsidian", ".quartz", "node_modules"}
SKIP_FILES = {"README.md"}

DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")

INDEX_HERO = """<div class="nz-hero">
  <a class="nz-btn nz-btn-primary" href="https://github.com/RixyPow/netzapret/releases/download/installer-v1.0.0/NetZapret-Setup.exe">⬇ Скачать NetZapret (141 КБ)</a>
  <a class="nz-btn" href="https://github.com/RixyPow/netzapret/releases/latest">Портативный .zip</a>
  <a class="nz-btn" href="https://github.com/RixyPow/netzapret">GitHub</a>
  <a class="nz-btn" href="https://t.me/netzapret23">Telegram @netzapret23</a>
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

    title = "Вики NetZapret" if is_index else (h1 or stem)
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
        body = INDEX_HERO + body

    fm_block = "---\n" + "\n".join(new_fm) + "\n---\n\n"
    return fm_block + body


def prepare(src_dir: Path, dst_dir: Path) -> int:
    if dst_dir.exists():
        shutil.rmtree(dst_dir)
    dst_dir.mkdir(parents=True, exist_ok=True)

    count = 0
    for root, dirs, files in os.walk(src_dir):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and not d.startswith(".")]
        rel_root = Path(root).relative_to(src_dir)

        for fname in sorted(files):
            if not fname.endswith(".md"):
                continue
            if rel_root == Path(".") and fname in SKIP_FILES:
                continue

            src_file = Path(root) / fname
            is_index = rel_root == Path(".") and fname == "Главная.md"
            target_rel = Path("index.md") if is_index else rel_root / fname
            target_file = dst_dir / target_rel
            target_file.parent.mkdir(parents=True, exist_ok=True)

            raw = src_file.read_text(encoding="utf-8-sig")
            transformed = transform_markdown(raw, src_file.stem, is_index=is_index)
            target_file.write_text(transformed, encoding="utf-8", newline="\n")
            count += 1

    return count


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit("Использование: prepare.py <src_wiki_dir> <dst_quartz_content_dir>")

    src = Path(sys.argv[1]).resolve()
    dst = Path(sys.argv[2]).resolve()
    total = prepare(src, dst)
    print(f"Подготовлено статей: {total} -> {dst}")


if __name__ == "__main__":
    main()
