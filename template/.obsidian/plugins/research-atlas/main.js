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
  function select({mode='papers',project='',depth=1,paper='',edge='both',route='',story='',subset=null,focus=''}={}) {
    const steps=Math.max(0,Math.min(2,Math.floor(Number(depth)||0)));
    if (mode==='materials')return materialGraph(paper);
    if (mode==='routes')return routeGraph(project,steps);
    const g=paperGraph(project,route,edge,story,steps);
    // Filtering is a view over the current graph. Do not add unrelated members
    // or infer a new edge between papers separated by a hidden paper.
    const limit=keep=>{
      for(const group of [g.paths,g.members,g.external])
        for(const id of group)if(!keep.has(id))group.delete(id);
      g.edges=g.edges.filter(e=>keep.has(e.from)&&keep.has(e.to));
    };
    if(Array.isArray(subset))limit(new Set(subset));
    if(focus && g.paths.has(focus)){
      const keep=new Set([focus]);
      for(const e of g.edges) {
        if(e.from===focus)keep.add(e.to);
        if(e.to===focus)keep.add(e.from);
      }
      limit(keep);
      g.focus=focus;
    }
    return g;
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

  let serial = 0;
  class ResearchList extends MarkdownRenderChild {
    constructor(host, source, mode) {
      super(host);
      this.source = source;
      this.mode = mode;
      this.uid = 'rl-' + (++serial);
      this.filtersOpen = false;
      this.previews = new Set();
      this.state = { query:'', status:'', route:'', project:'', story:'', sort:'' };
    }
    onload() {
      mounted.add(this);
      this.containerEl.classList.add('rl-root');
      this.containerEl.classList.toggle('rl-index', this.mode !== 'materials');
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
      const group = model.papers.filter(p => has(p,'projects',project) && has(p,'routes',this.fixedRoute));
      const plan = model.projects.find(p => p.project_id === project) || cur;
      const ranks = new Map(many(plan.order).map((x,i) => [md(x), i]));
      const rank = p => ranks.get(md(p.path)) ?? Infinity;
      group.sort((a,b) => rank(a)-rank(b) || orderNo(a)-orderNo(b) || text(a).localeCompare(text(b),'zh'));
      this.group = group;
      const done = group.filter(read).length;
      const meter = box(bar, 'rl-progress');
      const scope = project ? '项目' : routePage ? '路线' : '全库';
      span(meter, 'rl-caption', scope + '已读');
      span(meter, 'rl-ratio', done + ' / ' + group.length);
      const line = add(meter, 'progress', 'rl-line');
      line.max = group.length || 1;
      line.value = done;
      line.setAttribute('aria-label',scope + '阅读进度');
      line.setAttribute('aria-valuetext', '共 ' + group.length + ' 篇，已读 ' + done + ' 篇');
      this.next = box(root, 'rl-next');

      const tools = this.tools = box(root,'rl-tools');
      tools.setAttribute('role','search');
      tools.setAttribute('aria-label','筛选论文');
      const main = box(tools, 'rl-filters');
      const lookup = box(main, 'rl-lookup');
      icon(lookup,'search');
      const input = this.search = widget(add(lookup,'input','rl-search'), 'search', '搜索论文、作者、主题或编号');
      input.type = 'search';
      input.placeholder = '搜索论文、作者或主题';
      input.value = S.query;
      input.oncompositionstart = () => { this.composing = true; };
      input.oncompositionend = () => {
        this.composing = false;
        input.oninput();
        if (this.deferred) { this.deferred = false; this.schedule(); }
      };
      input.oninput = () => {
        if (this.composing) return;
        S.query = input.value;
        this.rows();
        this.showStart();
      };
      input.onkeydown = e => {
        if (e.isComposing || this.composing) return;
        if (e.key === 'ArrowDown' && this.list.querySelector('.rl-paper')) {
          e.preventDefault();
          this.list.querySelector('.rl-paper').focus();
        } else if (e.key === 'Escape' && input.value) {
          e.preventDefault(); e.stopPropagation();
          input.value = '';
          input.oninput();
        }
      };
      const update = key => value => {
        S[key] = value;
        if (key === 'project' && value && value !== 'Visual-Agent') S.story = '';
        if (key === 'story') S.sort = '';
        this.render();
        this.showStart();
      };
      if (!this.fixedRoute && model.routes.length)
        picker(main, 'route', '研究路线', S.route, [['','全部路线'],...model.routes.map(p => [p.route_id,text(p)])],update('route'));
      else main.classList.add('is-fixed');
      const active = [S.status,S.sort,S.project,S.story].filter(Boolean).length;
      const toggle = button(main,'rl-toggle','filters','筛选' + (active ? ' · ' + active : ''), () => {
        this.filtersOpen = !this.filtersOpen;
        sync();
      },'sliders-horizontal');
      toggle.setAttribute('aria-description', '项目、阅读状态、问题路径与排序');
      toggle.setAttribute('aria-controls',this.uid + '-more');
      const graphBtn = this.graphBtn = graph(main, () => {
        const opts = {mode:'papers', project, route:this.fixedRoute || S.route, story:S.story, paper:''};
        if (S.query.trim() || S.status) opts.subset = this.visible.map(p => p.path);
        return opts;
      });
      this.graphN = span(graphBtn,'rl-graph-count');
      const details = box(tools,'rl-options');
      details.id = this.uid + '-more';
      const sync = () => {
        details.hidden = !this.filtersOpen;
        toggle.setAttribute('aria-expanded',String(this.filtersOpen));
        tools.classList.toggle('is-expanded',this.filtersOpen);
      };
      sync();
      tools.onkeydown = e => {
        if (e.key === 'Escape' && this.filtersOpen && !e.isComposing && !this.composing) {
          e.preventDefault(); e.stopPropagation();
          this.filtersOpen = false;
          sync();
          toggle.focus({preventScroll:true});
        }
      };
      const control = (key, name, items) => {
        const label = add(details,'label','rl-field');
        span(label,'rl-field-name',name);
        picker(label,key,name,S[key],items,update(key));
      };
      if (!this.fixedProject && model.projects.length)
        control('project', '项目', [['','全部项目'],...model.projects.map(p => [p.project_id,text(p)])]);
      control('status','阅读状态',[['','全部状态'],['new','待读'],['read','已读']]);
      if ((!project || project === 'Visual-Agent') && group.some(p => has(p,'projects','Visual-Agent')))
        control('story','问题路径',[['','全部路径'],...paths.map(([l],i) => [String(i),l])]);
      control('sort','排序',[['',S.story ? '路径顺序' : '推荐顺序'],['latest','最新发表'],['oldest','最早发表'],['name','按名称']]);
      this.count = box(root, 'rl-count');
      this.list = box(root, 'rl-list');
      this.list.setAttribute('role','list');
      this.list.setAttribute('aria-label','论文清单');
      this.list.onkeydown = e => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const row = e.target.closest('.rl-item');
        if (!row) return;
        if (e.key === 'Escape' && row.classList.contains('is-open')) {
          e.preventDefault(); e.stopPropagation();
          const b = row.querySelector('.rl-summary');
          b.click(); b.focus();
        }
        if (!['ArrowUp','ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const target = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
        const key = (e.target.dataset.rlKey || '').split(':')[0];
        if (target) (target.querySelector('[data-rl-key^="' + key + ':"]') || target.querySelector('.rl-paper'))?.focus();
        else if (e.key === 'ArrowUp') this.search.focus();
      };
      this.list.onfocusin = e => {
        const rect = e.target.getBoundingClientRect();
        const edge = tools.getBoundingClientRect().bottom;
        if (rect.top < edge && e.target.matches(':focus-visible')) {
          const pane = root.closest('.markdown-preview-view') || root.ownerDocument.scrollingElement;
          if (pane) pane.scrollTop -= edge - rect.top + 6;
        }
      };
      this.rows();
    }
    showStart() {
      // Keep the first match within reach when typing halfway through a long list.
      const pane = this.containerEl.closest('.markdown-preview-view') || this.containerEl.ownerDocument.scrollingElement;
      if (!pane) return;
      const delta = this.count.getBoundingClientRect().top - this.tools.getBoundingClientRect().bottom;
      if (delta < -2) pane.scrollTop += delta;
    }
    rows() {
      const S = this.state, selected = paths[S.story], seq = selected?.[1];
      const words = clean(S.query).split(/\s+/).filter(Boolean);
      const rows = this.group.filter(p => {
        if (!has(p,'routes',S.route)) return false;
        if (seq && (!has(p,'projects','Visual-Agent') || !seq.includes(Number(p.number)))) return false;
        if (S.status && read(p) !== (S.status === 'read')) return false;
        const haystack = clean([text(p),p.slug,p.authors,p.zh,p.topic,p.title,p.venue,p.paper_id,number(p)].join(' '));
        return words.every(w => haystack.includes(w));
      });
      if (seq) rows.sort((a,b) => seq.indexOf(+a.number) - seq.indexOf(+b.number));
      if (S.sort === 'name') rows.sort((a,b) => text(a).localeCompare(text(b),'zh',{numeric:true}));
      else if (S.sort) {
        const sign = S.sort === 'latest' ? -1 : 1;
        rows.sort((a,b) => ((year(a) || sign*Infinity) - (year(b) || sign*Infinity))*sign);
      }
      this.visible = rows;
      this.graphN.textContent = String(rows.length);
      this.graphBtn.disabled = !rows.length;
      const scope = rows.length ? '在关系图谱中查看当前清单的 ' + rows.length + ' 篇论文' : '暂无可查看的论文';
      this.graphBtn.setAttribute('aria-label', scope);
      const routeNames = new Map(this.model.routes.map(r => [r.route_id,text(r)]));
      const routeFor = p => this.fixedRoute || S.route || many(p.routes)[0];
      const next = rows.find(p => !read(p));
      this.next.replaceChildren();
      if (next) {
        const id = routeFor(next);
        const jump = button(this.next,'rl-continue ' + tone(id),'next','接着读 ' + number(next) + ' ' + text(next),
          () => openDoc(next, this.source),null,true);
        const words = span(jump,'rl-lead');
        const label = span(words,'rl-lead-label');
        span(label,'rl-lead-route',[selected?.[0],routeNames.get(id) || id,next.topic].filter(Boolean).join('  /  '));
        span(words,'rl-lead-name','接着读  ' + number(next) + '  ' + text(next));
        const brief = next.method || next.zh || next.title;
        if (brief) span(words,'rl-lead-method',brief);
        const arrow = span(jump,'rl-open');
        icon(arrow,'arrow-right');
      } else if (rows.length) {
        const complete = box(this.next,'rl-finished');
        icon(complete,'circle-check');
        span(complete,'',rows.length === this.group.length ? '已全部读完' : '当前结果已全部读完');
      }
      this.count.replaceChildren();
      const descr = box(this.count,'rl-caption');
      descr.setAttribute('role','status');
      descr.setAttribute('aria-live','polite');
      const applied = [S.project && text(this.model.projects.find(p => p.project_id === S.project)),selected?.[0],
        S.status === 'read' ? '已读' : S.status ? '待读' : '',
        ({latest:'最新发表',oldest:'最早发表',name:'按名称'})[S.sort]].filter(Boolean);
      const filtered = S.query.trim() || S.route || S.status || S.project || S.story;
      span(descr, 'rl-meta', (filtered ? '筛选结果' : '论文清单') + '　' + rows.length + ' 篇');
      if (applied.length) span(descr,'rl-criteria',applied.join(' · '));
      const reset = () => {
        for (const k of Object.keys(S)) S[k] = '';
        this.render();
        this.search.focus({preventScroll:true});
        this.showStart();
      };
      if (Object.values(S).some(Boolean))
        button(this.count, 'rl-reset','reset','清除筛选',reset);
      this.list.replaceChildren();
      if (!rows.length) {
        const empty = box(this.list,'rl-empty');
        icon(empty,this.group.length ? 'search-x' : 'book-open');
        box(empty,'rl-empty-title',this.group.length ? '没有匹配的论文' : '这里还没有论文');
        if (this.group.length) box(empty,'','换个关键词，或清除筛选后查看完整清单。');
        else box(empty,'',this.fixedRoute ? '在论文卡的 routes 中加入这条路线。' : '收录论文后，这里会显示阅读进度和下一篇。');
        return;
      }
      rows.forEach((p,i) => {
        const id = routeFor(p);
        const item = box(this.list, 'rl-item ' + tone(id) + (read(p) ? ' is-complete' : ''));
        item.setAttribute('role','listitem');
        item.dataset.index = i;
        checkbox(item,p);
        const jump = button(item, 'rl-paper','paper:' + p.path,'打开论文卡 ' + text(p),
          () => openDoc(p,this.source),null,true);
        jump.setAttribute('aria-description',p.zh || p.title || text(p));
        span(jump,'rl-number',number(p));
        const body = span(jump,'rl-main');
        const top = span(body,'rl-topic');
        span(top,'rl-name',text(p));
        if (p.topic) span(top,'rl-subject',p.topic);
        const detail = span(body,'rl-detail');
        if (id) span(detail,'rl-route',routeNames.get(id) || id);
        span(detail,'rl-byline',[many(p.authors).join('、'),p.venue].filter(Boolean).join(' · '));
        const links = box(item,'rl-links');
        for (const [field, lang] of [['pdf_zh','中文'], ['pdf_en','英文']]) {
          const src = pathOf(many(p[field])[0]);
          const file = src && app.metadataCache.getFirstLinkpathDest(src,p.path);
          if (file) {
            const b = button(links,'rl-link',field + ':' + p.path,lang + ' PDF',() => openDoc(file,p.path));
            b.setAttribute('aria-label',text(p) + ' ' + lang + ' PDF');
          } else span(links,'rl-missing',lang === '中文' ? '中文待恢复' : '原文待下载');
        }
        if (!(p.method || p.innovation || p.zh || p.title)) return;
        const label = p.method || p.innovation ? '摘要' : '题名';
        const show = button(links,'rl-summary','summary:' + p.path,label,() => {
          if (this.previews.has(p.path)) this.previews.delete(p.path);
          else this.previews.add(p.path);
          updatePreview();
        });
        icon(show,'chevron-down');
        show.setAttribute('aria-label',text(p) + ' ' + label);
        const preview = box(item,'rl-preview');
        preview.id = this.uid + '-preview-' + i;
        show.setAttribute('aria-controls',preview.id);
        if (p.zh) box(preview,'rl-cn',p.zh);
        if (p.title) box(preview,'rl-en',p.title);
        for (const [field,title] of [['method','方法'],['innovation','创新']]) {
          if (!p[field]) continue;
          const row = box(preview,'rl-brief');
          span(row,'rl-brief-key',title);
          span(row,'',p[field]);
        }
        const updatePreview = () => {
          const open = this.previews.has(p.path);
          show.setAttribute('aria-expanded',String(open));
          item.classList.toggle('is-open',open);
          preview.hidden = !open;
        };
        updatePreview();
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
const graphDefaults = {mode:'papers',project:'',route:'',story:'',paper:'',edge:'both',depth:1,subset:null,focus:''};
const rgMany = a => Array.isArray(a) ? a : a == null ? [] : [a];
const rgStory = ['行李遗留','移动回溯','异常提醒','记忆预算','在线评测'];
const rgTone = (record) => record.route_id || rgMany(record.routes)[0] ||
  (record.kind==='note' ? 'note' : record.file?.extension==='pdf' ? 'pdf' : 'other');
const rgColors = dark => dark
  ? {visual:'#72e4c5', agent:'#ffc578', vlm:'#c8b5ff', note:'#ffc578',pdf:'#87bdff',other:'#90bae7'}
  : {visual:'#006b58', agent:'#874300', vlm:'#6242ac', note:'#874300',pdf:'#1c61aa',other:'#275e93'};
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
  if(icon) {setIcon(b,icon);b.classList.add('rg-icon');}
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
    this.legend=rgEl(this.root,'div','rg-legend rg-glass');
    this.tip=rgEl(this.root,'div','rg-tip');this.tip.hidden=true;
    this.tip.setAttribute('role','tooltip');
    this.startNavigator();
    this.stop=new this.win.AbortController();
    this.solid=this.win.matchMedia('(prefers-contrast: more), (forced-colors: active), (prefers-reduced-transparency: reduce)');
    this.solid.addEventListener('change',()=>{this.signature='';this.wake();},{signal:this.stop.signal});
    // Obsidian can leave keyboard focus on a toolbar button while the pointer
    // highlights a node. Dismiss only our active graph's transient preview.
    this.win.addEventListener('keydown',ev=>{
      if(ev.key!=='Escape'||ev.isComposing||this.gone||!this.shown||this.tip.hidden||
        this.app.workspace.activeLeaf?.view!==this.view)return;
      this.dismissed=this.shown.path;this.shown=null;this.tip.hidden=true;
      this.signature='';this.wake();
    },{capture:true,passive:true,signal:this.stop.signal});
    this.onInput=ev=>{
      if(!this.root.contains(ev.target)){
        if(ev.type==='keydown'&&ev.key==='Escape'&&this.shown){
          this.dismissed=this.shown.path;this.signature='';
        }
        if(ev.type==='pointerdown'){
          if(!this.browseEl.hidden)this.stopBrowse(false);
          if(this.expanded)this.showFilters(false);
        }
        this.wake();if(ev.type==='wheel'||ev.type==='pointerdown')this.noAuto=true;
      }
    };
    for(const ev of ['pointermove','pointerdown','pointerup','wheel','pointerleave','keydown','keyup']){
      this.host.addEventListener(ev,this.onInput,{passive:true,capture:true,signal:this.stop.signal});
    }
    this.resize=new this.win.ResizeObserver(()=>this.adapt());this.resize.observe(this.host);
    if(this.engine.controlsEl)this.resize.observe(this.engine.controlsEl);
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
    if(s.mode==='papers'&&!this.chosen.focus)s.focus='';
    const prev=this.focusKey();
    if(s.mode==='raw')this.clearLabels();
    this.shorts.clear();this.clearMarks();this.toolbar();
    try {this.engine.render();this.r.changed();this.restoreKey(prev);}
    catch(e){this.fallback(e);return;}
    if(aim){
      this.noAuto=false;
      this.win.clearTimeout(this.fitLater);
      if(s.mode!=='raw'&&!this.reduced())this.fitLater=this.win.setTimeout(()=>{if(!this.noAuto&&!this.gone&&s.mode!=='raw')this.fit(true);},1050);
    }
    this.wake();
  }
  focusKey(){
    const el=this.root.ownerDocument.activeElement;
    return this.root.contains(el)?(el.dataset?.focusKey||el.getAttribute('aria-label')):null;
  }
  restoreKey(key){
    if(!key)return;
    const selected=[...this.root.querySelectorAll('[aria-label]')].find(e=>(e.dataset.focusKey||e.getAttribute('aria-label'))===key&&!e.closest('[hidden]'));
    (selected||this.filterButton||this.findButton)?.focus({preventScroll:true});
    if(selected?.closest('.rg-detail,.rg-filters'))selected.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  reduced(){return this.win.matchMedia('(prefers-reduced-motion: reduce)').matches;}
  box(el){
    if(!el?.isConnected||!el.clientWidth)return null;
    const b=el.getBoundingClientRect(),host=this.host.getBoundingClientRect();
    return {x:b.left-host.left,y:b.top-host.top,w:b.width,h:b.height};
  }
  panel(){
    const el=this.engine.controlsEl || this.host.querySelector('.graph-controls');
    const q=this.box(el);
    return q&&q.w>128&&q.x>0&&q.x<this.host.clientWidth&&q.h>65?q:null;
  }
  adapt(){
    if(this.gone||!this.host.clientWidth)return;
    const p=this.panel(),w=this.host.clientWidth,h=this.host.clientHeight;
    const width=Math.max(0,Math.round((p?p.x:w-46)-25));
    this.root.style.setProperty('--barroom',width+'px');
    this.root.classList.toggle('rg-small',width<640);
    this.root.classList.toggle('rg-mini',width<400);
    this.root.classList.toggle('rg-stack',width<290);
    const below=p?p.y+p.h+10:12;
    const under=!!p&&width<238&&h-below>=180;
    const rail=!!p&&!under&&width<238;
    const top=under?below:12;
    const room=Math.max(0,h-top-10);
    const maxWidth=Math.max(0,Math.min(w-26,under?w-26:width));
    const em=parseFloat(this.win.getComputedStyle(this.root).fontSize)||13;
    this.root.classList.toggle('rg-under',under);
    this.root.classList.toggle('rg-rail',rail);
    this.root.classList.toggle('rg-large-type',em>20);
    this.root.classList.toggle('rg-icons',maxWidth<em*15||rail);
    this.root.style.setProperty('--below',top+'px');
    this.root.style.setProperty('--auxw',maxWidth+'px');
    this.root.style.setProperty('--room',room+'px');
    const rowH=this.chrome.querySelector('.rg-row')?.offsetHeight||this.rowHeight||90;
    this.rowHeight=rowH;
    const compact=room-rowH<Math.max(320,em*19)||rail;
    this.root.classList.toggle('rg-compact',compact);
    this.root.style.setProperty('--browse-top',(compact?top:top+rowH+10)+'px');
    this.root.style.setProperty('--filter-h',Math.max(80,compact?room:room-rowH-12)+'px');
    this.root.style.setProperty('--legend-h',Math.min(h*.28,Math.max(0,room-rowH-27))+'px');
    this.root.classList.toggle('rg-tight',room-rowH<190||rail||(em>20&&(w<460||h<520)));
    this.root.classList.toggle('rg-tiny',maxWidth<240||room<em*12);
    const size=[w,h,p?.x,p?.h,em].join('/');
    if(this.viewSize===size)return;
    const old=this.viewSize;this.viewSize=size;
    this.signature='';this.wake();
    this.win.clearTimeout(this.reflowTask);
    if(old&&this.s.mode!=='raw'&&!this.reduced())this.reflowTask=this.win.setTimeout(()=>{
      if(!this.gone&&this.s.mode!=='raw'&&!this.r.dragNode&&!this.r.panning)this.fit(false);
    },210);
  }
  choose(opts) {
    if(opts.mode==='materials' && !opts.paper && this.plugin.lastPaper)opts.paper=this.plugin.lastPaper;
    if(opts.mode&&opts.mode!==this.s.mode)this.expanded=false;
    if('project' in opts&&!('subset'in opts))opts.subset=null;
    if(!('focus' in opts)&&['route','story','project','subset','mode'].some(k=>k in opts))opts.focus='';
    const prev=this.focusKey();this.stopBrowse(false);
    Object.assign(this.s,opts);this.update(true);this.restoreKey(prev);
  }
  toolbar(){
    const bar=this.chrome,s=this.s,m=this.model;bar.replaceChildren();
    const row=rgEl(bar,'div','rg-row rg-glass');
    const modes=rgEl(row,'div','rg-tabs');modes.setAttribute('role','group');modes.setAttribute('aria-label','图谱图层');
    const iconLabel=(parent,label,icon,cb,cn='')=>{
      const el=rgBtn(parent,label,cb,icon);
      el.classList.add('rg-with-text');if(cn)el.classList.add(cn);
      rgEl(el,'span','rg-caption',label);return el;
    };
    for(const [key,title,icon] of [['papers','论文','files'],['materials','资料','paperclip'],['routes','路线','route'],['raw','原图','network']]){
      const b=iconLabel(modes,title,icon,()=>this.choose({mode:key}));
      b.setAttribute('aria-pressed',String(s.mode===key));
    }
    const acts=rgEl(row,'div','rg-acts');
    this.findButton=this.filterButton=null;
    if(s.mode!=='raw'){
      this.findButton=iconLabel(acts,'找节点','search',()=>this.browseEl.hidden?this.browse():this.stopBrowse(true));
      this.findButton.setAttribute('aria-expanded',String(!this.browseEl.hidden));
      this.filterButton=iconLabel(acts,s.mode==='materials'?'选论文':'筛选','sliders-horizontal',()=>this.showFilters(!this.expanded));
      this.filterButton.setAttribute('aria-expanded',String(!!this.expanded));
      rgBtn(acts,'让所有节点入镜',()=>this.fit(false),'scan');
    }
    rgBtn(acts,'返回论文清单',()=>this.plugin.openList(s.project),'list');
    if(s.mode==='raw'){this.live.textContent='Obsidian 原生关系图谱';this.stopBrowse(false);this.adapt();return;}
    const menus=this.menus=rgEl(bar,'div','rg-filters rg-glass');
    menus.hidden=!this.expanded;
    const picker=(label,key,pairs)=>{
      const wrap=rgEl(menus,'label','rg-field');
      rgEl(wrap,'span','',label);
      const el=rgEl(wrap,'select','rg-choose');
      el.setAttribute('aria-label',label);
      for(const [value,name] of pairs)rgEl(el,'option','',name).value=value;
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
      picker('所属论文','paper',m.papers.map(p=>[p.path,rgLabel(p)]));
    }else{
      picker('研究项目','project',[['','全库'],...m.projects.map(p=>[p.project_id,p.name])]);
      if(s.mode==='papers'){
        picker('论文关系','edge',[['both','全部关系'],['reading','接读顺序'],['method','方法对照']]);
        picker('研究主线','route',[['','全部路线'],...m.routes.map(o=>[o.route_id,o.name])]);
        if(!s.project||s.project==='Visual-Agent')picker('问题路径','story',[['','全部路径'],...rgStory.map((name,i)=>[i,name])]);
      }
      if(s.project)picker('跨项目范围','depth',[[0,'仅本项目'],[1,'外部一层'],[2,'外部两层']]);
    }
    rgBtn(menus,'收起筛选',()=>{this.showFilters(false);this.filterButton?.focus();},'chevron-up');
    const chips=rgEl(bar,'div','rg-scopes');
    const chip=(t,opts)=>{
      const b=rgBtn(chips,'清除'+t,()=>this.choose(opts),'x');
      b.classList.add('rg-chip');b.prepend(b.ownerDocument.createTextNode(t));
    };
    if(s.mode==='materials')rgEl(chips,'span','rg-owner',rgLabel(m.byPath.get(s.paper)||{name:'选择论文',path:''}));
    else {
      if(s.project)chip(m.projects.find(p=>p.project_id===s.project)?.name||s.project,{project:'',subset:null});
      if(s.mode==='papers'){
        if(s.focus)chip('直接关联 · '+rgLabel(m.byPath.get(s.focus)),{focus:''});
        if(s.subset)chip('清单选取 '+s.subset.length+' 篇',{subset:null});
        if(s.route)chip(m.routes.find(p=>p.route_id===s.route)?.name||s.route,{route:''});
        if(s.edge!=='both')chip(s.edge==='reading'?'接读顺序':'方法对照',{edge:'both'});
        if(s.story!=='')chip(rgStory[+s.story],{story:''});
      }
    }
    this.adapt();
  }
  showFilters(open){
    if(open)this.stopBrowse(false);
    this.expanded=!!open;this.menus.hidden=!open;
    if(open&&this.root.classList.contains('rg-compact'))this.menus.querySelector('select')?.focus({preventScroll:true});
    this.filterButton?.setAttribute('aria-expanded',String(!!open));
    this.signature='';this.wake();
  }
  drawLegend(){
    const l=this.legend,s=this.s,m=this.model;
    const prev=l.contains(l.ownerDocument.activeElement)?this.focusKey():null;
    const ids=[...this.ids],count=ids.length;
    const n=ids.filter(id=>this.chosen.external.has(id)).length;
    const read=ids.filter(id=>m.byPath.get(id)?.read===true).length;
    const msg=count?(count+(s.mode==='papers'?' 篇':' 个节点')+' · '+this.edges.length+' 条关系'):'无匹配节点，请检查筛选';
    l.replaceChildren();
    const body=rgEl(l,'div','rg-summary');rgEl(body,'strong','rg-count',msg);
    if(s.mode==='papers'){
      rgEl(body,'span','rg-check','✓ 已读 '+read);
      const names=new Set(ids.map(id=>rgTone(m.byPath.get(id))));
      const routes=rgEl(l,'div','rg-keys');
      for(const o of m.routes)if(names.has(o.route_id)){
        const b=rgBtn(routes,o.name,()=>this.choose({route:s.route===o.route_id?'':o.route_id,story:''}));
        b.style.setProperty('--ink',this.color(o));b.classList.add('rg-route');
        b.dataset.focusKey='route:'+o.route_id;b.dataset.tone=o.route_id;b.setAttribute('aria-pressed',String(o.route_id===s.route));
        const cnt=ids.filter(id=>rgMany(m.byPath.get(id)?.routes).includes(o.route_id)).length;
        rgEl(b,'span','rg-num',cnt);
        b.setAttribute('aria-label',s.route===o.route_id?'恢复全部路线':'聚焦'+o.name+'，'+cnt+' 篇');
      }
      const rel=rgEl(l,'div','rg-rel');
      if(s.edge!=='method')rgEl(rel,'span','','→ 接读');
      if(s.edge!=='reading')rgEl(rel,'span','','◇ 对照');
      if(s.story!=='')rgEl(rel,'span','rg-check','➜ 路径');
    }
    if(n)rgEl(l,'span','','◌ 外部 '+n);
    const info=msg+(s.mode==='papers'?'，已读 '+read+' 篇':'');
    if(info!==this.live.textContent)this.live.textContent=info;
    if(prev)this.restoreKey(prev);
    if(!this.browseEl.hidden)this.searchNodes(true);
  }
  startNavigator(){
    this.live=rgEl(this.root,'span','rg-sr');this.live.setAttribute('role','status');
    const box=this.browseEl=rgEl(this.root,'section','rg-browse');
    box.hidden=true;box.setAttribute('aria-label','按名称或编号浏览可见节点');
    const bar=rgEl(box,'div','rg-searchbar');
    const field=this.query=rgEl(bar,'input','rg-query');
    field.type='search';field.autocomplete='off';field.spellcheck=false;
    field.placeholder='找论文、作者或编号';field.setAttribute('aria-label','搜索当前图层的节点');
    rgBtn(bar,'关闭节点浏览',()=>this.stopBrowse(true),'x');
    const ctrl=rgEl(box,'div','rg-steppers');
    this.navState=rgEl(ctrl,'span','rg-navcount');
    this.prevButton=rgBtn(ctrl,'上一个节点',()=>this.stepNode(-1),'chevron-up');
    this.nextButton=rgBtn(ctrl,'下一个节点',()=>this.stepNode(1),'chevron-down');
    this.detail=rgEl(box,'div','rg-detail');
    this.detail.tabIndex=0;this.detail.setAttribute('role','region');
    this.detail.setAttribute('aria-label','节点详情与关联论文');this.detail.setAttribute('aria-live','polite');this.detail.setAttribute('aria-atomic','true');
    const bottom=rgEl(box,'div','rg-bottom');
    this.openButton=rgBtn(bottom,'打开节点',()=>this.openNode());
    this.openButton.classList.add('rg-open');
    this.focusBtn=rgBtn(bottom,'只看直接关联',()=>{
      const id=this.pinned;if(!id)return;
      this.choose({focus:this.s.focus===id?'':id});
      (this.root.querySelector('.rg-chip[aria-label^="清除直接关联"]')||this.findButton)?.focus({preventScroll:true});
    });
    rgEl(bottom,'span','','↑ ↓ 浏览　Enter 打开');
    field.oninput=()=>this.searchNodes(false);
    field.onkeydown=e=>{
      if(e.isComposing||!['ArrowUp','ArrowDown','Enter'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      if(e.key==='Enter')this.openNode();else this.stepNode(e.key==='ArrowUp'?-1:1);
    };
    this.root.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&!e.isComposing){
        if(!box.hidden)this.stopBrowse(true);
        else if(this.expanded){this.showFilters(false);this.filterButton?.focus();}
        else return;
        e.stopPropagation();e.preventDefault();
      }else if(e.target.closest('input,select,button')&&!e.ctrlKey&&!e.metaKey)e.stopPropagation();
    });
  }
  browse(){
    if(!this.findButton||!this.ids)return;
    if(this.expanded)this.showFilters(false);
    this.findButton.setAttribute('aria-expanded','true');
    this.query.placeholder=this.s.mode==='papers'?'找论文、作者或编号':'输入节点名称';
    this.browseEl.hidden=false;this.query.value='';
    this.dismissed=this.shown?.path||null;
    this.query.focus({preventScroll:true});this.pinned=this.s.mode==='papers'?this.s.focus:null;this.searchNodes(!!this.pinned);
  }
  stopBrowse(restore=false){
    this.browseEl.hidden=true;this.pinned=null;this.hitList=null;
    this.findButton?.setAttribute('aria-expanded','false');
    if(restore)this.findButton?.focus({preventScroll:true});
    this.signature='';this.wake();
  }
  searchNodes(keep){
    const q=this.query.value.trim().toLowerCase();
    const active=keep&&this.pinned;
    this.hitList=[...this.ids].map(id=>this.model.byPath.get(id)).filter(o=>
      o&&[rgLabel(o),o.title,o.zh,o.authors,o.topic,o.file.name].join(' ').toLowerCase().includes(q));
    const scroll=this.detail.scrollTop, panel=this.browseEl.scrollTop;
    this.cursor=Math.max(0,this.hitList.findIndex(o=>o.path===active));this.stepNode(0);
    if(active&&this.pinned===active){this.detail.scrollTop=scroll;this.browseEl.scrollTop=panel;}
  }
  stepNode(delta){
    const all=this.hitList||[],count=all.length;
    this.cursor=count?(this.cursor+delta+count)%count:0;
    const o=all[this.cursor];
    this.pinned=o?.path||null;
    this.navState.textContent=count?(this.cursor+1)+' / '+count+' 个节点':'未找到节点';
    this.openButton.disabled=!count;
    this.focusBtn.hidden=this.s.mode!=='papers'||!count;
    this.focusBtn.textContent=o&&o.path===this.s.focus?'退出聚焦':'只看直接关联';
    this.focusBtn.setAttribute('aria-label',this.focusBtn.textContent);
    this.focusBtn.setAttribute('aria-description','仅在当前范围中显示所选论文和相邻论文');
    this.prevButton.disabled=this.nextButton.disabled=count<2;
    this.detail.replaceChildren();this.detail.scrollTop=0;
    this.browseEl.scrollTop=0;
    if(o)this.describe(this.detail,o,true);
    else rgEl(this.detail,'p','','当前图层没有匹配项。请换个关键词或检查筛选。');
    this.signature='';this.wake();
  }
  openNode(){
    const id=this.pinned;if(!id||!this.ids.has(id))return;
    this.stopBrowse(true);
    this.app.workspace.openLinkText(id,'',true);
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
    const c=this.box(this.chrome),panel=this.panel();
    const bottom=this.legend.offsetHeight+73;
    const pad=Math.min(h*.36,(c?.y||10)+(c?.h||0)+26);
    const dx=Math.max(1,x1-x0),dy=Math.max(1,y1-y0);
    // The core graph may live in a narrow split next to PDF++. Fit to the
    // larger useful rectangle that excludes the actual native settings pane.
    const area=(right,top,vy=h-bottom)=>{
      const margin=Math.min(150,right*.32);
      const k=Math.min(1.37,(right-margin)*d/dx,(vy-top)*d/dy);
      return {right,top,vy,k};
    };
    const slots=panel?[area(panel.x-4,pad),area(w,Math.max(pad,panel.y+panel.h+26))]:[area(w,pad)];
    let {k,right,top,vy}=slots.sort((a,b)=>b.k-a.k)[0];
    if(!Number.isFinite(k)||k<=0)return;
    k=Math.max(.12,k);
    r.targetScale=k;r.setScale(k);r.setPan((right*d-(x0+x1)*k)/2,((top+vy)*d-(y0+y1)*k)/2);
    r.changed();this.wake();
  }
  describe(box,record,full=false){
    const paper=record.kind==='paper',route=record.kind==='route';
    const color=this.color(record);
    const cap=rgEl(box,'div','rg-cap');
    const lines=this.model.routes.filter(o=>rgMany(record.routes).includes(o.route_id)).map(o=>o.name);
    const kind=paper?lines.join(' · ')||'论文':route?'研究主线':record.kind==='project'?'研究项目':'单篇资料';
    const badge=rgEl(cap,'strong','rg-tag',kind);badge.style.color=color;
    if(paper)rgEl(cap,'span','rg-status',record.read===true?'✓ 已读':'待读');
    const title=rgEl(box,'div','rg-title');
    if(paper&&record.number!=null)rgEl(title,'span','rg-no',String(record.number).padStart(2,'0'));
    rgEl(title,'strong','rg-name',rgLabel(record).replace(paper&&record.number!=null ? /^\d+\s+/u : /$^/,''));
    if(paper)rgEl(box,'div','rg-meta',[record.venue,record.topic].filter(Boolean).join('  ·  '));
    const line=(what,body)=>{
      if(!body)return;
      const p=rgEl(box,'div','rg-sum');if(what)rgEl(p,'b','',what);rgEl(p,'span','',body);
    };
    if(paper){
      if(record.method)line('方法',record.method);
      else line('题名',record.zh||record.title);
      line('创新',record.innovation);
      const rows=[[],[],[]];
      for(const e of this.edges){
        if(e.from!==record.path&&e.to!==record.path)continue;
        if(['reading','story'].includes(e.type))rows[e.to===record.path?0:1].push(e.to===record.path?e.from:e.to);
        else if(e.type==='method')rows[2].push(e.to===record.path?e.from:e.to);
      }
      if(rows.some(x=>x.length)){
        const zone=rgEl(box,'div','rg-paths');
        rows.forEach((ids,i)=>{
          if(!ids.length || (!full&&i===2&&rows[0].length+rows[1].length>0))return;
          const row=rgEl(zone,'div','rg-path');
          rgEl(row,'span','rg-label',['前序','接读','对照'][i]);
          const options=rgEl(row,'div','rg-linked');
          for(const id of ids.slice(0,full?ids.length:2)){
            const o=this.model.byPath.get(id);
            if(full){
              const b=rgBtn(options,rgLabel(o),()=>{
                this.query.value='';this.pinned=id;this.detail.scrollTop=0;this.browseEl.scrollTop=0;this.searchNodes(true);this.query.focus();
              });b.classList.add('rg-related');b.dataset.focusKey='related:'+id;
            }else rgEl(options,'span','',rgLabel(o));
          }
          if(!full&&ids.length>2)rgEl(options,'b','rg-extra','+'+(ids.length-2));
        });
      }
    }else{
      line('',record.question);line('',record.description||(!record.question?record.file.name:''));
      if(route){
        const list=this.model.papers.filter(p=>rgMany(p.routes).includes(record.route_id)&&(!this.s.project||rgMany(p.projects).includes(this.s.project)));
        rgEl(box,'div','rg-foot',list.filter(o=>o.read===true).length+' / '+list.length+' 已读  ·  单击打开路线');
      }
    }
  }
  preview(record,x,y,w,h,points){
    const box=this.tip;
    if(!record||!this.browseEl.hidden||this.expanded||this.dismissed===record.path){
      if(!record)this.dismissed=null;
      box.hidden=true;this.shown=null;return;
    }
    if(this.shown!==record||this.tipSize!==this.viewSize){
      this.tipSize=this.viewSize;
      box.classList.remove('rg-short','rg-hint');
      box.style.maxWidth='';
      box.replaceChildren();this.describe(box,record);
      rgEl(box,'div','rg-more','在「找节点」中查看详情');
      this.shown=record;box.hidden=false;
    }
    const panel=this.panel();
    const leftRoom=panel?panel.x-22:w-16;
    if(leftRoom>=230)box.style.maxWidth=leftRoom+'px';
    let bw=box.offsetWidth,bh=box.offsetHeight;
    const gap=Math.min(126,Math.max(54,rgLabel(record).length*4.6+12));
    const candidates=[];
    const avoid=[this.box(this.chrome),this.box(this.legend),panel].filter(Boolean);
    // Try the full abstract first, then a compact title and a keyboard hint.
    for(let level=0;level<3;level++){
      if(level===1&&!box.classList.contains('rg-hint'))box.classList.add('rg-short');
      if(level===2)box.classList.add('rg-hint');
      bw=box.offsetWidth;bh=box.offsetHeight;
      if(box.scrollHeight>box.clientHeight+1)continue;
    for(const ax of [x+gap,x-bw-gap,14,w-bw-14,x-bw/2]){
      for(const ay of [y-bh*.44,y-bh-34,y+55,12,(panel?.y||0)+(panel?.h||0)+9,(avoid[0]?.y||0)+(avoid[0]?.h||0)+9,h-bh-(this.legend.offsetHeight+28)]){
        const left=Math.max(8,Math.min(w-bw-8,ax)),top=Math.max(8,Math.min(h-bh-8,ay));
        const overlaps=(a,b,w0,h0)=>Math.max(0,Math.min(left+bw,a+w0)-Math.max(left,a))*Math.max(0,Math.min(top+bh,b+h0)-Math.max(top,b));
        let cost=Math.hypot(left+bw/2-x,top+bh/2-y)*.09;
        if(overlaps(x-gap,y-16,gap*2,64))cost+=110;
        if(overlaps(x-18,y-18,36,36))continue;
        if(avoid.some(z=>overlaps(z.x-3,z.y-3,z.w+6,z.h+6)))continue;
        const sparse=points.size<=9;
        for(const p of points.values()){
          const span=sparse?65:12;
          if(p.x>left-span&&p.x<left+bw+span&&p.y>top-33&&p.y<top+bh+8)cost+=sparse?100:7;
        }
        candidates.push({left,top,cost});
      }
    }
      if(candidates.length)break;
    }
    const best=candidates.sort((a,b)=>a.cost-b.cost)[0];
    if(!best){box.hidden=true;this.shown=null;return;}
    box.style.left=Math.round(best.left)+'px';box.style.top=Math.round(best.top)+'px';
  }

  declutter(points,hot,ctx){
    // Keep the native text object. At overview scale a number is preferable
    // to two overlapping titles. Hover or zoom restores the full label.
    if(this.s.mode!=='papers'){
      if(this.shorts.size){this.shorts.clear();this.refreshLabels();this.r.changed();}
      return;
    }
    const next=new Map(),m=this.model,r=this.r;
    const font=Math.min(30,Math.max(10,14*Math.sqrt(r.scale)));
    ctx.font=font+'px sans-serif';
    const rank=id=>(id===hot?-1e5:0)+(m.byPath.get(id)?.read===true?-1e4:0)+(m.byPath.get(id)?.number||1000);
    const all=[...points.keys()].sort((a,b)=>rank(a)-rank(b));
    // Only inspect nearby titles. This also runs while the native graph moves.
    const cells=new Map(), bins=(l,t,w,h,add=false)=>{
      for(let i=Math.floor(l/96);i<=Math.floor((l+w)/96);i++)
        for(let j=Math.floor(t/40);j<=Math.floor((t+h)/40);j++){
          const k=i+','+j, list=cells.get(k)||[];
          if(!add && list.some(b=>b.l<l+w&&b.r>l&&b.t<t+h&&b.b>t))return true;
          if(add){list.push({l,r:l+w,t,b:t+h});cells.set(k,list);}
        }
      return false;
    };
    for(const {x,y,radius:a} of points.values())bins(x-a,y-a,a*2,a*2,true);
    for(const id of all){
      const {x,y,radius}=points.get(id);
      const o=m.byPath.get(id),name=rgLabel(o);
      let hw=ctx.measureText(name).width/2+4;
      const mid=y+radius+font*.8;
      if(id!==hot&&id!==this.s.focus&&o.number!=null&&bins(x-hw,mid-font*.6,hw*2,font*1.2)){
        next.set(id,String(o.number).padStart(2,'0'));hw=font;
      }
      bins(x-hw,mid-font*.6,hw*2,font*1.2,true);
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
    const hot=r.dragNode||r.panning?null:this.pinned?{id:this.pinned}:r.getHighlightNode?.()||r.highlightNode;
    const layout=[r.panX,r.panY,r.scale,r.nodeScale,w,h,d,hot?.id,this.pinned,r.fNodeSizeMult,r.fShowArrow,r.dragNode?.id];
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
      ctx.strokeStyle=story?this.colors.visual:hot?(dark?'#F3F5F8':'#20242C'):(dark?'#BCC5D1':'#505967');
      ctx.globalAlpha=hot||story?1:.82;ctx.lineWidth=story||hot?2:1.35;
      const u=hot||story?5:3.4;
      ctx.beginPath();
      if(compare){ctx.moveTo(-u,0);ctx.lineTo(0,u*.75);ctx.lineTo(u,0);ctx.lineTo(0,-u*.75);ctx.closePath();}
      else {ctx.moveTo(-u,-u*.7);ctx.lineTo(0,0);ctx.lineTo(-u,u*.7);if(story){ctx.moveTo(-u*2,0);ctx.lineTo(0,0);}}
      ctx.stroke();ctx.restore();
    }
    for(const [id,{x,y,radius:r0}] of points){
      const o=this.model.byPath.get(id),lit=o.kind==='paper'&&o.read===true,ext=this.chosen.external.has(id);
      const tone=rgTone(o),active=this.pinned===id||(!this.pinned&&this.s.focus===id&&this.s.mode==='papers');
      const mark=['paper','route'].includes(o.kind)&&['agent','vlm'].includes(tone);
      if(!lit&&!ext&&!active&&!mark)continue;
      ctx.save();ctx.translate(x,y);ctx.strokeStyle=this.color(o);
      // A static, bounded yellow halo is decorative. The check and route
      // silhouette remain intact even when transparency is disabled.
      if(lit&&!this.solid.matches){
        const start=r0+1, stop=start+Math.min(17,Math.max(10,r0*1.45));
        const glow=ctx.createRadialGradient(0,0,start,0,0,stop);
        const tint=dark?'255,218,98':'255,187,18';
        for(const [offset,opacity] of [[0,.8],[.24,.53],[.58,.21],[1,0]])
          glow.addColorStop(offset,'rgba('+tint+','+opacity+')');
        ctx.save();ctx.fillStyle=glow;
        if(hot&&hot.id!==id)ctx.globalAlpha=.55;
        ctx.beginPath();ctx.arc(0,0,stop,0,2*Math.PI);ctx.fill();ctx.restore();
      }
      if(active){
        ctx.save();ctx.strokeStyle=dark?'#f3f5f8':'#20242c';ctx.lineWidth=2;
        ctx.beginPath();ctx.arc(0,0,r0+8,0,2*Math.PI);ctx.stroke();ctx.restore();
      }
      if(mark&&r0>2.2&&!lit){
        const u=Math.min(4,r0*.43);
        ctx.save();ctx.fillStyle=dark?'#202124':'#fff';
        if(tone==='vlm')ctx.rotate(Math.PI/4);
        ctx.fillRect(-u,-u,2*u,2*u);ctx.restore();
      }
      if(lit){
        ctx.fillStyle=this.color(o);ctx.beginPath();ctx.arc(0,0,Math.max(r0-0.2,2),0,2*Math.PI);ctx.fill();
        ctx.lineWidth=2;ctx.beginPath();
        if(mark){
          ctx.save();if(tone==='vlm')ctx.rotate(Math.PI/4);
          const size=r0+3;ctx.rect(-size,-size,2*size,2*size);ctx.restore();
        }else ctx.arc(0,0,r0+3,0,Math.PI*2);
        ctx.stroke();
        ctx.strokeStyle=dark?'#0b2b25':'#fff';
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
    this.win.clearTimeout(this.reflowTask);this.win.clearTimeout(this.fitLater);this.stop?.abort();this.resize?.disconnect();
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
    this.addCommand({id:'browse-graph-nodes',name:'浏览关系图谱节点',callback:async()=>{
      const ws=this.app.workspace;
      let graph=this.adapters.get(ws.activeLeaf?.view);
      if(!graph||graph.s.mode==='raw'){
        await this.openResearch({mode:'papers'});graph=this.adapters.get(ws.activeLeaf?.view);
      }
      graph?.browse();
    }});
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
