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
                    read_json, save, serialized, sha, target)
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


def check_templates():
    """Check distribution files only. A user's customized Index is never validated here."""
    root = ROOT / "template"
    fence = chr(96) * 3
    block = f"{fence}research-atlas\ndashboard\n{fence}"
    for name in ("Home/Index.md", "Projects/Visual-Agent/Index.md", "Templates/Project.md"):
        text = target(root, name).read_text(encoding="utf-8-sig")
        if not text.startswith("---\n") or text.partition("\n---\n")[2].strip() != block:
            raise ValueError(f"清单模板损坏 · {name}")
    if not read_json(target(root, ".obsidian/core-plugins.json")).get("graph"):
        raise ValueError("缺少内置关系图谱设置")
    manifest = read_json(target(root, ".obsidian/plugins/research-atlas/manifest.json"))
    if manifest.get("id") != "research-atlas":
        raise ValueError("未找到匹配的 Research Atlas 扩展")
    for file in ("main.js", "styles.css"):
        if not target(root, ".obsidian/plugins/research-atlas/" + file).is_file():
            raise ValueError(f"扩展文件缺失 · {file}")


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
    if any(name in PREVIOUS for name in report["preserved"]):
        print("保留了已存在的模板或扩展。若旧库来自 1.0.0、2.0.0、2.1.0 或 2.2.0，请用 upgrade --vault 预览升级。")
    print(f"插件校验 {plugins}/{len(report['plugins'])} · PDF 校验 {len(verified)}/{len(files)} · 代理 {refs}")
    print(f"中文已恢复 {translations}/{len(catalog['papers'])} · 本次新建或修复 {len(result['created'])} 项卡片、笔记、路线与代理")
    print(f"冲突 {len(report['conflicts'])} · 保留不同设置或模板 {len(report['preserved'])} · 详见 {dest}")
    if translations < len(catalog["papers"]):
        print("公开版本不含翻译和个人进度。缺少的中文可从自己的私人包恢复。")
    if report["conflicts"] or result["missing"] or len(verified) < len(files) or plugins < len(report["plugins"]):
        return 2
    return 0


# SHA-256 of unmodified releases, after normalizing UTF-8 BOM and CRLF.
# Each file can come from a different supported upgrade step.
PREVIOUS = {
    "Home/Index.md": {
        "dbf962c5b10b596ca354723237c1b08f1ba2f7738dab635782cd6e5e5102ca80",
        "2bb8516b81646525a2e570a51a5896858a79a962994647dcc91adfd883ecfd13",
    },
    "Home/Guide.md": {
        "0a7695c17632c8b67e212d6074551ac3a2d58960b1283fd4036b03f0c0db8da2",
        "9540ceb879a22cfa4e185953c15324a3b976f1f3e6e3db2ec2ef2dad97747e86",
        "4ff6e98271b47c0db602f51d66659c7281e6ae40210ff6cebf389344e6c56ab4",
        "9adee1edda9900146a800f043cf6b362c68e83253da5a379296efe244b4173b1",
    },
    "Home/Restore.md": {
        "fd814d58b728e7c1db764271b592c82a8af44ec62f5b18fb17e218342e238616",
        "b2029b2cf57da22c37c9421f87ecd482a1343d027ec17d5a60d471d7eba36caa",
        "095a15ec041c9235589bf90cb15e2fa4ac07c8dec3ec7ec5bae621cae876cd30",
        "ad173f00a4df4bef68a5dad2db7a6ba1acca3622aa8e4f6863ac05c8f9820c60",
    },
    "Projects/Visual-Agent/Index.md": {
        "0a23b338080104b3a22c74b5739b0492885bf55ca5b3ce8413446140180028ce",
        "0cd2dc7e151ebd56b9bb298d4efbad11263db531182945bebf6e83685a848361",
    },
    "Templates/Paper.md": {
        "b1fe31001b50c366c0da78680570ef4a8168201e19e492d8d7f1d13ca23db5d9",
        "e518058e9e0d55d80a0d639e90137c86dc259b5c921ae74ca3c1e484423a9e9e",
    },
    "Templates/Guide.md": {
        "f1ac462bbf208035536319dcc971b9fd74974e67c8ab5681decfeb8fd43417ac",
        "81e89e2bf460205bc2dd155f9c27a2001648a82f4b8970f0fecd172d64eb5499",
        "b0093b9b25ba32a8de7086efd89cbd124b343ad53ea47530d47be1b75de5ee9a",
        "bc1981fac764712ae157d1bc9a1b8b314eadad23b95c3b41249c8da2dfca7f05",
    },
    "Templates/Project.md": {
        "b7fd55f6ff9d244f48176fcc59912f9cba8c2a52e6b699e53c7e17c1c7125bf2",
        "ac70f80afd03615abcfd58ac038bf035e7505e9964f6c94aabfeec519379a43d",
    },
    "Templates/Route.md": {
        "4d19be3abe51cc917a5a3907d4c356bb0f429e803b7e1faffa22fa0c121848b1",
        "c4ce7902596b43ddbccf9cc658560a089c5f43c93ba086fd9766885441f42ab2",
    },
    ".obsidian/plugins/research-atlas/main.js": {
        "262c6b26d47511f25a7236164e80e66bf4a3a82c718596c4d7b9c067c4789fd7",
        "3d7592caa7ad6bfc5fc5ade8da41896109ecbe0297e2b61c5a32527b94728950",
        "f9d26b6aaa6865bc3e74115677add293603b535a93c826683f7d3e16f0449069",
        "f126c7ac03776c22cddcb7752daaed8d2efd0be4fd48fe15d055fc1d774bc2e2",
    },
    ".obsidian/plugins/research-atlas/styles.css": {
        "062b7ab1ab09da05a8855ad6cb5b51f5bea88c314edd59150d56ff381df10af8",
        "7942729ede92d7b41f7afc6ddc612a06b2d5ce6e0c04da02e6f835628598c88e",
        "9bd7fbd6dff25522f515d40f93091401bab9ed5583f4549896181b69fce98f94",
        "3a12aa23f8ad8e8e99f568f3d662d8c6297eef296e5a60711c7916e8d46383cb",
    },
    ".obsidian/plugins/research-atlas/manifest.json": {
        "3373d26d5a34fdc82eb534208e5cdf56f5390276af5da6c9bcbf06911368b4f8",
        "0f5895d39f33288bf8ab8497b4a416d5470e04571b979ea1346223265bbd9133",
        "f000d4031df08647f09f94eb8d0f4c246e568d95fabe3cb42639ae72b4fb304d",
        "f3c99cb1553af4e7b13a560e9598b86eb22dc24aac5d9cb11029ce3909b6174c",
    },
}


