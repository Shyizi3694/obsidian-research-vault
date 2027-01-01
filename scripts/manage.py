"""Setup, migrate, repair and exchange reading progress. Python 3.10+."""
from __future__ import annotations

import argparse
from collections import Counter
from contextlib import nullcontext
from pathlib import Path
import os
import sys
from zipfile import ZipFile, BadZipFile

from assets import (ROOT, PLUGIN_LIST, Fetcher, digest, get_pdfs, install_plugins,
                    read_json, save, serialized, target)
import cards
import portable


def local(p):
    return Path(p).expanduser().resolve()


def disjoint(a, b):
    if a.is_relative_to(b) or b.is_relative_to(a):
        raise ValueError(f"目录必须互相独立 · {a} 与 {b}")


def check_folders(args):
    vault = args.vault
    folders = [ROOT, vault]
    if getattr(args, "pdf_root", None):
        folders.append(args.pdf_root)
    if getattr(args, "cache", None):
        folders.append(args.cache)
    for i, p in enumerate(folders):
        if not p.name or (p.exists() and not p.is_dir()):
            raise ValueError(f"请指定独立文件夹 {p}")
        for other in folders[:i]:
            disjoint(p, other)
    if any((p / ".obsidian").is_dir() for p in vault.parents):
        raise ValueError("目标在其他 Vault 内，请改选空目录")
    if args.action == "setup":
        if vault.exists() and any(vault.iterdir()) and not (
                (vault / ".research" / "library.json").exists()
                or ((vault / ".obsidian").is_dir() and (vault / "Papers").is_dir()
                    and (vault / "References").is_dir() and (vault / "Home" / "Index.md").exists())):
            raise ValueError("目标非空且未识别为此科研库，请选新的空目录。")
    elif not vault.is_dir():
        raise FileNotFoundError(f"未找到 Vault {vault}")
    for key in ("out", "private", "report"):
        file = getattr(args, key, None)
        if file:
            for folder in folders:
                disjoint(file, folder)
    if args.action == "export" and not args.pdf_root.is_dir():
        raise FileNotFoundError(f"未找到 PDF 根目录 {args.pdf_root}")


def copy_templates(vault, report):
    template = ROOT / "template"
    for path in sorted(template.rglob("*")):
        name = path.relative_to(template).as_posix()
        if not path.is_file() or name == PLUGIN_LIST:
            continue
        src = target(template, name)
        dest = target(vault, name)
        if dest.exists():
            if not dest.is_file() or digest(dest) != digest(src):
                report["preserved"].append(name)
            continue
        save(dest, src.read_bytes())
        report["created"].append(name)


def run_setup(args, catalog):
    vault, root = args.vault, args.pdf_root
    source = args.private
    report = dict(created=[], reused=[], preserved=[], conflicts=[], plugins=[], pdf=[])
    with (ZipFile(source) if source else nullcontext()) as z:
        manifest = portable.validate(z, vault, root, catalog) if source else {}
        known = portable.known_translations(vault, catalog)
        by_path = {f["path"]: f for f in known}
        for item in manifest.get("files", []):
            if item["kind"] != "zh":
                continue
            name = item["path"]
            if name in by_path and by_path[name]["sha256"] != item["sha256"]:
                raise ValueError(f"译文登记哈希与私人包不符，未改动 {name}")
            by_path[name] = {k: item[k] for k in ("number", "kind", "path", "pages", "sha256")}
        files = catalog["files"] + list(by_path.values())
        restored = portable.restore(z, manifest, vault, root, report) if source else set()
    root.mkdir(parents=True, exist_ok=True)
    vault.mkdir(parents=True, exist_ok=True)
    copy_templates(vault, report)
    # Only store the local root and checksums. Never store read status here.
    path = target(vault, portable.INDEX)
    state = serialized(dict(version=1, root=str(root), files=list(by_path.values())))
    if not path.exists() or path.read_bytes() != state:
        if path.exists():
            portable.backup(vault, path, portable.timestamp())
        save(path, state, replace=True)
    fetcher = Fetcher(args.cache, args.offline)
    install_plugins(vault, fetcher, report)
    get_pdfs(root, files, fetcher, report, restored)
    combined = dict(catalog, files=files)
    result = cards.generate(combined, vault, root, skip_existing=bool(source))
    report["cards"] = result
    report["conflicts"] += result["conflicts"]
    verified = {row["path"] for row in report["pdf"] if row["verified"]}
    plugins = sum(p["verified"] for p in report["plugins"])
    translations = sum(s in verified for s in by_path)
    refs = sum(key.startswith("References/") for key in result["created"] + result["reused"])
    report["summary"] = dict(papers=len(list((vault / "Papers").glob("*.md"))),
                             routes=len(list((vault / "Routes").glob("*.md"))),
                             plugins_verified=plugins, pdf_verified=len(verified), proxies=refs,
                             translations_verified=translations,
                             conflicts=len(report["conflicts"]),
                             statuses=dict(Counter(r["status"] for r in report["pdf"])))
    dest = target(vault, ".research/last-report.json")
    save(dest, serialized(report), replace=True)
    if args.report:
        save(args.report, serialized(report))
        dest = args.report
    print(f"\n打开仓库目录 {vault}")
    print(f"插件校验 {plugins}/{len(report['plugins'])} · PDF 校验 {len(verified)}/{len(files)} · 代理 {refs}")
    print(f"中文已恢复 {translations}/{len(catalog['papers'])} · 本次新建或修复 {len(result['created'])} 项卡片、笔记、路线与代理")
    print(f"冲突 {len(report['conflicts'])} · 保留不同设置或模板 {len(report['preserved'])} · 详见 {dest}")
    if translations < len(catalog["papers"]):
        print("公开版本不含翻译和个人进度。缺少的中文可从自己的私人包恢复。")
    if report["conflicts"] or result["missing"] or len(verified) < len(files) or plugins < len(report["plugins"]):
        return 2
    return 0


