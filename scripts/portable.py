"""Local-only backup and restore. No credentials, plugins or workspaces in ZIPs."""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit
from urllib.request import url2pathname
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

import cards
from assets import LIMIT, checked, digest, page_count, read_json, save, serialized, sha, target
import json

INDEX = ".research/library.json"
FORMAT = "research-vault-private-1"
DIRS = {"Home", "Projects", "Papers", "Notes", "Attachments", "Routes", "Templates", "Views"}


def timestamp():
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")


def backup(vault, path, stamp):
    name = path.relative_to(vault).as_posix()
    dest = target(vault, f".research/backups/{stamp}/{name}")
    save(dest, path.read_bytes())


def front(text):
    m = re.match(r"\A\ufeff?---[ \t]*\r?\n(.*?)(?m:^---[ \t]*\r?$)", text, re.S)
    return m[1] if m else ""


def field(header, key):
    rows = re.findall(rf"(?m)^{key}:[ \t]*(.*?)[ \t]*\r?$", header)
    if len(rows) != 1:
        raise ValueError(f"需要唯一字段 {key}")
    return rows[0].strip("'\"")


def paper_cards(vault, catalog):
    """Read only the selected project's papers. Resolve identity before slug."""
    by_id = {cards.paper_id(p["paper_id"]): p for p in catalog["papers"]}
    if len(by_id) != len(catalog["papers"]):
        raise ValueError("书目中的论文标识重复")
    cards_by_slug = {}
    for p in sorted(target(vault, "Papers").rglob("*.md")):
        safe = target(vault, p.relative_to(vault).as_posix())
        header = front(safe.read_bytes().decode("utf-8"))
        if not re.search(r"(?m)^paper_id:", header):
            continue
        pid = cards.paper_id(field(header, "paper_id"))
        if pid not in by_id:
            continue
        slug = field(header, "slug")
        value = field(header, "read")
        if slug != by_id[pid]["slug"] or slug in cards_by_slug or value not in ("true", "false"):
            raise ValueError(f"论文标识、短名或进度冲突 {safe.name}")
        cards_by_slug[slug] = (safe, value == "true")
    missing = [p["slug"] for p in catalog["papers"] if p["slug"] not in cards_by_slug]
    if missing:
        raise ValueError(f"未找到全部论文卡 {missing}")
    return cards_by_slug


