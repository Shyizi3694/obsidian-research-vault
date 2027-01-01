'use strict';
// Research Atlas — native graph edition. No network, copied PDFs or database.
const {Plugin, MarkdownRenderChild, Notice, setIcon} = require('obsidian');
// Data adapter for the native graph. No file writes or runtime dependencies.
// Use the exact vault-relative path (including its extension) for every node.
function researchModel(app) {
  const {vault, metadataCache: cache} = app;
  const many = value => Array.isArray(value) ? value : value == null || value === '' ? [] : [value];
  const byPath = new Map(), papers = [], routes = [], projects = [];
  const pathText = value => String(value?.path ?? value ?? '').trim()
    .replace(/^!?\[\[/, '').split(/[|#\]]/)[0].trim().replace(/^\.\//, '');
  function remember(file) {
    if (!file?.path || file.children || /^(?:Templates\/|\.)/.test(file.path)) return;
    if (byPath.has(file.path)) return byPath.get(file.path);
    const md = /\.md$/i.test(file.path);
    const front = md ? (cache.getFileCache(file)?.frontmatter || {}) : {};
    const record = {...front, name:front.name || file.basename || file.path.split('/').pop(), file, path:file.path};
    byPath.set(file.path,record);
    if (md) {
      if (record.kind === 'paper') papers.push(record);
      else if (record.kind === 'route' && record.route_id) routes.push(record);
      else if (record.kind === 'project' && record.project_id) projects.push(record);
    }
    return record;
  }
  for (const file of vault.getFiles?.() ?? vault.getMarkdownFiles()) remember(file);
  const number = o => +o.number > 0 ? +o.number : Infinity;
  papers.sort((a,b)=>number(a)-number(b) || a.path.localeCompare(b.path));
  projects.sort((a,b)=>a.path.localeCompare(b.path));
  routes.sort((a,b)=>Number(b.route_id==='visual')-Number(a.route_id==='visual') || a.path.localeCompare(b.path));
  function resolve(value, source = '') {
    const key = pathText(value);
    if (!key) return;
    const exact = byPath.get(key) || byPath.get(key+'.md');
    if (exact && (key.includes('/') || !source)) return exact;
    return remember(cache.getFirstLinkpathDest?.(key,source) || vault.getAbstractFileByPath?.(key)) || exact;
  }
  const ids = new Set(papers.map(p=>p.path));
  const relationFields = new Set(['next_va']);
  for (const p of projects) if (/^next_[A-Za-z0-9_]+$/.test(p.next_field)) relationFields.add(p.next_field);
  // A key is an unordered pair. Reading direction lives on the edge itself.
  const pair = (a,b)=>a < b ? a+'\0'+b : b+'\0'+a;
  function add(map, from, to, type) {
    if (!from || !to || from===to) return;
    const k=pair(from,to);
    if (!map.has(k))map.set(k,{from,to,type});
  }
  const reading=new Map(), method=new Map();
  for (const field of relationFields) reading.set(field,new Map());
  for (const p of papers) {
    for (const field of [...relationFields,'related']) {
      for (const raw of many(p[field])) {
        const other=resolve(raw,p.path);
        if (!ids.has(other?.path))continue;
        const compare=field==='related';
        add(compare?method:reading.get(field),p.path,other.path,compare?'method':'reading');
      }
    }
  }
  const stories=[[2,17,22,28,27,34],[5,7,11,15,19,26],[3,21,25,29,4,23,31,34],[16,14,20,22,18,30,33],[4,23,27,31,33,34]];
  const belongs=(o,id)=>!id || many(o.projects).includes(id);
  const matches=(o,r)=>!r || many(o.routes).includes(r);
  function restrict(members, links, steps, blocked=new Set()) {
    const paths=new Set(members), external=new Set();
    let frontier=new Set(paths);
    for(let i=0;i<steps && frontier.size;i++){
      const layer=new Set();
      for (const {from,to} of links) {
        if (frontier.has(from) && !paths.has(to) && !blocked.has(to)) layer.add(to);
        if (frontier.has(to) && !paths.has(from) && !blocked.has(from)) layer.add(from);
      }
      for (const p of layer) {paths.add(p);external.add(p)}
      frontier=layer;
    }
    const edges=links.filter(e=>paths.has(e.from)&&paths.has(e.to));
    return {paths,external,edges,members};
  }
  function paperGraph(project,route,edge,story,depth) {
    const list=papers.filter(p=>belongs(p,project));
    const steps=/^[0-4]$/.test(String(story)) ? stories[Number(story)] : null;
    let chosen=list.filter(p=>matches(p,route));
    if (steps) chosen=steps.map(n=>chosen.find(p=>belongs(p,'Visual-Agent') && +p.number===n)).filter(Boolean);
    const members=new Set(chosen.map(p=>p.path)), map=new Map();
    const field=projects.find(p=>p.project_id===project)?.next_field;
    const readMaps=field && reading.has(field) ? [reading.get(field)] : reading.values();
    if (edge!=='method') for(const group of readMaps)for(const [k,v] of group)if(!map.has(k))map.set(k,v);
    if (edge!=='reading')for(const [k,v] of method)if(!map.has(k))map.set(k,v);
    // Do not pull filtered-out members back into a project via a cross-project edge.
    const out=restrict(members,[...map.values()],project?depth:0,new Set(list.map(p=>p.path)));
    if (steps)for (let i=1;i<chosen.length;i++) {
      out.edges.push({from:chosen[i-1].path,to:chosen[i].path,type:'story'});
    }
    return out;
  }
  function routeGraph(project,depth) {
    const nodes=new Set(), all=new Set(routes.map(r=>r.path)), links=new Map();
    const multi=projects.length>1;
    for(const r of routes){
      if(!project || belongs(r,project) || papers.some(p=>belongs(p,project)&&matches(p,r.route_id)))nodes.add(r.path);
      for (const raw of many(r.links)) {
        const other=resolve(raw,r.path);
        if (all.has(other?.path))add(links,r.path,other.path,'route');
      }
    }
    if(multi)for(const p of projects){
      if(!project || p.project_id===project)nodes.add(p.path);
      for (const r of routes) {
        if (belongs(r,p.project_id) || many(p.routes).includes(r.route_id) || papers.some(o=>belongs(o,p.project_id)&&matches(o,r.route_id)))
          add(links,p.path,r.path,'project');
      }
    }
    return restrict(nodes,[...links.values()],project?depth:0);
  }
  function materialGraph(target) {
    const p=resolve(target), paths=new Set(), links=new Map();
    const result=()=>({paths,external:new Set(),members:new Set(paths),edges:[...links.values()]});
    if (!ids.has(p?.path))return result();
    const refs=cache.resolvedLinks || {};
    paths.add(p.path);
    const isNote=o=>o?.kind==='note'||o?.path.startsWith('Notes/');
    const attach=(source,value,explicit=false)=>{
      const o=resolve(value,source.path);
      if (!o || o.path===p.path || ['paper','route','project','home'].includes(o.kind))return;
      if (!explicit && !isNote(o) && !/^(Attachments|References)\//.test(o.path))return;
      paths.add(o.path);add(links,source.path,o.path,'material');
    };
    for(const k of ['pdf_zh','pdf_en','supplement','materials'])for(const v of many(p[k]))attach(p,v,true);
    for(const raw of Object.keys(refs[p.path]||{}))attach(p,raw);
    for(const o of byPath.values()){
      if(!isNote(o) && !o.path.startsWith('Attachments/'))continue;
      if(refs[o.path]?.[p.path] || many(o.paper).some(v=>resolve(v,o.path)?.path===p.path))attach(p,o.path,true);
    }
    for(const path of [...paths]){
      const note=byPath.get(path);
      if (!isNote(note))continue;
      for(const raw of Object.keys(refs[note.path]||{}))if(raw.startsWith('Attachments/'))attach(note,raw,true);
      for(const v of many(note.materials))attach(note,v,true);
    }
    return result();
  }
  function select({mode='papers',project='',depth=1,paper='',edge='both',route='',story=''}={}) {
    const steps=Math.max(0,Math.min(2,Math.floor(Number(depth)||0)));
    if (mode==='materials')return materialGraph(paper);
    if (mode==='routes')return routeGraph(project,steps);
    return paperGraph(project,route,edge,story,steps);
  }
  return {papers,routes,projects,byPath,select};
}

// Native graph is the only graph surface. These Markdown blocks are reading lists.
function installResearchList(plugin) {
  const app = plugin.app;
  const paths = [
    ['行李遗留', [2, 17, 22, 28, 27, 34]],
    ['移动回溯', [5, 7, 11, 15, 19, 26]],
    ['异常提醒', [3, 21, 25, 29, 4, 23, 31, 34]],
    ['记忆预算', [16, 14, 20, 22, 18, 30, 33]],
    ['在线评测', [4, 23, 27, 31, 33, 34]]
  ];
  const many = x => Array.isArray(x) ? x : x == null || x === '' ? [] : [x];
  const pathOf = x => String(x?.path || x || '').replace(/^\[\[/,'').split(/[|#\]]/)[0];
  const md = x => pathOf(x).replace(/\.md$/, '');
  const text = p => p.name || p.file?.basename || p.title || p.path;
  const number = p => p.number == null ? '·' : String(p.number).padStart(2, '0');
  const has = (p, key, val) => !val || many(p[key]).includes(val);
  const year = p => Number(String(p.year || p.venue || '').match(/\b(?:19|20)\d{2}\b/)?.[0]);
  const orderNo = p => Number.isFinite(Number(p.number)) ? Number(p.number) : Number.MAX_SAFE_INTEGER;
  const tone = id => ['visual', 'vlm', 'agent'].includes(id) ? 'rl-' + id : 'rl-other';
  const clean = s => String(s ?? '').normalize('NFKC').toLocaleLowerCase().trim();
  const pending = new Map();
  const mounted = new Set();
  const changes = () => { for (const view of mounted) view.schedule(); };
  const read = p => pending.get(p.path)?.value ?? (p.read === true);

  function add(parent, tag, cls, title) {
    const item = parent.ownerDocument.createElement(tag);
    if (cls) item.className = cls;
    if (title != null) item.textContent = title;
    parent.appendChild(item);
    return item;
  }
  const box = (parent, cls, t) => add(parent, 'div', cls, t);
  const span = (parent, cls, t) => add(parent, 'span', cls, t);
  function icon(n, name) {
    const host = span(n, 'rl-icon');
    host.setAttribute('aria-hidden', 'true');
    setIcon(host, name);
  }
  function widget(n, key, title) {
    n.dataset.rlKey = key;
    n.setAttribute('aria-label', title);
    return n;
  }
  function button(n, cls, key, title, fn, symbol, custom) {
    const b = widget(add(n, 'button', 'rl-action ' + cls), key, title);
    b.type = 'button';
    if (symbol) icon(b, symbol);
    if (!custom) span(b, 'rl-label', title);
    b.onclick = fn;
    return b;
  }
  function picker(n, key, name, value, options, change) {
    const s = widget(add(n, 'select', 'rl-pick'), key, name);
    for (const [id, label] of options) add(s, 'option', '', label).value = id;
    s.value = value;
    s.title = name;
    s.onchange = () => change(s.value);
    return s;
  }
  function openDoc(link, source) {
    if (!link) return;
    app.workspace.openLinkText(pathOf(link), source, true);
  }
  function graph(n, context, label = '关系图谱') {
    return button(n, 'rl-graph', 'graph', label, async () => {
      try { await plugin.openResearch(context()); }
      catch (error) { new Notice('打开关系图谱失败，' + error.message); }
    }, 'network');
  }

  async function mark(p, value) {
    if (pending.has(p.path)) return;
    const task = { value };
    pending.set(p.path, task);
    changes();
    try {
      let found = false;
      // Change just the checkbox when possible. Preserve quotes, links and comments.
      await app.vault.process(p.file, raw => raw.replace(
        /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/,
        (_, start, header, end) => start + header.replace(
          /^(read:[ \t]*)(?:false|true)(?=[ \t]*(?:#.*)?\r?$)/m,
          (_, key) => { found = true; return key + value; }
        ) + end
      ));
      if (!found) await app.fileManager.processFrontMatter(p.file, f => { f.read = value; });
      task.done = true;
      // metadataCache may still contain the pre-write file for one render.
      task.timer = setTimeout(() => {
        if (pending.get(p.path) === task) { pending.delete(p.path); changes(); }
      }, 1300);
    } catch (error) {
      pending.delete(p.path);
      new Notice('保存阅读进度失败，' + error.message);
    }
    changes();
  }
  function checkbox(n, p, label = false) {
    const holder = add(n, 'label', 'rl-check' + (label ? ' rl-with-label' : ''));
    const c = widget(add(holder, 'input', 'rl-tick'), 'read:' + p.path, text(p) + ' 已读');
    c.type = 'checkbox';
    c.checked = read(p);
    c.disabled = !!pending.get(p.path) && !pending.get(p.path).done;
    c.onchange = () => {
      if (pending.get(p.path)?.done) {
        clearTimeout(pending.get(p.path).timer);
        pending.delete(p.path);
      }
      mark(p, c.checked);
    };
    if (label) span(holder, '', '已读');
  }

  class ResearchList extends MarkdownRenderChild {
    constructor(host, source, mode) {
      super(host);
      this.source = source;
      this.mode = mode;
      this.state = { query:'', status:'', route:'', project:'', story:'', sort:'' };
    }
    onload() {
      mounted.add(this);
      this.containerEl.classList.add('rl-root');
      this.render();
      app.workspace.onLayoutReady(() => this.schedule());
    }
    onunload() {
      clearTimeout(this.timer);
      mounted.delete(this);
      this.containerEl.replaceChildren();
    }
    schedule() {
      if (!mounted.has(this)) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        if (this.composing) this.deferred = true;
        else this.render();
      }, 105);
    }
    render() {
      const root = this.containerEl, doc = root.ownerDocument;
      const previous = root.contains(doc.activeElement) ? doc.activeElement : null;
      const oldKey = previous?.dataset.rlKey;
      const oldIndex = previous?.closest('.rl-item')?.dataset.index;
      const pane = root.closest('.markdown-preview-view');
      const scroll = pane?.scrollTop;
      const model = researchModel(app);
      const file = app.vault.getAbstractFileByPath(this.source);
      const cur = model.byPath.get(this.source) || (file && app.metadataCache.getFileCache(file)?.frontmatter) || {};
      this.current = cur;
      this.model = model;
      root.replaceChildren();
      if (this.mode === 'materials') {
        const p = model.papers.find(x => x.path === this.source);
        if (p) {
          const bar = box(root, 'rl-materials');
          checkbox(bar, p, true);
          graph(bar, () => ({mode:'materials', project:'', route:'', story:'', paper:p.path}),
                '在关系图谱中查看资料');
        }
      } else this.dashboard();
      if (oldKey) {
        let dest = Array.from(root.querySelectorAll('[data-rl-key]')).find(n => n.dataset.rlKey === oldKey);
        if (!dest && oldIndex != null) {
          const remaining = root.querySelectorAll('.rl-item .rl-tick');
          dest = remaining[Math.min(+oldIndex, remaining.length - 1)] || this.search;
        }
        dest?.focus({preventScroll:true});
        if (dest && oldKey === 'search') dest.setSelectionRange(previous.selectionStart, previous.selectionEnd);
      }
      if (pane && scroll) pane.scrollTop = scroll;
    }
    dashboard() {
      const root = this.containerEl, cur = this.current, model = this.model, S = this.state;
      const routePage = this.mode === 'route';
      this.fixedProject = routePage ? '' : cur.project_id || '';
      this.fixedRoute = routePage ? cur.route_id || '' : '';
      if (!model.projects.some(p => p.project_id === S.project)) S.project = '';
      if (!model.routes.some(r => r.route_id === S.route)) S.route = '';
      const project = this.fixedProject || S.project;
      this.project = project;
      const bar = box(root, 'rl-bar');
      const heading = box(bar, 'rl-heading');
      if (routePage || this.fixedProject)
        button(heading, 'rl-back', 'home', '研究总览', () => openDoc('Home/Index',this.source), 'chevron-left');
      const title = routePage ? '路线论文' : this.fixedProject ? cur.name || project : '研究文献库';
      const h = box(heading, 'rl-title', title);
      h.setAttribute('role', 'heading');
      h.setAttribute('aria-level', routePage ? '2' : '1');
      graph(bar, () => ({mode:'papers', project, route:this.fixedRoute || S.route, story:S.story, paper:''}));
      const group = model.papers.filter(p => has(p,'projects',project) && has(p,'routes',this.fixedRoute));
      const plan = model.projects.find(p => p.project_id === project) || cur;
      const ranks = new Map(many(plan.order).map((x,i) => [md(x), i]));
      const rank = p => ranks.get(md(p.path)) ?? Infinity;
      group.sort((a,b) => rank(a)-rank(b) || orderNo(a)-orderNo(b) || text(a).localeCompare(text(b),'zh'));
      this.group = group;
      const done = group.filter(read).length;
      const info = box(root, 'rl-info');
      const meter = box(info, 'rl-progress');
      span(meter, 'rl-caption', (project ? '项目' : routePage ? '路线' : '全库') + '已读');
      span(meter, 'rl-ratio', done + ' / ' + group.length);
      const line = add(meter, 'progress', 'rl-line');
      line.max = group.length || 1;
      line.value = done;
      line.setAttribute('aria-label','阅读进度');
      this.next = box(info, 'rl-next');
      const filters = box(root, 'rl-filters');
      const input = this.search = widget(add(filters,'input','rl-search'), 'search', '搜索论文、作者、主题或编号');
      input.type = 'search';
      input.placeholder = '搜索论文、作者或主题';
      input.value = S.query;
      input.oncompositionstart = () => { this.composing = true; };
      input.oncompositionend = () => {
        this.composing = false;
        input.oninput();
        if (this.deferred) { this.deferred = false; this.schedule(); }
      };
      input.oninput = () => { if (!this.composing) { S.query = input.value; this.rows(); } };
      const update = key => value => {
        S[key] = value;
        if (key === 'project' && value && value !== 'Visual-Agent') S.story = '';
        if (key === 'story') S.sort = '';
        this.render();
      };
      if (!this.fixedProject && model.projects.length)
        picker(filters, 'project', '项目', project, [['','全部项目'],...model.projects.map(p => [p.project_id,text(p)])],update('project'));
      if (!this.fixedRoute && model.routes.length)
        picker(filters, 'route', '研究路线', S.route, [['','全部路线'],...model.routes.map(p => [p.route_id,text(p)])],update('route'));
      picker(filters, 'status', '阅读状态', S.status, [['','全部状态'],['new','待读'],['read','已读']],update('status'));
      if ((!project || project === 'Visual-Agent') && group.some(p => has(p,'projects','Visual-Agent')))
        picker(filters, 'story', '问题路径', S.story, [['','全部路径'],...paths.map(([l],i) => [String(i),l])],update('story'));
      picker(filters, 'sort', '排序', S.sort, [['',S.story ? '路径顺序' : '推荐顺序'],['latest','最新发表'],['oldest','最早发表'],['name','按名称']],update('sort'));
      this.count = box(root, 'rl-count');
      this.count.setAttribute('aria-live','polite');
      this.list = box(root, 'rl-list');
      this.list.setAttribute('role','list');
      this.list.setAttribute('aria-label','论文清单');
      this.rows();
    }
    rows() {
      const S = this.state, selected = paths[S.story], seq = selected?.[1];
      const words = clean(S.query).split(/\s+/).filter(Boolean);
      const group = this.group.filter(p => has(p,'routes',S.route) &&
        (!seq || (has(p,'projects','Visual-Agent') && seq.includes(Number(p.number)))));
      if (seq) group.sort((a,b) => seq.indexOf(+a.number) - seq.indexOf(+b.number));
      const next = group.find(p => !read(p));
      this.next.replaceChildren();
      if (next) {
        const b = button(this.next,'rl-continue','next','接着读 ' + number(next) + ' ' + text(next),
          () => openDoc(next, this.source));
        icon(b,'arrow-right');
      } else span(this.next,'rl-dim',group.length ? '已全部读完' : '暂无待阅论文');
      const rows = group.filter(p => {
        if (S.status && read(p) !== (S.status === 'read')) return false;
        const haystack = clean([text(p),p.slug,p.authors,p.zh,p.topic,p.title,p.venue,p.paper_id,number(p)].join(' '));
        return words.every(w => haystack.includes(w));
      });
      if (S.sort === 'name') rows.sort((a,b) => text(a).localeCompare(text(b),'zh',{numeric:true}));
      else if (S.sort) {
        const sign = S.sort === 'latest' ? -1 : 1;
        rows.sort((a,b) => ((year(a) || sign*Infinity) - (year(b) || sign*Infinity))*sign);
      }
      this.count.replaceChildren();
      span(this.count, 'rl-meta', (selected?.[0] || '论文清单') + '　' + rows.length + ' 篇');
      if (Object.values(S).some(Boolean))
        button(this.count, 'rl-reset','reset','清除筛选',() => {
          for (const k of Object.keys(S)) S[k] = '';
          this.render();
          this.search.focus({preventScroll:true});
        });
      this.list.replaceChildren();
      if (!rows.length) {
        box(this.list, 'rl-empty', this.group.length ? '没有匹配的论文，试试其他关键词或清除筛选。' : '当前范围尚未收录论文。');
        return;
      }
      const routeNames = new Map(this.model.routes.map(r => [r.route_id,text(r)]));
      rows.forEach((p,i) => {
        const id = this.fixedRoute || S.route || many(p.routes)[0];
        const item = box(this.list, 'rl-item ' + tone(id) + (read(p) ? ' is-complete' : ''));
        item.setAttribute('role','listitem');
        item.dataset.index = i;
        checkbox(item,p);
        const jump = button(item, 'rl-paper','paper:' + p.path,'打开论文卡 ' + text(p),
          () => openDoc(p,this.source),null,true);
        jump.title = p.zh || p.title || text(p);
        span(jump,'rl-number',number(p));
        const body = span(jump,'rl-main');
        span(body,'rl-name',text(p));
        const detail = span(body,'rl-detail');
        if (id) span(detail,'rl-route',routeNames.get(id) || id);
        span(detail,'rl-byline',[many(p.authors).join('、'),p.venue,p.topic].filter(Boolean).join(' · '));
        const links = box(item,'rl-links');
        for (const [field, lang] of [['pdf_zh','中文'], ['pdf_en','英文']]) {
          const src = pathOf(many(p[field])[0]);
          const file = src && app.metadataCache.getFirstLinkpathDest(src,p.path);
          if (file) {
            const b = button(links,'rl-link',field + ':' + p.path,lang + ' PDF',() => openDoc(file,p.path));
            b.setAttribute('aria-label',text(p) + ' ' + lang + ' PDF');
          } else span(links,'rl-missing',lang === '中文' ? '中文待恢复' : '原文待下载');
        }
      });
    }
  }
  plugin.registerMarkdownCodeBlockProcessor('research-atlas',(source, el, ctx) => {
    ctx.addChild(new ResearchList(el, ctx.sourcePath, source.trim()));
  });
  for (const name of ['changed','deleted','resolved'])
    plugin.registerEvent(app.metadataCache.on(name, changes));
  for (const name of ['rename','create','delete'])
    plugin.registerEvent(app.vault.on(name, changes));
  plugin.register(() => {
    for (const task of pending.values()) clearTimeout(task.timer);
    pending.clear();
    mounted.clear();
  });
}

// Instance-level adapter. The core Graph view owns nodes, links, its force
// worker, positioning, text, zoom, panning, clicks and drag handling.
const graphDefaults = {mode:'papers',project:'',route:'',story:'',paper:'',edge:'both',depth:1};
const rgMany = a => Array.isArray(a) ? a : a == null ? [] : [a];
const rgStory = ['行李遗留','移动回溯','异常提醒','记忆预算','在线评测'];
const rgTone = (record) => record.route_id || rgMany(record.routes)[0] ||
  (record.kind==='note' ? 'note' : record.file?.extension==='pdf' ? 'pdf' : 'other');
const rgColors = dark => dark
  ? {visual:'#66e1c3', agent:'#ffc475', vlm:'#c1adff', note:'#f0bd67',pdf:'#87bdff',other:'#90bae7'}
  : {visual:'#007663', agent:'#995000', vlm:'#7046b6', note:'#8a5100',pdf:'#1c61aa',other:'#275e93'};
function rgLabel(o) {
  if (o.kind==='paper') return (o.number==null?'':String(o.number).padStart(2,'0')+'  ')+o.name;
  if (o.kind==='note' || o.path.startsWith('Notes/')) return /-Notes$/i.test(o.file.basename)?'阅读笔记':o.name;
  if (o.path.startsWith('References/')) {
    if (/-zh(-layout)?\.pdf$/i.test(o.path))return '中文 PDF';
    if (/-Original\.pdf$/i.test(o.path))return '英文 PDF';
    if (/-Supplement\.pdf$/i.test(o.path))return '补充材料';
  }
  return o.name;
}
function rgEl(parent,tag,cls,label) {
  const el=parent.ownerDocument.createElement(tag);
  if (cls) el.className=cls;
  if (label!=null) el.textContent=label;
  parent.appendChild(el);return el;
}
function rgBtn(parent,name,action,icon) {
  const b=rgEl(parent,'button','rg-btn',icon?null:name);
  b.type='button';b.setAttribute('aria-label',name);
  if(icon) {setIcon(b,icon);b.classList.add('rg-icon');b.title=name;}
  b.onclick=action;return b;
}
class NativeResearch {
  constructor(plugin,view,initial) {
    this.plugin=plugin;this.app=plugin.app;
    this.view=view;this.r=view.renderer;this.engine=view.dataEngine;
    this.s={...graphDefaults,...initial};
    this.host=view.contentEl;this.win=this.host.ownerDocument.defaultView;
    this.savedLabels=new Map();this.shorts=new Map();this.colors=rgColors(this.isDark());
    this.frame=null;
  }
  isDark(){return this.host.ownerDocument.body.classList.contains('theme-dark');}
  color(o){return this.colors[rgTone(o)]||this.colors.other;}
  mount(){
    const r=this.r;
    if(typeof r?.setData!=='function'||typeof this.engine?.render!=='function'||!Array.isArray(r.nodes)||typeof r.changed!=='function')return false;
    if(r.originalSetData || r.setData.researchWrapped) return false;
    const self=this;
    this.core=r.setData;this.hadOwn=Object.hasOwn(r,'setData');
    this.wrap=function(data,...args){
      if(self.gone||self.s.mode==='raw')return self.core.call(this,data,...args);
      let next;
      try {next=self.select(data);}
      catch(err){self.fallback(err);return self.core.call(this,data,...args);}
      try {
        const res=self.core.call(this,next,...args);
        self.refreshLabels();self.wake();
        return res;
      } catch(err) {self.fallback(err);return self.core.call(this,data,...args);}
    };
    this.wrap.researchWrapped=true;
    this.root=rgEl(this.host,'div','rg-native');
    this.glass=rgEl(this.root,'canvas','rg-marks');this.glass.setAttribute('aria-hidden','true');
    this.chrome=rgEl(this.root,'div','rg-chrome');
    this.legend=rgEl(this.root,'div','rg-legend');
    this.tip=rgEl(this.root,'div','rg-tip');this.tip.hidden=true;
    this.tip.setAttribute('role','tooltip');
    this.stop=new this.win.AbortController();
    this.onInput=ev=>{
      if(!this.root.contains(ev.target)){
        this.wake();if(ev.type==='wheel'||ev.type==='pointerdown')this.noAuto=true;
      }
    };
    for(const ev of ['pointermove','pointerdown','pointerup','wheel','pointerleave','keydown','keyup']){
      this.host.addEventListener(ev,this.onInput,{passive:true,capture:true,signal:this.stop.signal});
    }
    this.resize=new this.win.ResizeObserver(()=>this.wake());this.resize.observe(this.host);
    r.setData=this.wrap;
    this.update(true);return true;
  }
  fallback(err){
    this.s.mode='raw';this.clearLabels();this.clearMarks();this.root?.remove();
    console.warn('Research Atlas: reverting to core graph.',err);
    if(!this.failed){this.failed=true;new Notice('当前版本的图谱接口不兼容，已恢复原生关系图谱。');}
  }
  refreshLabels(){
    const live=new Set(this.r.nodes);
    for(const node of this.savedLabels.keys())if(!live.has(node))this.savedLabels.delete(node);
    for (const n of live){
      const rec=this.model.byPath.get(n.id);
      if (!rec || !this.ids?.has(n.id))continue;
      if(!this.savedLabels.has(n)){
        const saved={own:Object.hasOwn(n,'getDisplayText'),fn:n.getDisplayText};
        if(typeof saved.fn!=='function')continue;
        this.savedLabels.set(n,saved);
        n.getDisplayText=()=>this.shorts.get(n.id)||rgLabel(this.model.byPath.get(n.id)||rec);
      }
      const t=n.getDisplayText();
      if(n.text && n.text.text!==t)n.text.text=t;
    }
  }
  clearLabels(){
    for(const [node,old] of this.savedLabels){
      if(old.own)node.getDisplayText=old.fn;
      else delete node.getDisplayText;
      if(node.text&&typeof old.fn==='function')node.text.text=old.fn.call(node);
    }
    this.savedLabels.clear();this.shorts.clear();
  }
  select(data){
    if(!data?.nodes||!this.model||!this.chosen) return data;
    const nodes=Object.create(null),s=this.s,m=this.model;
    for(const id of this.chosen.paths){
      const rec=m.byPath.get(id);if(!rec)continue;
      const orig=data.nodes[id];
      const att=rec.file.extension!=='md';
      // A research material can be a PDF even when the normal attachment
      // filter is off. Do not change this per-vault setting or the query.
      if(!orig && !(s.mode==='materials'&&att&&!this.engine.options?.search&&!this.engine.options?.showAttachments))continue;
      const hex=this.color(rec);
      nodes[id]={...orig,type:att?'attachment':'',links:{},color:{rgb:parseInt(hex.slice(1),16),a:1}};
    }
    const edges=new Map();
    for(const e of this.chosen.edges){
      if(!nodes[e.from]||!nodes[e.to])continue;
      const key=e.from<e.to?e.from+'\0'+e.to:e.to+'\0'+e.from;
      if(!edges.has(key)||e.type==='story')edges.set(key,e);
    }
    this.edges=[...edges.values()];
    for(const e of this.edges) nodes[e.from].links[e.to]=true;
    this.ids=new Set(Object.keys(nodes));this.drawLegend();
    return {...data,nodes,numLinks:this.edges.length};
  }
  update(aim=false) {
    if(this.gone||this.failed)return;
    this.colors=rgColors(this.isDark());
    this.model=researchModel(this.app);
    const m=this.model,s=this.s;
    if(s.project&&!m.projects.some(o=>o.project_id===s.project))s.project='';
    if(s.route&&!m.routes.some(o=>o.route_id===s.route))s.route='';
    if(!m.papers.some(o=>o.path===s.paper))s.paper=this.plugin.lastPaper && m.byPath.has(this.plugin.lastPaper)?this.plugin.lastPaper:
      (m.papers.find(p=>p.read!==true)||m.papers[0])?.path||'';
    this.chosen=m.select(s);
    if(s.mode==='raw')this.clearLabels();
    this.shorts.clear();this.clearMarks();this.toolbar();
    try {this.engine.render();this.r.changed();}
    catch(e){this.fallback(e);return;}
    if(aim){
      this.noAuto=false;
      this.win.clearTimeout(this.fitLater);
      if(s.mode!=='raw')this.fitLater=this.win.setTimeout(()=>{if(!this.noAuto&&!this.gone&&s.mode!=='raw')this.fit(true);},1050);
    }
    this.wake();
  }
  choose(opts) {
    if(opts.mode==='materials' && !opts.paper && this.plugin.lastPaper)opts.paper=this.plugin.lastPaper;
    Object.assign(this.s,opts);this.update(true);
  }
  toolbar(){
    const bar=this.chrome,s=this.s,m=this.model;bar.replaceChildren();
    const row=rgEl(bar,'div','rg-row');
    const modes=rgEl(row,'div','rg-tabs');
    for(const [key,title] of [['papers','论文'],['materials','资料'],['routes','路线'],['raw','原图']]){
      const b=rgBtn(modes,title,()=>this.choose({mode:key}));
      b.setAttribute('aria-pressed',String(s.mode===key));
    }
    rgBtn(row,'返回论文清单',()=>this.plugin.openList(s.project),'list');
    if(s.mode==='raw')return;
    rgBtn(row,'让所有节点入镜',()=>this.fit(false),'scan');
    const menus=rgEl(bar,'div','rg-filters');
    const picker=(label,key,pairs)=>{
      const el=rgEl(menus,'select','rg-choose');
      el.setAttribute('aria-label',label);el.title=label;
      for (const [value,name] of pairs)rgEl(el,'option','',name).value=value;
      el.value=String(s[key]);
      el.onchange=()=>{
        const params={[key]:key==='depth'?+el.value:el.value};
        if(key==='project'||key==='route')params.story='';
        if(key==='project')params.route='';
        if(key==='story')params.route='';
        if(key==='paper')this.plugin.lastPaper=el.value;
        this.choose(params);
      };
    };
    if(s.mode==='materials'){
      picker('选择论文','paper',m.papers.map(p=>[p.path,rgLabel(p)]));
    }else{
      picker('研究项目','project',[['','全库'],...m.projects.map(p=>[p.project_id,p.name])]);
      if(s.mode==='papers'){
        picker('论文关系','edge',[['both','全部关系'],['reading','接读顺序'],['method','方法对照']]);
        picker('研究主线','route',[['','全部路线'],...m.routes.map(o=>[o.route_id,o.name])]);
        if(!s.project||s.project==='Visual-Agent')picker('问题路径','story',[['','问题路径'],...rgStory.map((name,i)=>[i,name])]);
      }
      if(s.project)picker('跨项目范围','depth',[[0,'仅本项目'],[1,'外部一层'],[2,'外部两层']]);
    }
  }
  drawLegend() {
    const l=this.legend,s=this.s,m=this.model;l.replaceChildren();
    const ids=[...this.ids],count=ids.length;
    const n=ids.filter(id=>this.chosen.external.has(id)).length;
    const read=ids.filter(id=>m.byPath.get(id)?.read===true).length;
    rgEl(l,'strong','rg-count',count?(count+(s.mode==='papers'?' 篇':' 个节点')+' · '+this.edges.length+' 条关系'):'无匹配结果，请检查筛选');
    if(s.mode==='papers'){
      const names=new Set(ids.map(id=>rgTone(m.byPath.get(id))));
      for(const o of m.routes)if(names.has(o.route_id)){
        const b=rgBtn(l,o.name,()=>this.choose({route:s.route===o.route_id?'':o.route_id,story:''}));
        b.style.setProperty('--ink',this.color(o));b.classList.add('rg-route');
        b.title=s.route===o.route_id?'恢复全部路线':'聚焦'+o.name;
      }
      rgEl(l,'span','rg-check','✓ 已读 '+read);
      if(s.edge!=='method')rgEl(l,'span','','→ 接读');
      if(s.edge!=='reading')rgEl(l,'span','','◇ 对照');
      if(s.story!=='')rgEl(l,'span','rg-check','➜ 路径');
    }
    if(n)rgEl(l,'span','','◌ 外部 '+n);
  }
  dimensions(){
    const r=this.r,c=r.interactiveEl||this.host.querySelector('canvas');
    const ratio=(r.px?.renderer?.width&&r.width?r.px.renderer.width/r.width:0)||this.win.devicePixelRatio||1;
    return {w:c?.clientWidth||this.host.clientWidth,h:c?.clientHeight||this.host.clientHeight,d:ratio};
  }
  fit(auto){
    const r=this.r;if(!this.host.isConnected||!r.nodes.length||typeof r.setScale!=='function'||typeof r.setPan!=='function')return;
    const {w,h,d}=this.dimensions();
    if(!w||!h)return;
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const n of r.nodes){x0=Math.min(n.x,x0);x1=Math.max(n.x,x1);y0=Math.min(n.y,y0);y1=Math.max(n.y,y1);}
    const pad=this.chrome.offsetHeight+40, bottom=this.legend.offsetHeight+55;
    const k=Math.max(.12,Math.min(1.28,(w-170)*d/Math.max(1,x1-x0),(h-pad-bottom)*d/Math.max(1,y1-y0)));
    if(!Number.isFinite(k))return;
    if(auto&&this.s.mode==='papers' && Math.abs(k-r.scale)<.08 && Math.abs(x1+x0)<75 && Math.abs(y1+y0)<75)return;
    r.targetScale=k;r.setScale(k);r.setPan((w*d-(x0+x1)*k)/2,((h+pad-bottom)*d-(y0+y1)*k)/2);
    r.changed();this.wake();
  }
  preview(record,x,y,w,h,points){
    const box=this.tip;
    if(!record){box.hidden=true;this.shown=null;return;}
    if(this.shown!==record){
      box.replaceChildren();
      const cap=rgEl(box,'div','rg-cap',record.kind==='paper'? [record.venue,record.topic,record.read?'已读':'待读'].filter(Boolean).join('  ·  '):
        record.kind==='route'?'研究主线':record.kind==='project'?'研究项目':'单篇资料');
      cap.style.color=this.color(record);rgEl(box,'strong','rg-name',rgLabel(record));
      const line=(what,body)=>{
        if(!body)return;
        const p=rgEl(box,'div','rg-sum');if(what)rgEl(p,'b','',what);rgEl(p,'span','',body);
      };
      if(record.kind==='paper'){
        line('方法',record.method||record.zh||record.title);
        line('创新',record.innovation);
        const prev=[],next=[];
        for (const e of this.edges)if(e.type==='reading'||e.type==='story'){
          if(e.to===record.path)prev.push(this.model.byPath.get(e.from));
          if(e.from===record.path)next.push(this.model.byPath.get(e.to));
        }
        const fmt=arr=>arr.map(o=>o.number!=null?String(o.number).padStart(2,'0'):o.name).join(' · ');
        if(prev.length||next.length)rgEl(box,'div','rg-foot',[prev.length?'前序 '+fmt(prev):'',next.length?'接读 '+fmt(next):''].filter(Boolean).join('    /    '));
      }else{
        line('',record.question);line('',record.description||(!record.question?record.file.name:''));
        if(record.kind==='route'){
          const list=this.model.papers.filter(p=>rgMany(p.routes).includes(record.route_id)&&(!this.s.project||rgMany(p.projects).includes(this.s.project)));
          rgEl(box,'div','rg-foot',list.filter(o=>o.read).length+' / '+list.length+' 已读  ·  单击打开路线');
        }
      }
      this.shown=record;box.hidden=false;
    }
    const bw=box.offsetWidth,bh=box.offsetHeight;
    // Prefer the less crowded side, leaving the hovered label readable.
    const room=Math.min(114,Math.max(40,rgLabel(record).length*4.5+15));
    const candidates=[x+room,x-bw-room,x+28,x-bw-28,18,w-bw-18];
    let best=null;
    for(const x0 of candidates) {
      const left=Math.max(8,Math.min(w-bw-8,x0));
      const top=Math.max(10,Math.min(h-bh-12,y-bh*.43));
      let cost=Math.abs(left+bw*.5-x)*.025;
      if(left<x+room && left+bw>x-room)cost+=32;
      if(left<x+20&&left+bw>x-20)cost+=100;
      if(top<60&&left<this.chrome.offsetWidth)cost+=8;
      if(left+bw>w-248&&top<180 && !this.engine.controlsEl?.classList.contains("is-close"))cost+=9;
      for(const p of points.values())if(p.x>left-25&&p.x<left+bw+25&&p.y>top-24&&p.y<top+bh+9)cost+=5;
      if(!best || cost<best.cost)best={left,top,cost};
    }
    box.style.left=Math.round(best.left)+'px';
    box.style.top=Math.round(best.top)+'px';
  }
  declutter(points,hot,ctx){
    // Keep the native text object. At overview scale a number is preferable
    // to two overlapping titles. Hover or zoom restores the full label.
    if(this.s.mode!=='papers'||points.size>240){
      if(this.shorts.size){this.shorts.clear();this.refreshLabels();this.r.changed();}
      return;
    }
    const used=[],next=new Map(),m=this.model,r=this.r;
    const font=Math.min(30,Math.max(10,14*Math.sqrt(r.scale)));
    ctx.font=font+'px sans-serif';
    const rank=id=>(id===hot?-1e5:0)+(m.byPath.get(id)?.read?-1e4:0)+(m.byPath.get(id)?.number||1000);
    const all=[...points.keys()].sort((a,b)=>rank(a)-rank(b));
    for(const id of all){
      const {x,y,radius}=points.get(id);
      const o=m.byPath.get(id),name=rgLabel(o);
      let hw=ctx.measureText(name).width/2+4;
      const mid=y+radius+font*.8;
      if(id!==hot && o.number!=null && (used.some(t=>Math.abs(t.mid-mid)<font*1.27 && Math.abs(t.x-x)<hw+t.hw)
        || all.some(other=>{const b=points.get(other);return id!==other&&Math.abs(b.y-mid)<font*.48+b.radius&&Math.abs(b.x-x)<hw+b.radius;}))){
          next.set(id,String(o.number).padStart(2,'0'));hw=font;
      }
      used.push({mid,x,hw});
    }
    if(next.size!==this.shorts.size||[...next].some(([id,text])=>this.shorts.get(id)!==text)){
      this.shorts=next;this.refreshLabels();r.changed();
    }
  }
  clearMarks(){
    if(!this.glass)return;
    this.glass.width=1;this.legend.replaceChildren();this.legend.hidden=this.s.mode==='raw';
    this.tip.hidden=true;this.shown=null;this.signature='';
  }
  wake(){
    this.end=Date.now()+3200;
    if(this.gone||this.failed||this.frame||this.s.mode==='raw')return;
    const tick=()=>{
      this.frame=null;
      if(this.gone||this.failed||this.s.mode==='raw'||this.r.destroyed||!this.host.isConnected||!this.host.clientWidth)return;
      try{this.paint();}
      catch(e){this.fallback(e);try{this.engine.render();}catch{}return;}
      if(Date.now()<this.end ||this.r.dragNode ||this.r.panning)this.frame=this.win.requestAnimationFrame(tick);
    };
    this.frame=this.win.requestAnimationFrame(tick);
  }
  paint(){
    // Decorative annotations only. Coordinates come from the native renderer
    // after its simulation and camera transform. No additional physics.
    const r=this.r,can=this.glass,{w,h,d}=this.dimensions();if(!w||!h||!this.ids)return;
    const hot=r.dragNode||r.panning?null:r.getHighlightNode?.()||r.highlightNode;
    const layout=[r.panX,r.panY,r.scale,r.nodeScale,w,h,d,hot?.id,r.fNodeSizeMult,r.fShowArrow,r.dragNode?.id];
    for(const n of r.nodes)layout.push(Math.round(n.x*15),Math.round(n.y*15));
    const sig=layout.join('/');
    if(sig===this.signature)return;
    this.signature=sig;
    if(this.deadlineCheck!==sig){this.end=Math.max(this.end,Date.now()+350);this.deadlineCheck=sig;}
    if(can.width!==Math.round(w*d)||can.height!==Math.round(h*d)){
      can.width=Math.round(w*d);can.height=Math.round(h*d);
    }
    const ctx=can.getContext('2d');ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);
    const points=new Map();this.refreshLabels();
    for (const n of r.nodes)if(this.ids.has(n.id)){
      const x=(n.x*r.scale+r.panX)/d,y=(n.y*r.scale+r.panY)/d;
      const bounds=n.circle?.getBounds?.();
      const radius=(bounds?.width>0?bounds.width*.5:n.getSize()*r.nodeScale*r.scale)/d;
      if(Number.isFinite(x+y+radius))points.set(n.id,{x,y,radius});
    }
    this.declutter(points,hot?.id,ctx);
    const dark=this.isDark();
    ctx.lineCap='round';ctx.lineJoin='round';
    for(const e of this.edges){
      if(!['method','reading','story'].includes(e.type))continue;
      if(hot&&hot.id!==e.from&&hot.id!==e.to)continue;
      if(r.fShowArrow&&e.type==='reading')continue;
      const a=points.get(e.from),b=points.get(e.to);if(!a||!b)continue;
      const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      if(len<a.radius+b.radius+15||(!hot&&r.scale<.43))continue;
      const story=e.type==='story',compare=e.type==='method';
      const t=compare ? .5 : 1-(b.radius+Math.min(14,(len-b.radius-a.radius)*.25))/len;
      const x=a.x+dx*t,y=a.y+dy*t;
      ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(dy,dx));
      ctx.strokeStyle=story?(dark?'#67edcb':'#00745f'):hot?(dark?'#f1efed':'#21262c'):(dark?'#a5b4be':'#556876');
      ctx.globalAlpha=hot||story?1:compare ? .53 : .74;ctx.lineWidth=story||hot?2:1.2;
      const u=hot||story?5:3.4;
      ctx.beginPath();
      if(compare){ctx.moveTo(-u,0);ctx.lineTo(0,u*.75);ctx.lineTo(u,0);ctx.lineTo(0,-u*.75);ctx.closePath();}
      else {ctx.moveTo(-u,-u*.7);ctx.lineTo(0,0);ctx.lineTo(-u,u*.7);if(story){ctx.moveTo(-u*2,0);ctx.lineTo(0,0);}}
      ctx.stroke();ctx.restore();
    }
    for(const [id,{x,y,radius:r0}] of points){
      const o=this.model.byPath.get(id),lit=o.kind==='paper'&&o.read===true,ext=this.chosen.external.has(id);
      if(!lit&&!ext)continue;
      ctx.save();ctx.translate(x,y);ctx.strokeStyle=this.color(o);
      if(hot&&hot.id!==id)ctx.globalAlpha=.48;
      if(lit){
        ctx.shadowColor=this.color(o);ctx.shadowBlur=8*d;
        ctx.lineWidth=2;ctx.beginPath();ctx.arc(0,0,r0+3,0,Math.PI*2);ctx.stroke();
        ctx.shadowBlur=0;ctx.strokeStyle=dark?'#0b2b25':'#fff';
        const u=Math.min(8,Math.max(3,r0*.55));ctx.lineWidth=Math.max(1.6,u*.35);
        ctx.beginPath();ctx.moveTo(-u*.86,-u*.05);ctx.lineTo(-u*.15,u*.6);ctx.lineTo(u*.94,-u*.68);ctx.stroke();
      }
      if(ext){ctx.setLineDash([3,3]);ctx.strokeStyle=dark?'#fff':'#333';ctx.lineWidth=1.4;ctx.beginPath();ctx.arc(0,0,r0+(lit?7:4),0,Math.PI*2);ctx.stroke();}
      ctx.restore();
    }
    const anchor=points.get(hot?.id);
    const item=anchor?this.model.byPath.get(hot.id):null;
    this.preview(item,anchor?.x,anchor?.y,w,h,points);
  }
  dispose(){
    this.gone=true;
    if(this.frame)this.win.cancelAnimationFrame(this.frame);
    this.win.clearTimeout(this.fitLater);this.stop?.abort();this.resize?.disconnect();
    if(this.r.setData===this.wrap){
      if(this.hadOwn)this.r.setData=this.core;
      else delete this.r.setData;
    }
    this.root?.remove();
    try{this.clearLabels();if(!this.r.destroyed&&this.view.renderer===this.r){this.engine.render();this.r.changed();}}catch{}
  }
}

module.exports=class ResearchAtlas extends Plugin {
  onload() {
    installResearchList(this);
    this.adapters=new Map();this.lastPaper='';
    this.addRibbonIcon('orbit','研究文献清单',()=>this.openList(''));
    this.addCommand({id:'open-home',name:'打开研究文献清单',callback:()=>this.openList('')});
    for(const [mode,title] of [['papers','论文'],['materials','单篇资料'],['routes','路线'],['raw','完整原图']]){
      this.addCommand({id:'open-native-'+mode,name:'关系图谱 · '+title,callback:()=>this.openResearch({mode,paper:this.lastPaper})});
    }
    const ws=this.app.workspace;
    const sync=()=>{
      if (this.stopped)return;
      const live=new Set(ws.getLeavesOfType('graph').map(l=>l.view));
      for (const [view,a] of this.adapters)if(!live.has(view)||view.renderer!==a.r||a.r.destroyed){
        a.dispose();this.adapters.delete(view);
      }
      for(const v of live)if(v.getViewType()==='graph'&&!this.adapters.has(v)&&v.renderer&&v.dataEngine){
        if(this.app.plugins?.enabledPlugins?.has('extended-graph') || this.app.plugins?.enabledPlugins?.has('graph-nested-tags')){
          this.warn('有其他插件正在增强关系图谱。Research Atlas 仅显示清单，以免覆盖彼此的连线。');continue;
        }
        const a=new NativeResearch(this,v,{paper:this.lastPaper});
        try{
          if(a.mount())this.adapters.set(v,a);
          else this.warn('图谱接口不匹配，已保留 Obsidian 原图。');
        }catch(e){a.dispose();this.warn('无法增强此版本的图谱，已保留原图。');console.warn(e);}
      }
    };
    this.sync=sync;
    const later=()=>{clearTimeout(this.syncTimer);this.syncTimer=setTimeout(sync,100);};
    this.registerEvent(ws.on('layout-change',later));
    this.registerEvent(ws.on('active-leaf-change',leaf=>{
      const file=leaf?.view?.file;
      if(file && this.app.metadataCache.getFileCache(file)?.frontmatter?.kind==='paper')this.lastPaper=file.path;
      this.adapters.get(leaf?.view)?.wake();later();
    }));
    this.registerEvent(ws.on('file-open',file=>{
      if(file && this.app.metadataCache.getFileCache(file)?.frontmatter?.kind==='paper')this.lastPaper=file.path;
    }));
    const refresh=()=>{
      clearTimeout(this.redrawTimer);
      this.redrawTimer=setTimeout(()=>{for(const a of this.adapters.values())a.update(false);},240);
    };
    for(const event of ['changed','resolved','deleted'])this.registerEvent(this.app.metadataCache.on(event,refresh));
    for(const event of ['rename','delete','create'])this.registerEvent(this.app.vault.on(event,refresh));
    this.registerEvent(ws.on('css-change',refresh));
    ws.onLayoutReady(()=>{sync();later();});
  }
  warn(msg){if(!this.warned){this.warned=true;new Notice(msg);}}
  async openResearch(params={}) {
    const ws=this.app.workspace;
    let leaf=ws.getLeavesOfType('graph').find(l=>l===ws.activeLeaf)||ws.getLeavesOfType('graph')[0];
    if(!leaf){
      leaf=ws.getLeaf('tab');await leaf.setViewState({type:'graph',active:true});
    }
    await ws.revealLeaf(leaf);ws.setActiveLeaf(leaf,{focus:true});
    this.sync();
    const a=this.adapters.get(leaf.view);
    if(a)a.choose({...graphDefaults,...params});
    else this.warn('请确认已启用核心插件「关系图谱」，当前已保留原生视图。');
  }
  async openList(project){
    const ws=this.app.workspace;
    const path=(project&&researchModel(this.app).projects.find(o=>o.project_id===project)?.path)||'Home/Index.md';
    const leaf=ws.getLeavesOfType('markdown').find(l=>l.view.file?.path===path);
    if(leaf){await ws.revealLeaf(leaf);ws.setActiveLeaf(leaf,{focus:true});}else await ws.openLinkText(path,'',true);
  }
  onunload(){
    this.stopped=true;
    clearTimeout(this.syncTimer);clearTimeout(this.redrawTimer);
    for (const a of this.adapters?.values()||[])a.dispose();
    this.adapters?.clear();
  }
};