def upgrade(vault, apply=False):
    """Update recognized 1.0–2.2 templates. Keep the plugin as one unit."""
    if not (target(vault, "Papers").is_dir() and target(vault, "Home/Index.md").is_file()
            and target(vault, ".obsidian").is_dir()):
        raise ValueError("目标未识别为科研库，请检查目录")
    plugin = ".obsidian/plugins/research-atlas/"
    changes, skipped = {}, []
    for name, expected in PREVIOUS.items():
        src, dst = target(ROOT / "template", name), target(vault, name)
        if not dst.is_file():
            skipped.append(name)
            continue
        original = dst.read_bytes()
        present = sha(original.replace(b"\r\n", b"\n").removeprefix(b"\xef\xbb\xbf"))
        new = src.read_bytes()
        if present == sha(new.replace(b"\r\n", b"\n").removeprefix(b"\xef\xbb\xbf")):
            continue
        if present not in expected:
            skipped.append(name)
            continue
        changes[name] = (original, new)
    if any(name.startswith(plugin) for name in skipped):
        for name in list(changes):
            if name.startswith(plugin):
                skipped.append(name)
                del changes[name]
        print("扩展有缺失或本地改动，整组保留，请核对版本。")
    for name in skipped:
        print("保留本地差异或缺项 ·", name)
    for name in changes:
        print("待升级 ·", name)
    if apply and changes:
        stamp = portable.timestamp()
        for name, (original, _) in changes.items():
            save(target(vault, f".research/backups/{stamp}/{name}"), original)
        for name, (original, newer) in changes.items():
            dest = target(vault, name)
            if dest.read_bytes() != original:
                raise ValueError(f"文件在升级期间发生变化，已停止。请从 .research/backups/{stamp} 核对恢复")
            save(dest, newer, replace=True)
        print(f"已升级 {len(changes)} 项 · 旧文件位于 .research/backups/{stamp}")
    elif not apply:
        print(f"仅预览 {len(changes)} 项，添加 --apply 才会写入。")
    else:
        print("没有需要升级的文件。")
    return 2 if skipped else 0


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
            ("upgrade", "安全升级 1.0.0、2.0.0、2.1.0 或 2.2.0 首页、模板和 Research Atlas"),
            ("export", "导出私人 ZIP"),
            ("repair", "预览或修复 PDF++ 本机链接"),
            ("refresh", "预览或更新公开书目"),
            ("progress-export", "导出旧网页兼容的阅读进度"),
            ("progress-import", "预览或导入旧网页备份")):
        cmd = sub.add_parser(name, help=desc)
        cmd.add_argument("--vault", required=True, type=local)
        if name != "upgrade" and not name.startswith("progress-"):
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
        if name in ("repair", "refresh", "progress-import", "upgrade"):
            cmd.add_argument("--apply", action="store_true", help="确认写入，默认仅预览")
        if name == "progress-import":
            cmd.add_argument("--from", dest="inputs", type=local, nargs="+", required=True)
    args = parser.parse_args(argv)
    check_folders(args)
    if args.action in ("upgrade", "setup"):
        check_templates()
    if args.action == "upgrade":
        return upgrade(args.vault, args.apply)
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