def progress(vault, catalog, *, out=None, inputs=None, apply=False):
    records = paper_cards(vault, catalog)
    current = {k for k, (_, done) in records.items() if done}
    if out:
        payload = dict(version=1, read=[k for k in records if k in current],
                       saved=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"))
        save(out, serialized(payload))
        print(f"已导出 {len(current)}/{len(records)} · {out}")
        return 0
    proposed = None
    conflict = False
    for path in inputs:
        obj = read_json(path)
        values = obj.get("read") if isinstance(obj, dict) else None
        if (not isinstance(values, list) or type(obj.get("version")) is not int or obj["version"] != 1
                or any(not isinstance(s, str) or s not in records for s in values)
                or len(set(values)) != len(values)):
            raise ValueError(f"进度文件的版本、短名或格式有误 {path.name}")
        incoming = set(values)
        print(f"{path.name} · 已读 {len(incoming)} · 新勾选 {sorted(incoming-current)} · 取消 {sorted(current-incoming)}")
        if proposed is not None and proposed != incoming:
            print("备份间不一致，涉及", sorted(incoming ^ proposed))
            conflict = True
        if proposed is None:
            proposed = incoming
    if conflict:
        print("未导入，请只指定一份可信备份。")
        return 2
    if not apply or proposed == current:
        print("未写入。" if proposed == current else "预览完成，添加 --apply 才会写入。")
        return 0
    changes = {}
    for slug in proposed ^ current:
        path, old = records[slug]
        raw = path.read_bytes()
        text = raw.decode("utf-8")
        header = front(text)
        new, n = re.subn(r"(?m)^read:[ \t]*(true|false)([ \t]*\r?)$",
                         lambda m: f"read: {str(not old).lower()}{m[2]}", header)
        if n != 1:
            raise ValueError(f"请先在 Obsidian 中将 {slug} 的 read 设为复选框")
        changes[path] = (raw, text.replace(header, new, 1).encode("utf-8"))
    stamp = timestamp()
    for path in changes:
        backup(vault, path, stamp)
    written = []
    try:
        for path, (old, new) in changes.items():
            if path.read_bytes() != old:
                raise ValueError(f"导入期间有并发编辑 {path.name}")
            save(path, new, replace=True)
            written.append(path)
    except Exception:
        for path in written:
            if path.read_bytes() == changes[path][1]:
                save(path, changes[path][0], replace=True)
        raise
    print(f"已更新 {len(written)} 张卡 · 备份位于 .research/backups/{stamp}")
    return 0


def chinese(catalog):
    return [{"number": f["number"], "kind": "zh", "pages": f["pages"],
             "path": "Chinese/OriginalLayout/" + Path(f["path"]).name.replace("-Original.pdf", "-zh-layout.pdf")}
            for f in catalog["files"] if f["kind"] == "en"]


def extras(catalog):
    for item in catalog["files"]:
        if item["kind"] == "supplement":
            yield "Chinese/Supplements/" + Path(item["path"]).stem + "-zh.pdf"
        elif item["number"] <= 4:
            yield "Chinese/" + Path(item["path"]).name.replace("-Original.pdf", "-zh.pdf")


def known_translations(vault, catalog, overlay=None):
    allowed = {d["path"]: d for d in chinese(catalog)}
    index = overlay or target(vault, INDEX)
    records = read_json(index)["files"] if index.exists() or overlay else []
    checked_files = {}
    for f in records:
        if f["kind"] != "zh":
            continue
        name = f["path"]
        if name not in allowed or f["pages"] != allowed[name]["pages"]:
            raise ValueError(f"无法识别译文 {name}")
        checked_files[name] = dict(allowed[name], sha256=f["sha256"])
    return list(checked_files.values())


def proxy_location(vault, root, item):
    name = Path(item["path"]).name
    p = target(vault, f"References/{name}")
    if not p.exists():
        return target(root, item["path"])
    if p.stat().st_size >= 300 or not p.is_file():
        raise ValueError(f"代理非短链接 {name}")
    uri = urlsplit(p.read_text(encoding="utf-8").strip())
    if uri.scheme != "file" or uri.netloc or uri.query or uri.fragment:
        raise ValueError(f"无效的本地代理 {name}")
    source = Path(url2pathname(uri.path)).resolve()
    if not source.is_relative_to(root):
        raise ValueError(f"代理目标超出所选 PDF 目录 {name}，请先执行 repair")
    return source


def export(vault, root, catalog, out, overlay, include_english, archive_extras, partial):
    selected = paper_cards(vault, catalog)
    base = catalog["files"]
    known = {f["path"]: f for f in known_translations(vault, catalog, overlay)}
    planned = list(base) if include_english else []
    for d in chinese(catalog):
        planned.append(known.get(d["path"], d))
    if archive_extras:
        planned.extend(dict(kind="archive", path=x) for x in extras(catalog))
    if out.exists():
        raise FileExistsError(f"不会覆盖已有文件 {out}")
    out.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=out.parent, delete=False) as tmp:
        temp = Path(tmp.name)
    manifest = dict(format=FORMAT, created=timestamp(), entries={}, files=[])
    try:
        with ZipFile(temp, "w") as z:
            for folder in sorted(DIRS):
                for path in sorted(target(vault, folder).rglob("*")):
                    rel = path.relative_to(vault)
                    if not path.is_file() or any(p.startswith(".") for p in rel.parts):
                        continue
                    src = target(vault, rel.as_posix())
                    if src.stat().st_size > LIMIT:
                        raise ValueError(f"附件大于 200 MiB，需另行备份 {rel}")
                    data = src.read_bytes()
                    key = "Vault/" + rel.as_posix()
                    manifest["entries"][key] = sha(data)
                    z.writestr(key, data, compress_type=ZIP_DEFLATED)
            for d in planned:
                name = d["path"]
                p = target(root, name) if d["kind"] == "archive" else proxy_location(vault, root, d)
                if not p.is_file():
                    if partial or d["kind"] == "archive":
                        print(f"未包含 {name}")
                        continue
                    raise FileNotFoundError(f"缺少源文件 {name}")
                if p.stat().st_size > LIMIT:
                    raise ValueError(f"超过文件大小限制 {name}")
                data = p.read_bytes()
                item = dict(d)
                item.setdefault("sha256", sha(data))
                if "pages" not in item:
                    item["pages"] = page_count(data)
                checked(data, item)
                manifest["files"].append(item)
                key = "PDF/" + name
                manifest["entries"][key] = item["sha256"]
                z.writestr(key, data, compress_type=ZIP_STORED)
            z.writestr("manifest.json", serialized(manifest))
        with ZipFile(temp) as z:
            validate(z, vault, root, catalog)
        # The archive can be large. Copy exclusively instead of overwriting.
        import shutil
        with out.open("xb") as dst, temp.open("rb") as src:
            shutil.copyfileobj(src, dst, 1024 * 1024)
    finally:
        temp.unlink(missing_ok=True)
    counts = Counter(x["kind"] for x in manifest["files"])
    print(f"已回读校验私人包 · {dict(counts)} · 已读 {sum(done for _, done in selected.values())}")
    print(f"{out} · SHA-256 {digest(out)}")