def maintain(args, catalog):
    vault, root = args.vault, args.pdf_root
    translations = portable.known_translations(vault, catalog, args.overlay)
    files = catalog["files"] + translations
    private_refs = list(target(vault, "References").glob("*-zh-layout.pdf"))
    if private_refs and len(translations) < len(private_refs):
        raise ValueError("缺少译文清单，需指定原始 --overlay 或先用私人包重建到空库")
    if not root.is_dir():
        raise FileNotFoundError(f"找不到 PDF 目录 {root}")
    if args.action == "repair":
        preview = cards.generate_proxies(vault, root, files, dry_run=True)
    else:
        preview = cards.generate(dict(catalog, files=files), vault, root, dry_run=True)
    for key, names in preview.items():
        print(f"{key} · {len(names)}", "" if key == "reused" else " ".join(names))
    if preview["conflicts"] or preview["missing"]:
        print("有冲突或缺失，未写入。")
        return 2
    if not args.apply:
        print("预览完成，添加 --apply 才会写入。")
        return 0
    stamp = portable.timestamp()
    for rel in preview["created"]:
        path = target(vault, rel)
        if path.is_file():
            portable.backup(vault, path, stamp)
    if args.action == "repair":
        result = cards.generate_proxies(vault, root, files)
    else:
        result = cards.generate(dict(catalog, files=files), vault, root)
    if result["conflicts"] or result["missing"]:
        return 2
    index = target(vault, portable.INDEX)
    data = serialized(dict(version=1, root=str(root), files=translations))
    if not index.exists() or index.read_bytes() != data:
        if index.is_file():
            portable.backup(vault, index, stamp)
        save(index, data, replace=True)
    print(f"已写入 {len(result['created'])} 项 · 如有旧文件已备份到 .research/backups/{stamp}")
    return 0


def interactive():
    drive = Path("D:" + os.sep)
    home = drive if os.name == "nt" and drive.exists() else Path.home()

    def ask(label, default):
        value = input(f"{label} [{default}] > ").strip().strip('"')
        return local(value or default)

    print("Obsidian 论文库 · 请关闭目标 Vault，直接按回车可使用默认值。")
    v = ask("Vault 目录", home / "AI-Research-Vault")
    state = target(v, portable.INDEX)
    default = read_json(state)["root"] if state.exists() else home / "AI-Research-Documents"
    p = ask("真实 PDF 根目录", default)
    private = input("私人包 ZIP 路径，没有则回车 > ").strip().strip('"')
    return ["setup", "--vault", str(v), "--pdf-root", str(p)] + (["--private", private] if private else [])


def main(argv):
    if not argv:
        argv = interactive()
    parser = argparse.ArgumentParser(description="Obsidian 科研库 · Windows 便携重建与本地迁移")
    sub = parser.add_subparsers(required=True, dest="action")
    for name, desc in (
            ("setup", "安装或补齐缺项，支持私人包恢复"),
            ("export", "导出私人 ZIP"),
            ("repair", "预览或修复 PDF++ 本机链接"),
            ("refresh", "预览或更新公开书目"),
            ("progress-export", "导出旧网页兼容的阅读进度"),
            ("progress-import", "预览或导入旧网页备份")):
        cmd = sub.add_parser(name, help=desc)
        cmd.add_argument("--vault", required=True, type=local)
        if not name.startswith("progress-"):
            cmd.add_argument("--pdf-root", required=True, type=local)
        if name == "setup":
            cmd.add_argument("--private", type=local, help="仅导入自己导出的可信 ZIP")
            cmd.add_argument("--cache", type=local, help="按 SHA-256 存储下载文件的独立目录")
            cmd.add_argument("--offline", action="store_true", help="禁止联网，允许目录复用和缓存")
            cmd.add_argument("--report", type=local, help="在 Vault 外另存报告，目标需不存在")
        if name in ("repair", "refresh", "export"):
            cmd.add_argument("--overlay", type=local, help="初始迁移可指定原始译文清单")
        if name in ("export", "progress-export"):
            cmd.add_argument("--out", required=True, type=local)
        if name == "export":
            cmd.add_argument("--include-english", action="store_true", help="归档原文与英文补充")
            cmd.add_argument("--extras", action="store_true", help="归档已有的旧版双语正文和中文补充")
            cmd.add_argument("--allow-partial", action="store_true", help="允许缺失 PDF，仅归档已有项目")
        if name in ("repair", "refresh", "progress-import"):
            cmd.add_argument("--apply", action="store_true", help="确认写入，默认仅预览")
        if name == "progress-import":
            cmd.add_argument("--from", dest="inputs", type=local, nargs="+", required=True)
    args = parser.parse_args(argv)
    check_folders(args)
    catalog = read_json(ROOT / "catalog.json")
    if args.action == "setup":
        if args.report and args.report.exists():
            raise FileExistsError(f"报告已存在 {args.report}")
        return run_setup(args, catalog)
    if args.action in ("repair", "refresh"):
        return maintain(args, catalog)
    if args.action == "export":
        portable.export(args.vault, args.pdf_root, catalog, args.out, args.overlay,
                        args.include_english, args.extras, args.allow_partial)
        return 0
    if args.action == "progress-export":
        return portable.progress(args.vault, catalog, out=args.out)
    return portable.progress(args.vault, catalog, inputs=args.inputs, apply=args.apply)


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except (OSError, ValueError, KeyError, TypeError, BadZipFile, EOFError) as exc:
        print(f"操作中止 · {exc}", file=sys.stderr)
        sys.exit(1)
