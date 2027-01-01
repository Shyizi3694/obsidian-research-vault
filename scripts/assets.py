"""Local paths, strict downloads, and integrity checks for the research library."""
from __future__ import annotations

import hashlib
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import tempfile
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
import zlib

ROOT = Path(__file__).resolve().parents[1]
LIMIT = 200 * 1024 * 1024
PLUGIN_LIST = ".obsidian/community-plugins.json"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def serialized(data):
    return (json.dumps(data, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def _reserved(component):
    # PurePath.is_reserved was deprecated in Python 3.13.
    if hasattr(os.path, "isreserved"):
        return os.path.isreserved(component)
    return bool(re.fullmatch(r"(?i)(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?", component))


def target(root, name):
    """Accept portable relative names only. Refuse junctions out of the tree."""
    parts = name.split("/")
    if ("\\" in name or any(not p or p in (".", "..") or p.endswith((" ", "."))
            or _reserved(p) or re.search(r'[<>:"|?*\x00-\x1f]', p)
            for p in parts)):
        raise ValueError(f"文件名不安全 {name!r}")
    p = root.joinpath(*parts)
    if p.is_symlink() or p.resolve() != root.resolve().joinpath(*parts):
        raise ValueError(f"拒绝重定向路径 {name}")
    return p


def save(path, data, *, replace=False):
    """No overwrite by default. Intentional replacements use an atomic rename."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if not replace:
        with path.open("xb") as stream:
            try:
                stream.write(data)
                stream.flush()
            except OSError:
                stream.close()
                path.unlink(missing_ok=True)
                raise
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
        try:
            stream.write(data)
        except OSError:
            stream.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def page_count(raw):
    """Read page-tree counts from plain and Flate-compressed PDF objects.

    Restricted to this collection. The pinned SHA-256 is the identity check.
    This intentionally fails closed for unsupported page trees.
    """
    if not raw.startswith(b"%PDF-") or b"%%EOF" not in raw[-2048:]:
        raise ValueError("PDF 文件头或结尾不符")
    counts = []

    def inspect(buf):
        for m in re.finditer(rb"/Type\s*/Pages\b", buf):
            a = buf.rfind(b"<<", 0, m.start())
            b = buf.find(b">>", m.end())
            if 0 <= a < b:
                counts.extend(map(int, re.findall(rb"/Count\s*(\d+)", buf[a:b])))

    inspect(raw)
    for m in re.finditer(rb"/Type\s*/ObjStm\b.{0,500}?\bstream\s*\r?\n", raw, re.S):
        end = raw.find(b"endstream", m.end())
        if end < 0:
            continue
        try:
            inspect(zlib.decompressobj().decompress(raw[m.end():end], 16 << 20))
        except zlib.error:
            pass
    if not counts or max(counts) <= 0:
        raise ValueError("未读到 PDF 页树，需人工核验")
    return max(counts)


def checked(raw, item):
    actual = sha(raw)
    if actual != item["sha256"]:
        raise ValueError(f"SHA-256 不符，实际为 {actual}")
    if "pages" in item:
        count = page_count(raw)
        if count != item["pages"]:
            raise ValueError(f"实际 {count} 页，预期 {item['pages']} 页")
    return raw


class Fetcher:
    """Cache by checksum. At most one request at a time, with per-host spacing."""
    def __init__(self, cache=None, offline=False):
        self.cache = cache
        self.offline = offline
        self.last = {}

    def get(self, item):
        expected = item["sha256"]
        if not re.fullmatch("[0-9a-f]{64}", expected):
            raise ValueError("缺少有效的 SHA-256")
        cache = target(self.cache, expected) if self.cache else None
        if cache and cache.exists():
            return checked(cache.read_bytes(), item), "cache"
        if self.offline:
            raise FileNotFoundError("离线且未找到已校验的本地副本")
        url = item["url"]
        uri = urlsplit(url)
        if uri.scheme != "https" or not uri.hostname or uri.username:
            raise ValueError("仅支持 HTTPS 公开地址")
        for attempt in range(3):
            interval = 3.2 if uri.hostname.endswith("arxiv.org") else 0.8
            time.sleep(max(0, self.last.get(uri.hostname, 0) + interval - time.monotonic()))
            self.last[uri.hostname] = time.monotonic()
            req = Request(url, headers={"User-Agent": "ResearchVault/1.0"})
            try:
                with urlopen(req, timeout=55) as stream:
                    if urlsplit(stream.geturl()).scheme != "https":
                        raise ValueError("拒绝非 HTTPS 重定向")
                    raw = stream.read(LIMIT + 1)
                if len(raw) > LIMIT:
                    raise ValueError("远端文件超出大小限制")
                checked(raw, item)
                if cache:
                    save(cache, raw)
                return raw, "download"
            except HTTPError as exc:
                if exc.code not in (408, 429, 500, 502, 503, 504) or attempt == 2:
                    raise
                after = exc.headers.get("Retry-After", "")
                if after and (not after.isdigit() or int(after) > 120):
                    raise
                time.sleep(max(3 * 2 ** attempt, int(after or 0)))
            except (OSError, EOFError, HTTPException) as exc:
                if attempt == 2 or isinstance(exc, (PermissionError, FileExistsError)):
                    raise
                time.sleep(3 * 2 ** attempt)


def install_plugins(vault, fetcher, report):
    """Check a whole release in memory before installing and listing its ID."""
    lock = read_json(ROOT / "plugins.lock.json")["plugins"]
    enabled = read_json(ROOT / "template" / PLUGIN_LIST)
    available = set()
    for plugin in lock:
        pid = plugin["id"]
        row = {"id": pid, "version": plugin["version"], "assets": {}}
        report["plugins"].append(row)
        staged = {}
        try:
            for item in plugin["assets"]:
                name = item["name"]
                if name not in {"manifest.json", "styles.css", "main.js"}:
                    raise ValueError("插件文件名不允许")
                expected = f"https://github.com/{plugin['repo']}/releases/download/{plugin['version']}/{name}"
                if item["url"] != expected:
                    raise ValueError("发布地址与版本不符")
                dest = target(vault, f".obsidian/plugins/{pid}/{name}")
                if dest.exists():
                    raw, source = checked(dest.read_bytes(), item), "reused"
                else:
                    raw, source = fetcher.get(item)
                staged[name] = (dest, raw)
                row["assets"][name] = source
            if "main.js" not in staged or "manifest.json" not in staged:
                raise ValueError("缺少插件主程序或描述文件")
            manifest = json.loads(staged["manifest.json"][1])
            if any(manifest[k] != plugin[k] for k in ("id", "version", "minAppVersion")):
                raise ValueError("插件身份、版本或最低应用版本不符")
            for dest, raw in staged.values():
                if not dest.exists():
                    save(dest, raw)
            available.add(pid)
            row["verified"] = True
        except (OSError, ValueError, KeyError, EOFError, HTTPException) as exc:
            row.update(verified=False, error=str(exc))
            print(f"插件暂不可用 {pid} · {exc}")
    for pid in enabled:
        if pid not in {p["id"] for p in lock}:
            folder = target(vault, f".obsidian/plugins/{pid}")
            if (folder / "main.js").is_file() and (folder / "manifest.json").is_file():
                available.add(pid)
    desired = [pid for pid in enabled if pid in available]
    path = target(vault, PLUGIN_LIST)
    tracked = target(vault, ".research/enabled.json")
    # Only maintain an untouched selection previously written by this tool.
    if not path.exists() or (tracked.exists() and read_json(path) == read_json(tracked)):
        if not path.exists() or read_json(path) != desired:
            save(path, serialized(desired), replace=True)
            save(tracked, serialized(desired), replace=True)
    elif set(desired) != set(read_json(path)):
        report["preserved"].append(PLUGIN_LIST)
        print("保留现有插件选择，请在 Obsidian 中检查启用状态。")


def get_pdfs(root, items, fetcher, report, restored=()):
    """Reuse original files even when users have renamed them."""
    wanted = {item["sha256"] for item in items if not target(root, item["path"]).exists()}
    matches = {}
    if wanted:
        for p in root.rglob("*.pdf"):
            if p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root):
                checksum = digest(p)
                if checksum in wanted:
                    matches[checksum] = p
    for item in items:
        name = item["path"]
        p = target(root, name)
        row = dict(path=name, pages=item["pages"], sha256=item["sha256"])
        report["pdf"].append(row)
        try:
            if p.exists():
                checked(p.read_bytes(), item)
                status = "restore" if name in restored else "reused"
            elif item["sha256"] in matches:
                raw = checked(matches[item["sha256"]].read_bytes(), item)
                save(p, raw)
                status = "matched"
            elif "url" in item:
                print(f"获取 {name}", flush=True)
                raw, status = fetcher.get(item)
                save(p, raw)
            else:
                raise FileNotFoundError("待从私人包恢复")
            row.update(status=status, verified=True)
        except (OSError, ValueError, EOFError, HTTPException) as exc:
            row.update(verified=False, status="conflict" if p.exists() else "missing", error=str(exc))
            print(f"待处理 {name} · {exc}")