def validate(z, vault, root, catalog):
    """Fully verify ZIP before writing. No extractall, no plugin files."""
    names = z.namelist()
    if (len(names) != len(set(n.casefold() for n in names)) or len(names) > 50000
            or z.getinfo("manifest.json").file_size > 16 * 1024 * 1024
            or any(r.file_size > LIMIT for r in z.infolist())
            or sum(r.file_size for r in z.infolist()) > 16 * 1024 ** 3):
        raise ValueError("压缩包有重复名称或超出大小限制")
    manifest = json.loads(z.read("manifest.json"))
    if manifest["format"] != FORMAT or set(names) != set(manifest["entries"]) | {"manifest.json"}:
        raise ValueError("私人包格式或文件清单不符")
    official = {d["path"]: d for d in catalog["files"]}
    official.update({d["path"]: d for d in chinese(catalog)})
    allowed_extras = set(extras(catalog))
    resources = {d["path"]: d for d in manifest["files"]}
    if (len(resources) != len(manifest["files"])
            or set(resources) != {n[4:] for n in names if n.startswith("PDF/")}):
        raise ValueError("PDF 项目清单缺失或重复")
    for key, checksum in manifest["entries"].items():
        prefix, _, path = key.partition("/")
        if prefix == "Vault" and path.split("/")[0] in DIRS:
            target(vault, path)
            if any(s.startswith(".") for s in path.split("/")):
                raise ValueError("不允许导入隐藏文件")
        elif prefix == "PDF" and path in resources:
            target(root, path)
            item = resources[path]
            if path in official:
                expected = official[path]
                if any(item.get(k) != v for k, v in expected.items() if k != "url"):
                    raise ValueError(f"备份中的版本或哈希与清单不符 {path}")
            elif path not in allowed_extras or item.get("kind") != "archive":
                raise ValueError(f"未登记的文献路径 {path}")
        else:
            raise ValueError(f"未允许的迁移项目 {key}")
        raw = z.read(key)
        if sha(raw) != checksum:
            raise ValueError(f"备份内容校验失败 {key}")
        if prefix == "PDF":
            checked(raw, resources[path])
    return manifest


def restore(z, manifest, vault, root, report):
    restored = set()
    stamp = timestamp()
    for key, checksum in manifest["entries"].items():
        prefix, _, name = key.partition("/")
        to_pdf = prefix == "PDF"
        dst = target(root if to_pdf else vault, name)
        if dst.exists():
            if dst.is_file() and digest(dst) == checksum:
                report["reused"].append(key)
                continue
            managed = (not to_pdf and name.startswith(("Papers/", "Notes/", "Routes/"))
                       and name.endswith(".md") and dst.is_file())
            if managed:
                left = dst.read_text(encoding="utf-8-sig")
                right = z.read(key).decode("utf-8-sig").replace("\r\n", "\n")
                if cards.same_document(left, right):
                    report["reused"].append(key)
                    continue
                if name.startswith("Papers/"):
                    try:
                        a, b = front(left), front(right)
                        managed = (cards.paper_id(field(a, "paper_id")) == cards.paper_id(field(b, "paper_id"))
                                   and field(a, "slug") == field(b, "slug"))
                    except ValueError:
                        managed = False
            pristine = managed and cards.is_unmodified(dst)
            if not pristine:
                report["conflicts"].append(key)
                continue
            backup(vault, dst, stamp)
        save(dst, z.read(key), replace=dst.exists())
        report["created"].append(key)
        if to_pdf:
            restored.add(name)
    return restored
