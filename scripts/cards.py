"""Import the reading catalog and create local PDF++ links. Standard library only.

Each paper has a stable ID. Existing user-edited cards, notes and unrelated files
are left in place. The returned report is also available without writing files.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
from tempfile import NamedTemporaryFile

ROUTES = {
    "agent": ("通用智能体", "Agent", "面对一个需要多步解决的问题，如何选择行动、使用反馈、保存经验？"),
    "visual": ("视觉智能体", "Visual Agent", "如何选择值得观察的片段，记住物体和事件，在证据充分时作出响应？"),
    "vlm": ("视觉语言模型", "Visual LLM", "如何把图像和视频表示成能与自然语言对齐、便于检索和推理的信息？"),
}
DESCRIPTIONS = {
    "visual": "从小目标搜索出发，比较视频记忆、异常解释和持续响应。重点核对做决定时模型已经看见哪些画面。",
    "agent": "从观测与行动的交替过程出发，比较反思、规划、工具学习与长期记忆的使用方式。",
    "vlm": "从图文检索到查询词元，再看视频表征与压缩。重点比较细节保留、时序信息和计算开销。",
}
RELATIONS = {
    "agent": ("visual", "行动计划决定何时观察，视觉证据又能改变下一次行动。"),
    "visual": ("vlm", "主动搜索与视频记忆都依赖视觉编码，特征压缩会影响小目标的可见性。"),
    "vlm": ("agent", "图文相似度可供检索工具使用，智能体决定何时检索和怎样构造查询。"),
}
BASE_GRAPH = "> [!example]- 备用资料视图（Base Graph）\n> ![[Views/Materials.base#资料图]]"
FENCE = chr(96) * 3
MARK = re.compile(r"\n<!-- catalog:v1 ([0-9a-f]{64}) -->\n?\Z")
READ = re.compile(r"(?m)^read:[ \t]*(true|false)[ \t]*$")


def _report():
    return {k: [] for k in ("created", "reused", "conflicts", "missing")}


def _hash(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def _safe(root, name):
    root = Path(root).resolve()
    path = root / name
    if (not path.resolve().is_relative_to(root) or Path(name).is_absolute()
            or ".." in Path(name).parts or ":" in str(name) or path.is_symlink()):
        raise ValueError(f"Unsafe relative path: {name}")
    return path


def _save(path, data, dry_run):
    if dry_run:
        return
    path.parent.mkdir(exist_ok=True, parents=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    Path(tmp.name).replace(path)


def _proxies(vault, pdf_root, files, report, dry_run):
    refs = {}
    names = set()
    for f in files:
        src = _safe(pdf_root, f["path"])
        key = "References/" + src.name
        if key.casefold() in names:
            raise ValueError(f"Duplicate reference name: {key}")
        names.add(key.casefold())
        dst = _safe(vault, key)
        if not src.is_file():
            report["missing"].append(f["path"])
            continue
        if _hash(src) != f["sha256"].lower():
            report["conflicts"].append(f["path"])
            continue
        payload = src.resolve().as_uri().encode("utf-8")
        if src.suffix.lower() != ".pdf" or len(payload) >= 300:
            report["conflicts"].append(key)
            continue
        if dst.exists():
            if not dst.is_file() or dst.stat().st_size >= 300:
                report["conflicts"].append(key)
                continue
            old = dst.read_bytes().strip()
            # Never replace a real PDF or redirect to an unverified target.
            if not old.startswith(b"file:///") or b"\n" in old or b"\r" in old:
                report["conflicts"].append(key)
                continue
            if old == payload:
                report["reused"].append(key)
            else:
                _save(dst, payload, dry_run)
                report["created"].append(key)
        else:
            _save(dst, payload, dry_run)
            report["created"].append(key)
        refs[(f.get("number"), f.get("kind"))] = "[[" + key + "]]"
    return refs


def generate_proxies(vault, pdf_root, files, *, dry_run=False):
    """Restore or rebase verified local PDF++ pointers without changing any PDF."""
    report = _report()
    _proxies(vault, pdf_root, files, report, dry_run)
    return report


def paper_id(value):
    """Keep ID strings intact except arXiv versions and elided fractional zeros.

    Modern arXiv numbers have a five-digit sequence. Do not round, use a
    floating-point comparison, or remove leading zeros from that sequence.
    """
    m = re.fullmatch(r"(\d{4})\.(\d{1,5})(?:v\d+)?", value.strip())
    if not m:
        return value
    month, sequence = m.groups()
    if int(month) >= 1501 and 1 <= int(month[2:]) <= 12:
        sequence = sequence.ljust(5, "0")
    return month + "." + sequence


def _plain(value):
    if value.startswith('"'):
        parsed = json.loads(value)
        if not isinstance(parsed, str):
            raise ValueError("Not a string")
        return parsed
    if value.startswith("'"):
        if not re.fullmatch(r"'(?:[^']|'')*'", value):
            raise ValueError("Unknown quoted value")
        return value[1:-1].replace("''", "'")
    if not value or value[0] in "!&*|>{[#%@~" or " #" in value:
        raise ValueError("Unsupported YAML syntax")
    return value


def _generated_form(text):
    """Recognize formatting-only YAML changes made by processFrontMatter.

    This is intentionally limited to the generator's own scalar and string-list
    fields. Unknown layouts never grant permission to replace a modified note.
    """
    if not text.startswith("---\n"):
        return None
    props, sep, body = text[4:].partition("\n---\n")
    if not sep:
        return None
    lines = props.split("\n")
    fields = {}
    i = 0
    try:
        while i < len(lines):
            m = re.fullmatch(r"([A-Za-z_]\w*):[ \t]*(.*)", lines[i])
            if not m or m[1] in fields:
                return None
            key, raw = m.groups()
            i += 1
            if not raw:
                seq = []
                while i < len(lines):
                    entry = re.fullmatch(r" *- +(.+)", lines[i])
                    if not entry:
                        break
                    seq.append(_plain(entry[1]))
                    i += 1
                value = seq or None
            elif raw.startswith("["):
                value = json.loads(raw)
                if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
                    return None
            elif raw == "null":
                value = None
            elif key in ("read", "private_content"):
                if raw not in ("true", "false"):
                    return None
                value = raw == "true"
            elif key in ("number", "pages") and re.fullmatch(r"\d{1,8}(?:\.0+)?", raw):
                value = int(raw.split(".")[0])
            elif key == "paper_id" and re.fullmatch(r"\d{4}\.\d{1,5}", raw):
                value = paper_id(raw)
            else:
                value = _plain(raw)
            fields[key] = value
    except (ValueError, RecursionError):
        return None
    output = "".join(k + ": " + json.dumps(v, ensure_ascii=False) + "\n"
                     for k, v in fields.items())
    return "---\n" + output + "---\n" + body


def same_document(left, right):
    """Compare without changing either document. Keep read, links and prose."""
    if left == right:
        return True
    a = _generated_form(left)
    return a is not None and a == _generated_form(right)


def _pristine(text, mark):
    if not mark:
        return False
    body = text[:mark.start()]
    if _digest(body) == mark[1]:
        return True
    generated = _generated_form(body)
    return generated is not None and _digest(generated) == mark[1]



def _digest(body):
    # The reader owns the checkbox. It survives metadata updates.
    normalized = READ.sub("read: false", body, count=1)
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _document(meta, sections):
    props = "".join(key + ": " + json.dumps(value, ensure_ascii=False) + "\n"
                    for key, value in meta.items())
    body = "---\n" + props + "---\n\n" + "\n\n".join(s for s in sections if s) + "\n"
    return body + "\n<!-- catalog:v1 " + _digest(body) + " -->\n"


def _emit(vault, name, proposed, report, dry_run, *, keep=False, previous=None, private=False):
    dst = _safe(vault, name)
    if dst.exists():
        if not dst.is_file():
            report["conflicts"].append(name)
            return
        if keep:
            report["reused"].append(name)
            return
        old = dst.read_text(encoding="utf-8-sig")
        read = READ.search(old)
        if read:
            proposed = READ.sub(read.group(0), proposed, count=1)
        if same_document(old, proposed):
            report["reused"].append(name)
            return
        mark = MARK.search(old)
        known = _pristine(old, mark)
        if not private and re.search(r"(?m)^private_content: true$", old):
            report["reused"].append(name)
            return
        if not known and old != (previous or {}).get(name):
            report["conflicts"].append(name)
            return
    _save(dst, proposed.encode("utf-8"), dry_run)
    report["created"].append(name)


def _stem(paper):
    if not re.fullmatch(r"[A-Za-z0-9_-]+", paper["slug"]):
        raise ValueError("Invalid paper slug")
    return f'{paper["number"]:02d}-{paper["slug"]}'


def _links(numbers, selected, *, labels=False):
    return ["[[Papers/" + _stem(selected[i]) +
            ("|" + selected[i]["name"] if labels else "") + "]]"
            for i in sorted(set(numbers)) if i in selected]


def _alias(link, label):
    return link[:-2] + "|" + label + "]]"


def _atlas(view):
    return FENCE + "research-atlas\n" + view + "\n" + FENCE


def _route_link(key):
    return f"[[Routes/{key}|{ROUTES[key][0]}]]"


def _prior_paths(vault, report):
    paths = {}
    for md in sorted((Path(vault) / "Papers").rglob("*.md")):
        if not md.is_file():
            continue
        with md.open("r", encoding="utf-8-sig") as stream:
            if stream.readline().strip() != "---":
                continue
            for line in stream:
                if line.strip() == "---":
                    break
                m = re.fullmatch(r"paper_id:\s*(.+?)\s*", line)
                if not m:
                    continue
                uid = paper_id(m.group(1).strip("\"'"))
                name = md.relative_to(vault).as_posix()
                if uid in paths:
                    report["conflicts"].append(name)
                else:
                    paths[uid] = name
                break
    return paths

def is_unmodified(path):
    """Only pristine public cards/notes may be upgraded by private import."""
    path = Path(path)
    if not path.is_file() or path.is_symlink():
        return False
    body = path.read_text(encoding="utf-8-sig")
    if re.search(r"(?m)^(private_content|read):[ \t]*true[ \t]*$", body):
        return False
    marker = MARK.search(body)
    return _pristine(body, marker)


def _paper(p, selected, refs, details, progress, sources, local):
    i, key, stem = p["number"], p["route"], _stem(p)
    files = {k: refs.get((i, k)) for k in ("zh", "en", "supplement")}
    note = f"[[Notes/{stem}-Notes]]"
    links = [link for link in files.values() if link] + [note]
    en = sources[(i, "en")]
    info = dict(kind="paper", paper_id=p["paper_id"], number=i, slug=p["slug"],
                name=p["name"], title=p["title"], zh=details.get("zh", ""),
                authors=p["authors"], venue=p["venue"], topic=p["topic"],
                projects=["Visual-Agent"], routes=[key], read=p["slug"] in progress,
                method=details.get("method", ""), innovation=details.get("innovation", ""),
                next_va=_links(p["next_va"], selected), related=_links(p["related"], selected),
                pdf_zh=files["zh"], pdf_en=files["en"], supplement=files["supplement"],
                materials=links, source=en["url"], version=p["version"], pages=en["pages"],
                private_content=local, cssclasses=["research-paper"])
    # Nulls are represented as empty properties rather than phantom file links.
    actions = []
    for k, label in (("zh", "中文 PDF"), ("en", "英文 PDF"), ("supplement", "补充材料")):
        if files[k]:
            actions.append(_alias(files[k], label))
        elif k == "zh":
            actions.append("中文待恢复")
        elif k == "en":
            actions.append("原文待下载")
        elif (i, k) in sources:
            actions.append("补充待下载")
    actions.append(_alias(note, "阅读笔记"))
    cited = ""
    if info["method"]:
        cited = "> [!abstract] 方法与创新\n> " + info["method"]
        if info["innovation"]:
            cited += "\n>\n> " + info["innovation"]
    sections = [
        f'# {p["name"]}',
        info["zh"] or info["title"],
        f'**{info["authors"]}**　·　{info["venue"]}　·　{info["topic"]}',
        "　·　".join(actions),
        cited,
        _atlas("materials"),
        BASE_GRAPH,
    ]
    if details.get("transfer") or details.get("limit"):
        sections.extend(["## 迁移与边界", details.get("transfer"), details.get("limit")])
    prev = [j for j,v in selected.items() if i in v["next_va"]]
    related = p["related"] + [j for j,v in selected.items() if i in v["related"]]
    rows = []
    for title, items in [("先读", prev), ("后续", p["next_va"]), ("方法对照", related)]:
        linked = _links(items, selected, labels=True)
        if linked:
            rows.append("**" + title + "**　" + "　·　".join(linked))
    if rows:
        sections.extend(["## 阅读关系", *rows])
    if details.get("flag"):
        sections.append("> [!warning] 原文核对提示\n> " + details["flag"])
    sections.extend(["## 出处", info["title"] if info["zh"] else "",
                     f'[{p["version"]} · {en["pages"]} 页]({en["url"]})　·　'
                     f'[arXiv {p["paper_id"]}](https://arxiv.org/abs/{p["paper_id"]})'])
    notes = [str(details[k]).replace("\n", "\n> ") for k in ("scope","notes") if details.get(k)]
    if notes:
        sections.append("> [!info]- 翻译范围与核验说明\n> " + "\n>\n> ".join(notes))
    sections.append(_route_link(key) + "　/　[[Projects/Visual-Agent/Index|项目首页]]　/　[[Home/Index|全库首页]]")
    return _document(info, sections)


def _note(p, details, local):
    link = f'[[Papers/{_stem(p)}]]'
    fields = dict(kind="note", paper=link, private_content=local)
    return _document(fields, [f'# {p["name"]}', _alias(link, "返回论文卡"),
                              "## 阅读问题", details.get("question"),
                              "## 证据与页码", "## 想法与实验"])


def _route(key, selected):
    title, label, prompt = ROUTES[key]
    target, reason = RELATIONS[key]
    fields = dict(kind="route", route_id=key, name=title, projects=["Visual-Agent"],
                  question=prompt, description=DESCRIPTIONS[key],
                  links=[f"[[Routes/{target}]]"], cssclasses=["research-route"])
    chosen = [n for n, p in selected.items() if p["route"] == key]
    representatives = "　·　".join(_links(chosen[:4], selected, labels=True))
    cross = [f"**{_route_link(target)}**　{reason}"]
    cross += [f"**{_route_link(src)}**　{explanation}"
              for src, (other, explanation) in RELATIONS.items() if other == key]
    members = "![[Views/RoutePapers.base#路线论文]]"
    return _document(fields, [f"# {title}", label, DESCRIPTIONS[key], "> [!question] 研究问题\n> " + prompt,
                              _atlas("route"), "## 路线交叉", *cross,
                              "## 代表论文" if representatives else "", representatives,
                              "## 全部成员", members,
                              "[[Projects/Visual-Agent/Index|项目首页]]　/　[[Home/Index|全库首页]]"])


def generate(catalog, vault, pdf_root, private=None, only=None, *, dry_run=False,
             previous=None, skip_existing=False):
    """Render catalog to vault. only is an optional iterable of paper numbers.

    The local overlay may provide papers keyed by number, read slugs, and files.
    Never store this overlay in the public repository.
    """
    vault = Path(vault)
    report = _report()
    if not dry_run:
        for folder in ("Notes", "Attachments", "Papers", "Routes", "References"):
            _safe(vault, folder).mkdir(parents=True, exist_ok=True)
    prior = _prior_paths(vault, report)
    selected = {}
    ids = set()
    for p in catalog["papers"]:
        if only is not None and p["number"] not in only:
            continue
        if paper_id(p["paper_id"]) in ids or p["number"] in selected:
            raise ValueError("Duplicate paper ID or number")
        ids.add(paper_id(p["paper_id"]))
        selected[p["number"]] = p
    occupied = {name: uid for uid, name in prior.items()}
    for p in selected.values():
        expected = "Papers/" + _stem(p) + ".md"
        uid = paper_id(p["paper_id"])
        if uid in prior and prior[uid] != expected:
            report["conflicts"].append(prior[uid])
        if expected in occupied and occupied[expected] != uid:
            report["conflicts"].append(expected)
    # A different identity at an existing path would misdirect links from other cards.
    if report["conflicts"]:
        return report
    local = private is not None
    private = private or {}
    progress = set(private.get("read", []))
    resources = [f for f in catalog["files"] + private.get("files", [])
                 if f["number"] in selected]
    sources = {(f["number"], f["kind"]): f for f in resources}
    aliases = _proxies(vault, pdf_root, resources, report, dry_run)
    for i,p in selected.items():
        details = private.get("papers", {}).get(str(i), {})
        name = "Papers/" + _stem(p) + ".md"
        content = _paper(p, selected, aliases, details, progress, sources, local)
        _emit(vault, name, content, report, dry_run, keep=skip_existing,
              previous=previous, private=local)
        _emit(vault, "Notes/" + _stem(p) + "-Notes.md", _note(p, details, local),
              report, dry_run, keep=True, private=local)
    for key in ROUTES:
        _emit(vault, f"Routes/{key}.md", _route(key, selected), report, dry_run,
              keep=skip_existing, private=local)
    return report
