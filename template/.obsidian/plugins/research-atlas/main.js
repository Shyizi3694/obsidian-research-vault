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
    const record = atlasDisplay(front, file, byPath.size + 1);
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

// The card owns identity, relationships, links, and progress. These strings are
// a read-only projection for Atlas. Never rewrite the file or a native label.
const atlasTracks = new Map([
  ['visual', ['Visual Agents', 'When should an agent look closer, recall an event or respond?',
    'Follow visual search into long video memory, anomaly detection and streaming. Check what evidence was available at decision time.']],
  ['agent', ['General Agents', 'How can agents plan, act on feedback and reuse experience?',
    'Compare action and observation loops, reflection, planning, tool use and long-term memory.']],
  ['vlm', ['Vision-Language Models', 'How can visual representations support language, retrieval and reasoning?',
    'Compare image–text alignment, query tokens and video compression. Look for tradeoffs between spatial detail, temporal context and cost.']]
]);
function atlasText(value) {
  const s = Array.isArray(value) ? value.join(', ') : typeof value==='string' ? value.trim() : '';
  return /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u.test(s) ? '' : s;
}
function atlasTrackName(routes,id) {
  return routes.find(o=>o.route_id===id)?.name || atlasTracks.get(id)?.[0] || atlasText(id) || 'Unassigned';
}
// A numeric YAML scalar can drop the final zeros of a modern arXiv ID.
// Match the installer's string normalization without converting IDs to floats.
function atlasKey(value) {
  const raw=String(value??'').trim();
  const match=/^(\d{4})\.(\d{1,5})(?:v\d+)?$/.exec(raw);
  if (!match) return raw;
  const [,date,seq]=match, month=Number(date.slice(2));
  return date+'.'+(date>='1501' && month>=1 && month<=12 ? seq.padEnd(5,'0') : seq);
}
function atlasDisplay(front, file, ordinal) {
  const base = file.basename || file.path.split('/').pop().replace(/\.md$/i,'');
  const original = front.name || base;
  const record = {...front,file,path:file.path};
  const {kind,route_id:id}=front;
  const track = kind==='route' && atlasTracks.get(id);
  const project = kind==='project' && front.project_id==='Visual-Agent';
  const paper = kind==='paper';
  const local = key => atlasText(front[key+'_en']) || atlasText(front[key]);
  const key=paper && atlasKey(front.paper_id);
  const book = key && typeof ATLAS_PAPERS!=='undefined' &&
    Object.prototype.hasOwnProperty.call(ATLAS_PAPERS,key) ? ATLAS_PAPERS[key] : {};
  // Keep the original strings searchable even when the display language differs.
  record.searchText=[base,original,front.aliases,front.title,front.zh,front.topic,front.authors,
    front.method,front.innovation,front.summary,front.venue].filter(Boolean).join(' ');
  const kindName = paper?'Paper':kind==='route'?'Track':kind==='project'?'Project':
    kind==='note'||file.path.startsWith('Notes/')?'Note':'File';
  const suffix = /^\d+$/.test(String(front.number)) ? String(front.number).padStart(2,'0') : String(ordinal);
  record.name=atlasText(front.name_en) || track?.[0] || book.name || atlasText(original) ||
    atlasText(front.title_en) || atlasText(front.title) || kindName+' '+suffix;
  if (paper) {
    for (const k of ['authors','title','venue','topic','method','innovation'])
      record[k]=local(k)||book[k]||'';
    const method = local('method');
    record.summary=local('summary')||method||book.summary||record.method||'';
    record.blurb=[record.summary,record.topic,record.title].find(s=>s && s.toLowerCase()!==record.name.toLowerCase())||'';
  } else {
    record.title=local('title');
    record.question=local('question') || track?.[1] || '';
    record.description=local('description') || track?.[2] || (project ?
      'From active perception to long video memory, study how agents observe, retrieve evidence and respond in time.' : '');
  }
  return record;
}

// Native graph is the only graph surface. These Markdown blocks are reading lists.
function installResearchList(plugin) {
  const app = plugin.app;
  const paths = [
    ['Unattended Luggage', [2, 17, 22, 28, 27, 34]],
    ['Object Movement', [5, 7, 11, 15, 19, 26]],
    ['Anomaly Alerts', [3, 21, 25, 29, 4, 23, 31, 34]],
    ['Memory Budget', [16, 14, 20, 22, 18, 30, 33]],
    ['Online Evaluation', [4, 23, 27, 31, 33, 34]]
  ];
  const many = x => Array.isArray(x) ? x : x == null || x === '' ? [] : [x];
  const countText = n => n + (n===1 ? ' paper' : ' papers');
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
  function picker(n,key,label,value,options,change,segmented=false) {
    const el = atlasPicker(n,{label,value,options,change,segmented});
    el.dataset.rlKey = key;
    el.classList.add('rl-pick');
    return el;
  }
  function openDoc(link, source) {
    if (!link) return;
    app.workspace.openLinkText(pathOf(link), source, true);
  }
  function graph(n, context, label = 'Graph') {
    return button(n, 'rl-graph', 'graph', label, async () => {
      try { await plugin.openResearch(context()); }
      catch (error) { new Notice('Enable the Graph view core plugin and try again.'); }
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
      new Notice('Could not save progress. Check that the paper note is writable.');
    }
    changes();
  }
  function checkbox(n, p, label = false) {
    const holder = add(n, 'label', 'rl-check' + (label ? ' rl-with-label' : ''));
    const c = widget(add(holder, 'input', 'rl-tick'), 'read:' + p.path, 'Mark ' + text(p) + ' as read');
    c.type = 'checkbox';
    c.checked = read(p);
    c.disabled = !!pending.get(p.path) && !pending.get(p.path).done;
    c.onchange = () => {
      if (pending.get(p.path)?.done) {
        clearTimeout(pending.get(p.path).timer);
        pending.delete(p.path);
      }
      if (pending.has(p.path)) { c.checked = read(p); return; }
      c.classList.add('rl-bounce');
      c.onanimationend = () => c.classList.remove('rl-bounce');
      mark(p, c.checked);
    };
    if (label) span(holder, '', 'Read');
  }

  let serial = 0;
  class ResearchList extends MarkdownRenderChild {
    constructor(host, source, mode) {
      super(host);
      this.source = source;
      this.mode = mode;
      this.uid = 'rl-' + (++serial);
      this.filtersOpen = false;
      this.state = { query:'', status:'', route:'', project:'', story:'', sort:'' };
    }
    onload() {
      mounted.add(this);
      const root = this.containerEl, doc = root.ownerDocument, win = doc.defaultView;
      this.listeners = new win.AbortController();
      const opts = {signal:this.listeners.signal,capture:true};
      const outside = e => {
        if (this.tip && !this.tip.el.contains(e.target) && !this.tip.anchor.contains(e.target)) this.hidePreview();
        if (this.filtersOpen && !this.details?.contains(e.target) && !this.toggle?.contains(e.target) &&
            !e.target?.closest?.('.ax-menu')) this.closeFilters();
      };
      doc.addEventListener('pointerdown',outside,opts);
      doc.addEventListener('focusin',outside,opts);
      doc.addEventListener('atlas-dismiss',() => this.hidePreview(),opts);
      doc.addEventListener('keydown',e => {
        if (e.key!=='Escape' || e.isComposing || (!this.tip && !this.waiting)) return;
        const tip = this.tip;
        this.blocked = tip?.anchor || this.waiting;
        this.hidePreview(tip?.keyboard);
        if (tip) {e.stopPropagation();e.preventDefault();}
      },opts);
      const move = e => {
        if (e.target!==win && e.target!==doc && !e.target?.contains?.(root)) return;
        this.hidePreview();
        if (this.filtersOpen) this.positionFilters();
      };
      win.addEventListener('scroll',move,{...opts,passive:true});
      win.addEventListener('resize',move,opts);
      win.addEventListener('blur',()=>{this.hidePreview();this.closeFilters();},{signal:opts.signal});
      this.resize = new win.ResizeObserver(() => {
        if (!root.getClientRects().length) { this.closeFilters(); this.hidePreview(); return; }
        if (this.filtersOpen) this.positionFilters();
        if (this.tip && this.tip.anchor.offsetWidth!==this.tip.width) this.hidePreview();
      });
      this.resize.observe(root);
      this.containerEl.classList.add('rl-root');
      this.containerEl.lang = 'en';
      this.containerEl.classList.toggle('rl-index', this.mode !== 'materials');
      this.render();
      app.workspace.onLayoutReady(() => this.schedule());
    }
    onunload() {
      clearTimeout(this.timer);
      this.listeners.abort();
      this.resize.disconnect();
      this.menuWaiter?.disconnect();
      this.hidePreview();
      this.closeFilters();
      mounted.delete(this);
      this.containerEl.replaceChildren();
    }
    schedule() {
      if (!mounted.has(this)) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        if (this.composing) { this.deferred = true; return; }
        // A metadata notification can arrive while the user is choosing an
        // option. Keep the trigger (and thus its portaled menu) until close.
        const selector = '.ax-picker[aria-expanded="true"]';
        const open = this.details?.querySelector(selector) || this.containerEl.querySelector(selector);
        if (!open) { this.render(); return; }
        this.menuWaiter?.disconnect();
        this.menuWaiter = new open.ownerDocument.defaultView.MutationObserver(() => {
          if (open.getAttribute('aria-expanded') === 'true') return;
          this.menuWaiter.disconnect();
          this.schedule();
        });
        this.menuWaiter.observe(open,{attributes:true,attributeFilter:['aria-expanded']});
      }, 105);
    }
    render() {
      const root = this.containerEl, doc = root.ownerDocument;
      const reopen = this.filtersOpen;
      const panelFocus = this.details?.contains(doc.activeElement) ? doc.activeElement.closest('[data-rl-key]')?.dataset.rlKey : this.filterKey;
      const keyboardPreview = this.tip?.keyboard ? this.tip.anchor : null;
      this.closeFilters();
      this.hidePreview();
      const previous = root.contains(doc.activeElement) ? doc.activeElement : keyboardPreview;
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
                'Show Materials in Graph');
        }
      } else this.dashboard();
      if (oldKey) {
        let dest = Array.from(root.querySelectorAll('[data-rl-key]')).find(n => n.dataset.rlKey === oldKey);
        if (!dest && oldIndex != null) {
          const remaining = root.querySelectorAll('.rl-item .rl-tick');
          dest = remaining[Math.min(+oldIndex, remaining.length - 1)] || this.toggle || this.search;
        }
        dest?.focus({preventScroll:true});
        if (dest && oldKey === 'search') dest.setSelectionRange(previous.selectionStart, previous.selectionEnd);
      }
      if (pane && scroll) pane.scrollTop = scroll;
      if (reopen) this.openFilters(panelFocus,true);
    }
    // The overlay belongs to this window. Keep it out of the scrollable Markdown
    // block so neither opening it nor reading a long abstract moves the list.
    portal(cls) {
      const doc = this.containerEl.ownerDocument;
      const el = box(doc.body, 'rl-root rl-portal ' + cls);
      el.lang = 'en';
      el.style.fontSize = doc.defaultView.getComputedStyle(this.containerEl).fontSize;
      return el;
    }
    cancelHover() {
      clearTimeout(this.hoverTimer);
      this.waiting = null;
    }
    hidePreview(restore = false, keepQueue = false) {
      if (!keepQueue) this.cancelHover();
      clearTimeout(this.leaveTimer);
      const tip = this.tip;
      if (!tip) return;
      this.tip = null;
      tip.anchor.removeAttribute('aria-describedby');
      tip.anchor.classList.remove('is-previewing');
      tip.el.remove();
      if (restore && tip.anchor.isConnected) tip.anchor.focus({preventScroll:true});
    }
    leavePreview() {
      this.cancelHover();
      if (!this.tip || this.tip.keyboard) return;
      clearTimeout(this.leaveTimer);
      this.leaveTimer = setTimeout(() => this.hidePreview(false,true),180);
    }
    bindPaper(anchor,p) {
      const doc = anchor.ownerDocument;
      // Obsidian shows aria-label as a second, competing mouse tooltip.
      // Keep the full accessible action name via a referenced hidden label.
      const label = span(anchor,'rl-action-name',anchor.getAttribute('aria-label'));
      label.hidden = true;
      label.id = this.uid + '-action-' + (++serial);
      anchor.setAttribute('aria-labelledby',label.id);
      anchor.removeAttribute('aria-label');
      anchor.setAttribute('aria-haspopup','dialog');
      anchor.setAttribute('aria-keyshortcuts','Space Enter');
      anchor.onclick = () => this.openPaper(anchor,p);
      anchor.onpointermove = e => {
        if (e.buttons || e.pointerType === 'touch' || this.blocked === anchor ||
            this.filtersOpen || this.tip?.keyboard || doc.querySelector('.ax-reader,.ax-menu')) return;
        if (this.tip?.anchor === anchor) { clearTimeout(this.leaveTimer); return; }
        if (this.waiting === anchor && Math.hypot(this.x - e.clientX,this.y - e.clientY) < 5) return;
        this.cancelHover();
        this.waiting = anchor;
        this.x = e.clientX; this.y = e.clientY;
        this.hoverTimer = setTimeout(() => {
          this.waiting = null;
          if (anchor.isConnected && anchor.contains(doc.elementFromPoint(this.x,this.y)) && !this.filtersOpen &&
              !doc.querySelector('.ax-reader,.ax-menu')) this.showPreview(anchor,p,false);
        },300);
      };
      anchor.onpointerleave = () => {
        if (this.blocked === anchor) this.blocked = null;
        if (this.waiting === anchor) this.leavePreview();
        if (this.tip?.anchor === anchor) this.leavePreview();
      };
      anchor.onkeydown = e => {
        if (e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
        if (e.key === 'Enter' && e.repeat) e.preventDefault();
        if (e.key !== ' ') return;
        e.preventDefault(); e.stopPropagation();
        if (e.repeat) return;
        if (this.tip?.anchor === anchor && this.tip.keyboard) this.hidePreview(true);
        else this.showPreview(anchor,p,true);
      };
    }
    openPaper(anchor,p) {
      this.hidePreview();
      this.closeFilters();
      this.blocked = anchor;
      const key = anchor.dataset.rlKey, doc = anchor.ownerDocument;
      const fallback = () => {
        this.blocked = anchor.contains(doc.elementFromPoint(this.x||0,this.y||0)) ? anchor : null;
        if (!anchor.isConnected && this.containerEl.isConnected) {
          const same = Array.from(this.containerEl.querySelectorAll('[data-rl-key]')).find(n=>n.dataset.rlKey===key);
          (same || this.search)?.focus({preventScroll:true});
        }
      };
      atlasRead(plugin,p,anchor,{onCancel:fallback});
    }
    showPreview(anchor,p,keyboard) {
      const doc = anchor.ownerDocument, win = doc.defaultView;
      doc.dispatchEvent(new win.CustomEvent('atlas-dismiss'));
      this.hidePreview();
      const route = many(p.routes)[0];
      const routeName = many(p.routes).map(id=>atlasTrackName(this.model.routes,id)).join(' · ') || 'Unassigned';
      const el = this.portal('rl-preview ' + tone(route));
      this.tip = {anchor, el, keyboard, width:anchor.offsetWidth};
      el.id = this.uid + '-preview';
      el.setAttribute('role',keyboard?'region':'tooltip');
      el.setAttribute('aria-labelledby',el.id + '-heading');
      el.tabIndex = -1;
      anchor.classList.add('is-previewing');
      anchor.setAttribute('aria-describedby',el.id);
      const header = box(el,'rl-tip-head');
      const tag = [routeName,p.topic].filter(Boolean).join(' / ');
      if (tag) span(header,'rl-route',tag);
      span(header,'rl-tip-status',read(p)?'✓ Read':'Unread');
      box(el,'rl-tip-title',[p.number != null && number(p),this.short(p)].filter(Boolean).join('  ')).id = el.id + '-heading';
      if (p.title && p.title!==this.short(p)) box(el,'rl-full-title',p.title);
      const by = [many(p.authors).join(', '),p.venue].filter(Boolean).join(' · ');
      if (by) box(el,'rl-tip-author',by);
      const fields = [['Method',p.method || p.summary],['Contribution',p.innovation]].filter(([,v])=>v);
      if (fields.length) {
        const summary = box(el,'rl-brief');
        for (const [name,v] of fields) { span(summary,'rl-term',name);span(summary,'',v); }
      }
      if (!p.method && !p.summary) box(el,'rl-pending','No English summary yet.');
      const previous = [], next = [], compared = [];
      for (const edge of ['reading','method']) {
        for (const {from,to} of this.model.select({edge,project:this.project,depth:1}).edges) {
          if (from !== p.path && to !== p.path) continue;
          const other = this.model.byPath.get(from === p.path ? to : from);
          if (!other) continue;
          const group = edge === 'method' ? compared : from === p.path ? next : previous;
          group.push(this.short(other));
        }
      }
      const links = [['Previous',previous],['Up Next',next],['Compare',compared]].filter(([,v])=>v.length);
      if (links.length) {
        const notes = box(el,'rl-relations');
        for (const [key,items] of links) {
          const excerpt = keyboard ? items : items.slice(0,2);
          span(notes,'rl-term',key);
          span(notes,'',excerpt.join(' · ') + (items.length>excerpt.length ? '  +' + (items.length-excerpt.length) : ''));
        }
      }
      el.onpointerenter = () => { clearTimeout(this.leaveTimer); this.cancelHover(); };
      el.onpointerleave = () => this.leavePreview();
      el.onkeydown = e => {
        if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
        if ([' ','Tab','Enter'].includes(e.key)) {
          e.preventDefault(); e.stopPropagation();
          if (e.repeat) return;
          if (e.key === 'Enter') this.openPaper(anchor,p);
          else this.hidePreview(true);
        }
      };
      const bounds = anchor.getBoundingClientRect();
      const tools = this.tools.getBoundingClientRect();
      const pane = this.containerEl.closest('.markdown-preview-view')?.getBoundingClientRect();
      const left = Math.max(10,(pane?.left||0)+8), right = Math.min(win.innerWidth-10,(pane?.right||win.innerWidth)-8);
      const paneTop = Math.max(10,(pane?.top||0)+8);
      const top = Math.max(paneTop,tools.bottom<=bounds.top+1 ? tools.bottom+5 : 0);
      const bottom = Math.min(win.innerHeight-10,(pane?.bottom||win.innerHeight)-8);
      const gap = 7, below = bottom - bounds.bottom - gap;
      let above = bounds.top - gap - top;
      // First leave the search toolbar visible. When that would cut off
      // the abstract, borrow the space above it or use the wider side.
      const need = el.scrollHeight + 3;
      if (!keyboard && Math.max(above,below)<need) above = bounds.top - gap - paneTop;
      const up = above > below, room = Math.max(above,below);
      let x,y;
      const roomNeeded = keyboard
        ? Math.min(win.innerHeight-32,el.scrollHeight)
        : Math.min(240,parseFloat(el.style.fontSize)*8);
      const west = this.x-left-gap, east = right-this.x-gap;
      const beside = !keyboard && room<need && bottom-paneTop>room &&
        Math.max(west,east)>=el.offsetWidth;
      if (beside) {
        el.style.maxHeight = (bottom-paneTop) + 'px';
        x = west>east ? this.x-el.offsetWidth-gap : this.x+gap;
        y = Math.min(bottom-el.offsetHeight,Math.max(paneTop,this.y-el.offsetHeight*.41));
      } else if (room >= roomNeeded && right - left >= 210) {
        el.style.maxWidth = (right-left) + 'px';
        el.style.maxHeight = room + 'px';
        const aim = keyboard ? bounds.left : this.x - el.offsetWidth * .36;
        x = Math.max(left,Math.min(aim,right-el.offsetWidth));
        y = up ? bounds.top - gap - el.offsetHeight : bounds.bottom + gap;
      } else if (keyboard) {
        el.style.maxHeight = (win.innerHeight-20) + 'px';
        x = (win.innerWidth-el.offsetWidth)/2;
        y = (win.innerHeight-el.offsetHeight)/2;
      } else {this.hidePreview();return;}
      el.style.left = Math.round(x) + 'px';
      el.style.top = Math.round(y) + 'px';
      el.style.transformOrigin = (keyboard ? 'center' : Math.max(0,Math.min(el.offsetWidth,this.x-x)) + 'px') + (up ? ' bottom' : ' top');
      if (keyboard) el.focus({preventScroll:true});
    }
    closeFilters(restore = false) {
      if (!this.filtersOpen) return;
      this.filtersOpen = false;
      this.details?.remove();
      this.details = null;
      this.matchCount = null;
      this.toggle?.setAttribute('aria-expanded','false');
      if (restore) this.toggle?.focus({preventScroll:true});
    }
    positionFilters() {
      const el = this.details;
      if (!el) return;
      const win = el.ownerDocument.defaultView;
      const a = this.toggle.getBoundingClientRect(), t = this.tools.getBoundingClientRect();
      const pane = this.containerEl.closest('.markdown-preview-view')?.getBoundingClientRect();
      const left = Math.max(8,(pane?.left||0)+8), right = Math.min(win.innerWidth-8,(pane?.right||win.innerWidth)-8);
      const top = Math.max(8,(pane?.top||0)+8), bottom = Math.min(win.innerHeight-8,(pane?.bottom||win.innerHeight)-8);
      const below = bottom-t.bottom-6, above = t.top-6-top;
      const floating = Math.max(above,below) < 180 || right-left < 200 || t.bottom < top || t.top > bottom;
      const up = !floating && above > below && below < el.scrollHeight;
      el.style.maxHeight = (floating ? win.innerHeight-20 : up ? above : below) + 'px';
      el.style.maxWidth = (floating ? win.innerWidth-20 : right-left) + 'px';
      const x = floating ? (win.innerWidth-el.offsetWidth)/2 : Math.min(right-el.offsetWidth,Math.max(left,t.right-el.offsetWidth));
      const y = floating ? (win.innerHeight-el.offsetHeight)/2 : up ? t.top-el.offsetHeight-6 : t.bottom+6;
      el.style.left = Math.round(x) + 'px';
      el.style.top = Math.round(y) + 'px';
      el.style.transformOrigin = Math.min(el.offsetWidth,Math.max(0,a.left+a.width/2-x))+'px '+(up ? 'bottom' : 'top');
      el.style.setProperty('--rl-shift',floating ? '0px' : (up ? 1 : -1) * (a.height/2 + 6) + 'px');
    }
    openFilters(focus = '', restoring = false) {
      const doc = this.containerEl.ownerDocument;
      const S = this.state, model = this.model;
      if (!restoring) doc.dispatchEvent(new doc.defaultView.CustomEvent('atlas-dismiss'));
      this.filtersOpen = true;
      this.toggle.setAttribute('aria-expanded','true');
      const details = this.details = this.portal('rl-options');
      details.id = this.uid + '-more';
      details.setAttribute('role','dialog');
      details.setAttribute('aria-label','Filter Papers');
      if (restoring) details.classList.add('rl-restored');
      const update = key => value => {
        this.filterKey = key;
        S[key] = value;
        if (key === 'project' && value && value !== 'Visual-Agent') S.story = '';
        if (key === 'story') S.sort = '';
        if (key === 'status') {
          this.updateFilters();
          this.rows();
        } else this.render();
        this.showStart();
        this.positionFilters();
      };
      const control = (key,name,items) => {
        const field = box(details,'rl-field rl-'+key);
        const label = span(field,'rl-field-name',name);
        if (key === 'status') this.matchCount = span(label,'rl-match',countText(this.visible.length));
        picker(field,key,name,S[key],items,update(key),key==='status');
      };
      control('status','Reading Status',[['','All'],['new','Unread'],['read','Read']]);
      if (!this.fixedProject && model.projects.length)
        control('project','Project',[['','All Projects'],...model.projects.map(p => [p.project_id,text(p)])]);
      if ((!this.project || this.project==='Visual-Agent') && this.group.some(p=>has(p,'projects','Visual-Agent')))
        control('story','Research Question',[['','All Questions'],...paths.map(([l],i)=>[String(i),l])]);
      control('sort','Sort by',[['',S.story?'Question Order':'Recommended'],['latest','Newest First'],['oldest','Oldest First'],['name','Name']]);
      const footer=box(details,'rl-footer');
      button(footer,'rl-clear','clear','Reset Filters',()=>{
        for (const k of Object.keys(S)) S[k]='';
        this.render();
        this.showStart();
        this.positionFilters();
      });
      button(footer,'rl-done','done','Done',()=>this.closeFilters(true));
      details.onkeydown = e => {
        if (e.isComposing || e.defaultPrevented || doc.querySelector('.ax-menu')) return;
        if (e.key==='Escape') {
          e.preventDefault();e.stopPropagation();this.closeFilters(true);
        } else if (e.key==='Tab') {
          const buttons = Array.from(details.querySelectorAll('button:not(:disabled),[tabindex="0"]')).filter(n=>n.tabIndex>=0);
          const next = buttons[e.shiftKey ? buttons.length-1 : 0];
          if (doc.activeElement===buttons[e.shiftKey ? 0 : buttons.length-1]) {
            e.preventDefault();next?.focus();
          }
        }
      };
      this.positionFilters();
      const target = Array.from(details.querySelectorAll('[data-rl-key]')).find(n=>n.dataset.rlKey===focus);
      const dest = target?.querySelector('[aria-checked=true]') || target || details.querySelector('[aria-checked=true],button');
      dest?.focus();
    }
    updateFilters() {
      const S = this.state;
      const n = [S.status,S.sort,S.project,S.story].filter(Boolean).length;
      const label = 'Filters' + (n ? ' · '+n : '');
      this.toggle.querySelector('.rl-label').textContent = label;
      this.toggle.setAttribute('aria-label',label);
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
        button(heading, 'rl-back', 'home', 'Library', () => openDoc('Home/Index',this.source), 'chevron-left');
      const title = routePage ? 'Track Papers' : this.fixedProject ? cur.name || project : 'Research Library';
      const h = box(heading, 'rl-title', title);
      h.setAttribute('role', 'heading');
      h.setAttribute('aria-level', routePage ? '2' : '1');
      const group = model.papers.filter(p => has(p,'projects',project) && has(p,'routes',this.fixedRoute));
      const plan = model.projects.find(p => p.project_id === project) || cur;
      const ranks = new Map(many(plan.order).map((x,i) => [md(x), i]));
      const rank = p => ranks.get(md(p.path)) ?? Infinity;
      group.sort((a,b) => rank(a)-rank(b) || orderNo(a)-orderNo(b) || text(a).localeCompare(text(b),'en'));
      this.group = group;
      const names = new Map();
      for (const p of model.papers) names.set(text(p),(names.get(text(p)) || 0)+1);
      this.short = p => {
        const name = text(p);
        if (names.get(name) === 1) return name;
        const who = String(many(p.authors)[0] || '').replace(/\s*(?:\u7b49|et al\.?)\s*$/i,'').trim().split(/\s+/).pop();
        return name + ' · ' + (who || number(p));
      };
      const done = group.filter(read).length;
      const meter = box(bar, 'rl-progress');
      const scope = project ? 'Project' : routePage ? 'Track' : 'Library';
      span(meter, 'rl-caption', scope + ' progress');
      span(meter, 'rl-ratio', done + ' / ' + group.length);
      const line = add(meter, 'progress', 'rl-line');
      line.max = group.length || 1;
      line.value = done;
      line.setAttribute('aria-label',scope + ' progress');
      line.setAttribute('aria-valuetext', done + ' of ' + countText(group.length) + ' read');
      this.next = box(root, 'rl-next');

      const tools = this.tools = box(root,'rl-tools');
      tools.setAttribute('role','search');
      tools.setAttribute('aria-label','Filter Papers');
      const main = box(tools, 'rl-filters');
      const lookup = box(main, 'rl-lookup');
      icon(lookup,'search');
      const input = this.search = widget(add(lookup,'input','rl-search'), 'search', 'Search papers, authors, methods, topics, or numbers');
      input.type = 'search';
      input.placeholder = 'Search papers, authors, or methods';
      input.value = S.query;
      input.addEventListener('compositionstart',() => { this.composing = true; });
      input.addEventListener('compositionend',() => {
        this.composing = false;
        input.oninput();
        if (this.deferred) { this.deferred = false; this.schedule(); }
      });
      input.oninput = e => {
        if (this.composing || e?.isComposing) return;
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
        picker(main, 'route', 'Track', S.route, [['','All Tracks'],...model.routes.map(p => [p.route_id,text(p)])],update('route'));
      else main.classList.add('is-fixed');
      const toggle = this.toggle = button(main,'rl-toggle','filters','Filters',
        () => this.filtersOpen ? this.closeFilters(true) : this.openFilters(),'sliders-horizontal');
      this.updateFilters();
      toggle.setAttribute('aria-expanded','false');
      toggle.setAttribute('aria-haspopup','dialog');
      toggle.setAttribute('aria-description', 'Filter by project, status or question, or change the sort order');
      toggle.setAttribute('aria-controls',this.uid + '-more');
      this.graphBtn = graph(main, () => {
        const opts = {mode:'papers', project, route:this.fixedRoute || S.route, story:S.story, paper:''};
        if (S.query.trim() || S.status) opts.subset = this.visible.map(p => p.path);
        return opts;
      });


      this.count = box(root, 'rl-count');
      this.list = box(root, 'rl-list');
      this.list.setAttribute('role','list');
      this.list.setAttribute('aria-labelledby',this.uid + '-count');
      this.list.onkeydown = e => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const row = e.target.closest('.rl-item');
        if (!row) return;
        if (e.isComposing) return;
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
      this.hidePreview();
      const S = this.state, selected = paths[S.story], seq = selected?.[1];
      const words = clean(S.query).split(/\s+/).filter(Boolean);
      const rows = this.group.filter(p => {
        if (!has(p,'routes',S.route)) return false;
        if (seq && (!has(p,'projects','Visual-Agent') || !seq.includes(Number(p.number)))) return false;
        if (S.status && read(p) !== (S.status === 'read')) return false;
        const haystack = clean([text(p),p.slug,p.authors,p.searchText,p.topic,p.summary,p.method,p.innovation,p.title,p.venue,p.paper_id,number(p),...many(p.routes).map(id=>atlasTrackName(this.model.routes,id))].join(' '));
        return words.every(w => haystack.includes(w));
      });
      if (seq) rows.sort((a,b) => seq.indexOf(+a.number) - seq.indexOf(+b.number));
      if (S.sort === 'name') rows.sort((a,b) => text(a).localeCompare(text(b),'en',{numeric:true}));
      else if (S.sort) {
        const sign = S.sort === 'latest' ? -1 : 1;
        rows.sort((a,b) => ((year(a) || sign*Infinity) - (year(b) || sign*Infinity))*sign);
      }
      this.visible = rows;
      if (this.matchCount && this.filtersOpen) this.matchCount.textContent = countText(rows.length);
      this.graphBtn.disabled = !rows.length;
      const scope = rows.length ? 'Show ' + countText(rows.length) + ' in Graph' : 'No papers to show';
      this.graphBtn.setAttribute('aria-label', scope);
      const routeFor = p => many(p.routes)[0];
      const next = rows.find(p => !read(p));
      this.next.replaceChildren();
      if (next) {
        const id = routeFor(next);
        const jump = button(this.next,'rl-continue ' + tone(id),'next','Continue Reading ' + this.short(next),
          null,null,true);
        this.bindPaper(jump,next);
        const words = span(jump,'rl-lead');
        const label = span(words,'rl-lead-label');
        span(label,'rl-lead-route',[selected?.[0],atlasTrackName(this.model.routes,id),next.topic].filter(Boolean).join('  /  '));
        span(words,'rl-lead-name','Continue Reading · ' + this.short(next));
        const brief = next.blurb;
        if (brief) span(words,'rl-lead-method',brief);
        const arrow = span(jump,'rl-open');
        icon(arrow,'arrow-right');
      } else if (rows.length) {
        const complete = box(this.next,'rl-finished');
        icon(complete,'circle-check');
        span(complete,'',rows.length === this.group.length ? 'All papers read' : 'All matching papers read');
      }
      this.count.replaceChildren();
      const descr = box(this.count,'rl-caption');
      descr.setAttribute('role','status');
      descr.setAttribute('aria-live','polite');
      const applied = [S.project && text(this.model.projects.find(p => p.project_id === S.project)),selected?.[0],
        S.status === 'read' ? 'Read' : S.status ? 'Unread' : '',
        ({latest:'Newest First',oldest:'Oldest First',name:'Name'})[S.sort]].filter(Boolean);
      const filtered = S.query.trim() || S.route || S.status || S.project || S.story;
      span(descr, 'rl-meta', (filtered ? 'Results' : 'Papers') + '  ·  ' + rows.length).id = this.uid + '-count';
      if (applied.length) span(descr,'rl-criteria',applied.join(' · '));
      const reset = () => {
        for (const k of Object.keys(S)) S[k] = '';
        this.render();
        this.search.focus({preventScroll:true});
        this.showStart();
      };
      if (Object.values(S).some(Boolean))
        button(this.count, 'rl-reset','reset','Clear Filters',reset);
      this.list.replaceChildren();
      if (!rows.length) {
        const empty = box(this.list,'rl-empty');
        icon(empty,this.group.length ? 'search-x' : 'book-open');
        box(empty,'rl-empty-title',this.group.length ? 'No matching papers' : 'No papers yet');
        if (this.group.length) box(empty,'','Try a different search or clear your filters.');
        else box(empty,'',this.fixedRoute ? 'Add this track to the routes field in a paper note.' : 'Add a paper to start tracking your reading.');
        return;
      }
      rows.forEach((p,i) => {
        const id = routeFor(p);
        const item = box(this.list, 'rl-item ' + tone(id) + (read(p) ? ' is-complete' : ''));
        item.setAttribute('role','listitem');
        item.dataset.index = i;
        checkbox(item,p);
        const name = this.short(p), method = p.blurb, track = atlasTrackName(this.model.routes,id);
        const jump = button(item,'rl-paper','paper:'+p.path,'Open ' + name,null,null,true);
        jump.setAttribute('aria-description',[track,method,'Space to preview. Enter to choose a version.'].filter(Boolean).join(' '));
        span(jump,'rl-name',name);
        if (method && name !== method) span(jump,'rl-method',method);
        span(jump,'rl-track',track);
        this.bindPaper(jump,p);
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

// One floating surface per Obsidian window. Only keep state while mounted.
const axSurfaces = new Map();
let axSerial=0;
function axChild(parent,tag,cls,txt){
  const el=parent.ownerDocument.createElement(tag);
  el.className=cls;
  if(tag==='button')el.type='button';
  if(txt!=null)el.textContent=txt;
  parent.appendChild(el);
  return el;
}
function axIcon(parent,id){
  const item=axChild(parent,'span','ax-icon');
  item.setAttribute('aria-hidden','true');
  setIcon(item,id);
}
function axStop(ev){ev.preventDefault();ev.stopImmediatePropagation();}
function axFocus(node){
  if(!node?.isConnected)return;
  node.focus({preventScroll:true});
  const panel=node.closest('.ax-panel');
  if(panel&&panel.scrollHeight>panel.clientHeight)node.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
}
function axStart(doc,type,owner){
  const win=doc.defaultView, old=axSurfaces.get(doc);
  if(old?.type==='reader' && !old.leaving)return;
  old?.dispose();
  doc.dispatchEvent(new win.CustomEvent('atlas-dismiss'));
  const ac=new win.AbortController();
  const layer=axChild(doc.body,type==='reader'?'dialog':'div','ax-'+type);
  layer.lang='en';
  const state={type,owner,layer,win,
    listen(el,key,fn,capture=false){el.addEventListener(key,fn,{capture,signal:ac.signal});},
    dispose(){
      if(state.disposed)return;
      state.disposed=true;
      ac.abort();
      state.cleanup?.();
      if(layer.open)layer.close();
      layer.remove();
      if(axSurfaces.get(doc)===state)axSurfaces.delete(doc);
    }
  };
  state.listen(win,'pagehide',()=>state.dispose());
  axSurfaces.set(doc,state);
  return state;
}
function atlasCleanup(plugin){
  for(const s of axSurfaces.values())if(!s.owner||s.owner===plugin)s.dispose();
}
function axSimple(doc){
  return doc.body.classList.contains('atlas-simple') || doc.defaultView.matchMedia(
    '(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)').matches;
}
function axMotion(el,rect,reverse=false){
  if(!el.animate || axSimple(el.ownerDocument))return;
  const r=el.getBoundingClientRect();
  const dx=rect?rect.left+rect.width/2-r.left-r.width/2:0;
  const dy=rect?rect.top+rect.height/2-r.top-r.height/2:8;
  const start='translate('+dx+'px,'+dy+'px) scale(.64,.46)';
  const frames=[{opacity:0,transform:start},{opacity:1,transform:'none'}];
  return el.animate(reverse?frames.reverse():frames,{
    duration:reverse?155:270,easing:reverse?'cubic-bezier(.35,0,.85,.45)':'cubic-bezier(.18,.88,.24,1.04)',fill:reverse?'both':'backwards'});
}
// Resolve only the linked version. Never silently select a namesake after a rename.
function axVersion(app,p,key){
  const ref=Array.isArray(p[key])?p[key][0]:p[key];
  const path=String(ref?.path||ref||'').trim().replace(/^!?\[\[/,'').split(/[|#\]]/)[0].trim();
  if(!path)return;
  const file=app.metadataCache.getFirstLinkpathDest(path,p.path);
  if(!file||!file.path.toLowerCase().endsWith('.pdf'))return;
  if(path.includes('/')&&!path.startsWith('.')&&file.path!==path&&file.path!==path+'.pdf')return;
  return file;
}
// Only the tiny, local PDF++ reference may need validation, never the PDF content.
async function axProxyCheck(app,file){
  if(!(file.stat?.size>0&&file.stat.size<300)||!file.path.startsWith('References/'))return;
  const link=(await app.vault.read(file)).trim();
  if(!link.startsWith('file:///'))throw Error();
  if(app.plugins?.enabledPlugins?.has && !app.plugins.enabledPlugins.has('pdf-plus'))return 'Enable PDF++ and try again, or open the paper note.';
  if(typeof require==='function'&&typeof process!=='undefined'&&process.versions?.node){
    const url=new URL(link);
    if(url.hostname||url.pathname.startsWith('//'))throw Error();
    const path=require('url').fileURLToPath(url);
    if(!/\.pdf$/i.test(path)||!(await require('fs').promises.stat(path)).isFile())throw Error();
  }
}
function atlasRead(plugin,p,anchor,options={}){
  const {app}=plugin;
  const doc=anchor?.ownerDocument||app.workspace.activeLeaf?.view?.containerEl?.ownerDocument||document;
  const origin=anchor||doc.activeElement;
  const bounds=options.rect||anchor?.getBoundingClientRect();
  const state=axStart(doc,'reader',plugin);
  if(!state)return false;
  const {layer,win}=state;
  const panel=axChild(layer,'div','ax-panel');
  const close=axChild(panel,'button','ax-close');
  close.setAttribute('aria-label','Cancel');axIcon(close,'x');
  const title=axChild(panel,'div','ax-title',p.name||p.file?.basename||p.title||p.path);
  title.id='ax-title-'+(++axSerial);layer.setAttribute('aria-labelledby',title.id);
  if(p.title && p.title!==p.name)axChild(panel,'div','ax-sub',p.title);
  const group=axChild(panel,'div','ax-languages');
  const fileButtons=[];
  let busy=false;
  for(const [key,name,empty] of [['pdf_zh','Chinese PDF','Chinese unavailable'],['pdf_en','Original PDF','Original unavailable']]){
    const file=axVersion(app,p,key);
    const item=axChild(group,'button','ax-version',file?name:empty);
    item.dataset.version=key;
    item.disabled=!file;
    item.onclick=()=>open(item,key,file?.path);
    fileButtons.push(item);
  }
  const card=axChild(panel,'button','ax-card','Paper Note');axIcon(card,'arrow-up-right');
  const msg=axChild(panel,'div','ax-error');msg.setAttribute('role','status');
  const enabled=()=>[...fileButtons,card,close].filter(b=>!b.disabled);
  function cancel(){
    if(busy||state.leaving)return;
    state.leaving=true;
    const finish=()=>{
      if(!layer.isConnected)return;
      state.dispose();axFocus(origin);options.onCancel?.();
    };
    const fx=axMotion(panel,bounds,true);
    if(fx){layer.classList.add('ax-leaving');fx.finished.then(finish,finish);}
    else finish();
  }
  async function open(button,key,expected){
    if(busy||state.leaving||button.disabled)return;
    busy=true;msg.textContent='';
    layer.setAttribute('aria-busy','true');
    try{
      const live=app.vault.getAbstractFileByPath?.(p.path);
      if(app.vault.getAbstractFileByPath && (!live||(p.file&&live!==p.file)))throw Error();
      let dest=p.path;
      if(key){
        const record=live && app.metadataCache.getFileCache?.(live)?.frontmatter;
        const file=axVersion(app,record?{...record,path:p.path}:p,key);
        if(!file||file.path!==expected)throw Error();
        const issue=await axProxyCheck(app,file);
        if(issue){msg.textContent=issue;return;}
        dest=file.path;
      }
      if(!layer.isConnected)return;
      await app.workspace.openLinkText(dest,p.path,true);
      plugin.lastPaper=p.path;
      state.dispose();
      options.onOpen?.(dest);
    }catch{
      msg.textContent=key?'Could not open this PDF. Check the link or open the paper note.':'The paper note moved or could not be opened. Go back and try again.';
      axFocus(button);
    }finally{busy=false;layer.removeAttribute('aria-busy');}
  }
  close.onclick=cancel;card.onclick=()=>open(card);
  layer.oncancel=e=>{axStop(e);cancel();};
  layer.onclick=e=>{if(e.target===layer)cancel();};
  state.listen(win,'keydown',e=>{
    if(e.isComposing)return;
    const keys=['Escape','ArrowLeft','ArrowRight','Tab','Enter',' '];
    if(!keys.includes(e.key))return;
    axStop(e);
    if(state.leaving||busy)return;
    const items=enabled(),cur=doc.activeElement;
    if(e.key==='Escape')return cancel();
    if(e.key==='Enter'||e.key===' '){if(!e.repeat&&items.includes(cur))cur.click();return;}
    if(e.key==='Tab')return axFocus(items[(items.indexOf(cur)+(e.shiftKey?-1:1)+items.length)%items.length]);
    const choices=fileButtons.filter(b=>!b.disabled);
    axFocus(choices[e.key==='ArrowLeft'?0:choices.length-1]||card);
  },true);
  enabled()[0].autofocus=true;
  layer.showModal();axFocus(enabled()[0]);
  axMotion(panel,bounds);
  return true;
}

function atlasPicker(parent,{label,value,options,change,segmented=false}){
  const doc=parent.ownerDocument, total=options.length;
  let idx=Math.max(0,options.findIndex(pair=>String(pair[0])===String(value)));
  const host=axChild(parent,segmented?'div':'button',segmented?'ax-segments':'ax-picker');
  host.setAttribute('aria-label',label);
  function select(next){
    if(idx===next||!options[next])return;
    idx=next;sync();change(options[next][0]);
  }
  const controls=[];
  let sync;
  if(segmented){
    host.setAttribute('role','radiogroup');
    host.tabIndex=-1;
    const thumb=axChild(host,'div','ax-thumb');thumb.setAttribute('aria-hidden','true');
    host.style.setProperty('--ax-count',String(Math.max(1,total)));
    options.forEach(([,name],i)=>{
      const b=axChild(host,'button','ax-segment',name);
      b.setAttribute('role','radio');
      b.onclick=()=>select(i);
      controls.push(b);
    });
    sync=()=>{
      host.style.setProperty('--ax-selected',idx);
      controls.forEach((b,i)=>{
        b.setAttribute('aria-checked',String(i===idx));b.tabIndex=i===idx?0:-1;
      });
    };
    host.onfocus=()=>axFocus(controls[idx]);
    host.onkeydown=e=>{
      const step={ArrowRight:1,ArrowLeft:-1,ArrowUp:-1,ArrowDown:1,Home:-idx,End:total-1-idx}[e.key];
      if(step==null||e.isComposing||!total)return;
      axStop(e);
      const n=(idx+step+total)%total;
      axFocus(controls[n]);select(n);
    };
  }else{
    const text=axChild(host,'span','ax-current');axIcon(host,'chevron-down');
    host.setAttribute('aria-haspopup','menu');host.setAttribute('aria-expanded','false');
    host.disabled=!total;
    sync=()=>{
      text.textContent=options[idx]?.[1]||'No options';
      host.setAttribute('aria-label',label+', '+text.textContent);host.title=text.textContent;
    };
    const show=()=>{
      if(host.disabled)return;
      if(host.getAttribute('aria-expanded')==='true')return axSurfaces.get(doc)?.dispose();
      const s=axStart(doc,'menu');
      if(!s)return;
      const {layer,win}=s;
      layer.id='ax-menu-'+(++axSerial);
      host.setAttribute('aria-controls',layer.id);host.setAttribute('aria-expanded','true');
      layer.setAttribute('role','menu');layer.setAttribute('aria-label',label);
      let cursor=idx;
      const items=options.map(([,name],i)=>{
        const b=axChild(layer,'button','ax-option');
        b.setAttribute('role','menuitemradio');b.setAttribute('aria-checked',String(i===idx));
        b.tabIndex=-1;axIcon(b,'check');axChild(b,'span','',name);
        b.onclick=()=>{s.dispose();axFocus(host);select(i);};
        return b;
      });
      function move(i){
        cursor=(i+total)%total;
        const b=items[cursor];axFocus(b);b.scrollIntoView({block:'nearest'});
      }
      const r=host.getBoundingClientRect();
      const margin=10;
      layer.style.minWidth=Math.min(win.innerWidth-2*margin,Math.max(186,r.width))+'px';
      const w=layer.offsetWidth;
      const topSpace=r.top-16, bottomSpace=win.innerHeight-r.bottom-16;
      const up=bottomSpace<layer.offsetHeight&&topSpace>bottomSpace;
      layer.style.maxHeight=Math.min(win.innerHeight-20,Math.max(130,up?topSpace:bottomSpace))+'px';
      const h=layer.offsetHeight;
      layer.style.left=Math.max(margin,Math.min(r.right-w,win.innerWidth-margin-w))+'px';
      layer.style.top=Math.max(margin,Math.min(up?r.top-6-h:r.bottom+6,win.innerHeight-margin-h))+'px';
      s.cleanup=()=>{host.setAttribute('aria-expanded','false');host.removeAttribute('aria-controls');observer.disconnect();};
      const observer=new win.MutationObserver(()=>{if(!host.isConnected||!host.getClientRects().length)s.dispose();});
      observer.observe(doc.body,{childList:true,subtree:true});
      s.listen(win,'pointerdown',ev=>{if(!layer.contains(ev.target)&&!host.contains(ev.target))s.dispose();},true);
      s.listen(win,'resize',()=>{s.dispose();axFocus(host);});
      s.listen(win,'scroll',e=>{if(!e.target?.nodeType||!layer.contains(e.target))s.dispose();},true);
      s.listen(win,'keydown',ev=>{
        if(ev.isComposing)return;
        if(ev.key==='Tab'){s.dispose();axFocus(host);return;}
        if(ev.key==='Escape'){axStop(ev);s.dispose();axFocus(host);return;}
        const index={ArrowDown:cursor+1,ArrowUp:cursor-1,Home:0,End:total-1}[ev.key];
        if(index!=null){axStop(ev);move(index);}
        if(ev.key==='Enter'||ev.key===' '){axStop(ev);if(!ev.repeat)items[cursor].click();}
      },true);
      move(idx);axMotion(layer,r);
    };
    host.onclick=show;
    host.onkeydown=e=>{if(!e.isComposing&&['ArrowUp','ArrowDown'].includes(e.key)){axStop(e);show();}};
  }
  sync();
  return host;
}

// Instance-level adapter. The core Graph view owns nodes, links, its force
// worker, positioning, text, zoom, panning, clicks and drag handling.
const graphDefaults = {mode:'papers',project:'',route:'',story:'',paper:'',edge:'both',depth:1,subset:null,focus:''};
const rgMany = a => Array.isArray(a) ? a : a == null ? [] : [a];
const rgStory = ['Unattended Luggage','Object Movement','Anomaly Alerts','Memory Budget','Online Evaluation'];
const rgCount = (n,noun) => n+' '+noun+(n===1?'':'s');
const rgTone = (record) => record.route_id || rgMany(record.routes)[0] ||
  (record.kind==='note' ? 'note' : record.file?.extension==='pdf' ? 'pdf' : 'other');
const rgColors = dark => dark
  ? {visual:'#72e4c5', agent:'#ffc578', vlm:'#c8b5ff', note:'#ffc578',pdf:'#87bdff',other:'#c0c9d5'}
  : {visual:'#006b58', agent:'#874300', vlm:'#6242ac', note:'#874300',pdf:'#1c61aa',other:'#4e5b6c'};
function rgLabel(o) {
  if (o.kind==='paper') return (o.number==null?'':String(o.number).padStart(2,'0')+'  ')+o.name;
  if (o.kind==='note' || o.path.startsWith('Notes/')) return /-Notes$/i.test(o.file?.basename)?'Reading Notes':o.name;
  if (o.path.startsWith('References/')) {
    if (/-zh(-layout)?\.pdf$/i.test(o.path))return 'Chinese PDF';
    if (/-Original\.pdf$/i.test(o.path))return 'Original PDF';
    if (/-Supplement\.pdf$/i.test(o.path))return 'Supplement';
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
    this.root.lang='en';
    this.glass=rgEl(this.root,'canvas','rg-marks');this.glass.setAttribute('aria-hidden','true');
    this.chrome=rgEl(this.root,'div','rg-chrome');
    this.legend=rgEl(this.root,'div','rg-legend rg-glass');
    this.tip=rgEl(this.root,'div','rg-tip');this.tip.hidden=true;
    this.tip.setAttribute('role','tooltip');
    this.startNavigator();
    this.root.tabIndex=-1;
    this.stop=new this.win.AbortController();
    const bind=(el,name,cb)=>el.addEventListener(name,cb,{signal:this.stop.signal});
    bind(this.tip,'pointerenter',()=>{this.overTip=true;this.win.clearTimeout(this.hideTimer);this.hideTimer=null;});
    bind(this.tip,'pointerleave',()=>{this.overTip=false;this.signature='';this.wake();});
    bind(this.host.ownerDocument,'atlas-dismiss',()=>this.hidePreview(true));
    bind(this.win,'blur',()=>this.hidePreview(true));
    this.solid=this.win.matchMedia('(prefers-contrast: more), (forced-colors: active), (prefers-reduced-transparency: reduce)');
    this.solid.addEventListener('change',()=>{this.signature='';this.wake();},{signal:this.stop.signal});
    // Obsidian can leave keyboard focus on a toolbar button while the pointer
    // highlights a node. Dismiss only our active graph's transient preview.
    this.win.addEventListener('keydown',ev=>{
      if(ev.key!=='Escape'||ev.isComposing||this.gone||!this.shown||this.tip.hidden||
        this.app.workspace.activeLeaf?.view!==this.view)return;
      this.hidePreview(true);
      this.signature='';this.wake();
    },{capture:true,passive:true,signal:this.stop.signal});
    this.onInput=ev=>{
      if(!this.root.contains(ev.target)){
        if(ev.type==='pointermove'||ev.type==='pointerdown'){
          this.lastPoint=[ev.clientX,ev.clientY];
          if(this.suppressedAt&&Math.hypot(ev.clientX-this.suppressedAt[0],ev.clientY-this.suppressedAt[1])>12){
            this.suppressedAt=null;this.dismissed=null;this.signature='';
          }
        }
        if(ev.type==='pointerleave'){this.suppressedAt=null;this.dismissed=null;}
        if(ev.type==='keydown'&&ev.key==='Escape'&&this.shown){
          this.dismissed=this.shown.path;this.signature='';
        }
        if(ev.type==='wheel'||ev.type==='pointerdown'||ev.buttons){
          this.hidePreview(true);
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
    this.hookClick();
    this.update(true);return true;
  }
  // The renderer decides when a drag is a click. Never capture canvas gestures.
  hookClick(){
    const r=this.r,self=this,original=r.onNodeClick;
    if(typeof original!=='function')return;
    this.nativeClick=original;this.ownClick=Object.hasOwn(r,'onNodeClick');
    // On a fast release beyond the canvas the host can still call onNodeClick.
    // Passively measure the gesture. Never cancel pointer events or take capture.
    const listen=(el,name,fn)=>el.addEventListener(name,fn,{capture:true,passive:true,signal:this.stop.signal});
    listen(this.host,'pointerdown',e=>{
      this.gesture=this.s.mode==='papers'&&e.button===0&&!this.root.contains(e.target)
        ?{id:e.pointerId,x:e.clientX,y:e.clientY,moved:false}:null;
    });
    const track=e=>{
      const g=this.gesture;
      if(!g||g.id!==e.pointerId)return;
      if(Math.hypot(e.clientX-g.x,e.clientY-g.y)>5)g.moved=true;
      if(e.type==='pointerup'||e.type==='pointercancel'){
        if(e.type==='pointercancel')g.moved=true;
        this.win.clearTimeout(this.gestureEnd);
        this.gestureEnd=this.win.setTimeout(()=>{if(this.gesture===g)this.gesture=null;},0);
      }
    };
    listen(this.win,'pointermove',track);listen(this.win,'pointerup',track);listen(this.win,'pointercancel',track);
    this.clickWrap=function(event,id,...rest){
      const e=event?.nativeEvent||event?.originalEvent||event;
      if(!self.gone&&!self.failed&&self.s.mode==='papers'&&self.ids?.has(id)&&
         e&&(e.button==null||e.button===0)&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&!e.defaultPrevented&&
         self.model?.byPath.get(id)?.kind==='paper'){
        const g=self.gesture;
        if(g&&(g.moved||Math.hypot(e.clientX-g.x,e.clientY-g.y)>5))return;
        if(e.type==='pointerup'&&Number.isFinite(e.clientX)){
          const area=self.host.getBoundingClientRect();
          if(e.clientX<area.left||e.clientY<area.top||e.clientX>=area.right||e.clientY>=area.bottom)return;
        }
        if(self.readNode(id,false))return;
      }
      return original.apply(this,arguments);
    };
    try{r.onNodeClick=this.clickWrap;}catch{this.clickWrap=null;}
  }
  unhookClick(){
    if(!this.clickWrap||this.r.onNodeClick!==this.clickWrap)return;
    if(this.ownClick)this.r.onNodeClick=this.nativeClick;
    else delete this.r.onNodeClick;
  }
  readNode(id,keyboard){
    const record=this.model.byPath.get(id);
    if(record?.kind!=='paper'||this.s.mode!=='papers')return false;
    const doc=this.host.ownerDocument;
    if(doc.querySelector('.ax-reader[open]'))return true;
    const trigger=keyboard?(doc.activeElement===this.query?this.query:this.openButton):this.root;
    const n=!keyboard&&this.r.nodes.find(node=>node.id===id);
    let rect;
    if(n){
      const box=this.host.getBoundingClientRect(),d=this.dimensions().d;
      rect={left:box.left+(n.x*this.r.scale+this.r.panX)/d-6,top:box.top+(n.y*this.r.scale+this.r.panY)/d-6,width:12,height:12};
    }
    this.noAuto=true;this.win.clearTimeout(this.fitLater);
    this.hidePreview(true);
    return atlasRead(this.plugin,record,trigger,{rect,
      onOpen:()=>{if(!this.gone)this.stopBrowse(false);},
      onCancel:()=>{if(!this.gone){this.dismissed=id;this.suppressedAt=this.lastPoint;this.signature='';this.wake();}}
    });
  }
  fallback(err){
    this.unhookClick();
    this.s.mode='raw';this.clearLabels();this.clearMarks();this.root?.remove();
    console.warn('Research Atlas: reverting to core graph.',err);
    if(!this.failed){this.failed=true;new Notice('Graph integration unavailable. Restored the native graph.');}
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
    const metrics=this.win.getComputedStyle(this.root);
    const em=parseFloat(metrics.fontSize)||13;
    this.labelFamily=metrics.fontFamily;
    this.root.classList.toggle('rg-under',under);
    this.root.classList.toggle('rg-rail',rail);
    this.root.classList.toggle('rg-large-type',em>20);
    this.root.classList.toggle('rg-icons',maxWidth<em*19||rail);
    this.root.classList.toggle('rg-hide-actions',maxWidth<em*53);
    this.root.classList.toggle('rg-narrow',maxWidth<em*26);
    this.root.classList.toggle('rg-strip',maxWidth<em*10);
    this.compactSearch=maxWidth<em*10;
    this.query.placeholder=this.searchHint();
    this.root.style.setProperty('--below',top+'px');
    this.root.style.setProperty('--auxw',maxWidth+'px');
    this.root.style.setProperty('--room',room+'px');
    const rowH=this.chrome.querySelector('.rg-row')?.offsetHeight||this.rowHeight||90;
    this.rowHeight=rowH;
    const compact=room-rowH<Math.max(320,em*19)||rail;
    this.root.classList.toggle('rg-compact',compact);
    this.root.style.setProperty('--browse-top',(compact?top:top+rowH+10)+'px');
    this.root.style.setProperty('--filter-h',Math.max(80,compact?room:room-rowH-12)+'px');
    const legendMax=Math.min(h*.28,Math.max(0,room-rowH-27));
    this.root.style.setProperty('--legend-h',legendMax+'px');
    this.root.style.setProperty('--legend-w',(p&&h-legendMax-26<p.y+p.h?maxWidth:w)+'px');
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
    if(this.expanded&&!opts.mode)this.filterChanged=true;
    if(opts.mode==='materials' && !opts.paper && this.plugin.lastPaper)opts.paper=this.plugin.lastPaper;
    if(opts.mode&&opts.mode!==this.s.mode)this.expanded=false;
    if('project' in opts&&!('subset'in opts))opts.subset=null;
    if(!('focus' in opts)&&['route','story','project','subset','mode'].some(k=>k in opts))opts.focus='';
    const active='.rg-tabs [aria-pressed=true]';
    const from=opts.mode&&this.root.querySelector(active)?.getBoundingClientRect();
    const prev=this.focusKey();this.stopBrowse(false);
    Object.assign(this.s,opts);this.update(true);this.restoreKey(prev);
    const b=from&&this.root.querySelector(active);
    if(b&&!this.reduced()&&!this.solid.matches&&!this.host.ownerDocument.body.classList.contains('atlas-simple')){
      const to=b.getBoundingClientRect(),dx=from.left-to.left;
      if(dx&&Math.abs(from.top-to.top)<4&&b.animate){
        b.animate([{transform:'translateX('+dx+'px) scaleX(.94)'},{transform:'translateX('+dx*.19+'px) scaleX(1.1)',offset:.52},{transform:'none'}],
          {duration:265,easing:'cubic-bezier(.23,.74,.26,1)',pseudoElement:'::before'});
      }
    }
  }
  toolbar(){
    const bar=this.chrome,s=this.s,m=this.model;bar.replaceChildren();
    const row=rgEl(bar,'div','rg-row rg-glass');
    const modes=rgEl(row,'div','rg-tabs');modes.setAttribute('role','group');modes.setAttribute('aria-label','Graph layers');
    const iconLabel=(parent,label,icon,cb,cn='')=>{
      const el=rgBtn(parent,label,cb,icon);
      el.classList.add('rg-with-text');if(cn)el.classList.add(cn);
      rgEl(el,'span','rg-caption',label);return el;
    };
    for(const [key,title,icon] of [['papers','Papers','files'],['materials','Materials','paperclip'],['routes','Tracks','route'],['raw','Native','network']]){
      const b=iconLabel(modes,title,icon,()=>this.choose({mode:key}));
      b.setAttribute('aria-pressed',String(s.mode===key));
    }
    const acts=rgEl(row,'div','rg-acts');
    this.findButton=this.filterButton=null;
    if(s.mode!=='raw'){
      this.findButton=iconLabel(acts,'Find Node','search',()=>this.browseEl.hidden?this.browse():this.stopBrowse(true));
      this.findButton.setAttribute('aria-expanded',String(!this.browseEl.hidden));
      this.filterButton=iconLabel(acts,s.mode==='materials'?'Choose Paper':'Filters','sliders-horizontal',()=>this.showFilters(!this.expanded));
      this.filterButton.setAttribute('aria-expanded',String(!!this.expanded));
      rgBtn(acts,'Fit to View',()=>this.fit(false),'scan');
    }
    rgBtn(acts,'Open Index',()=>this.plugin.openList(s.project),'list');
    if(s.mode==='raw'){this.live.textContent='Native Obsidian graph';this.stopBrowse(false);this.adapt();return;}
    const menus=this.menus=rgEl(bar,'div','rg-filters rg-glass');
    menus.hidden=!this.expanded;
    const picker=(label,key,pairs)=>{
      const wrap=rgEl(menus,'div','rg-field');
      rgEl(wrap,'span','',label);
      const segmented=key==='edge'||key==='depth';
      const el=atlasPicker(wrap,{label,value:s[key],options:pairs,segmented,change:value=>{
        const params={[key]:key==='depth'?Number(value):String(value)};
        if(key==='project'||key==='route')params.story='';
        if(key==='project'||key==='story')params.route='';
        if(key==='paper')this.plugin.lastPaper=value;
        this.choose(params);
      }});
      el.dataset.focusKey='filter:'+key;
      for(const btn of el.querySelectorAll('[role=radio]'))btn.dataset.focusKey=el.dataset.focusKey;
    };
    if(s.mode==='materials'){
      picker('Paper','paper',m.papers.map(p=>[p.path,rgLabel(p)]));
    }else{
      picker('Project','project',[['','All Projects'],...m.projects.map(p=>[p.project_id,p.name])]);
      if(s.mode==='papers'){
        picker('Links','edge',[['both','All'],['reading','Reading'],['method','Comparison']]);
        picker('Track','route',[['','All Tracks'],...m.routes.map(o=>[o.route_id,o.name])]);
        if(!s.project||s.project==='Visual-Agent')picker('Research Question','story',[['','All Questions'],...rgStory.map((name,i)=>[i,name])]);
      }
      if(s.project)picker('Cross-Project Links','depth',[[0,'Project Only'],[1,'1 Hop'],[2,'2 Hops']]);
    }
    rgBtn(menus,'Done',()=>{this.showFilters(false);this.filterButton?.focus();}).classList.add('rg-done');
    const chips=rgEl(bar,'div','rg-scopes');
    const chip=(t,opts)=>{
      const b=rgBtn(chips,'Clear '+t,()=>this.choose(opts),'x');
      if('focus' in opts)b.dataset.focusKey='clear-focus';
      b.classList.add('rg-chip');b.prepend(b.ownerDocument.createTextNode(t));
    };
    if(s.mode==='materials')rgEl(chips,'span','rg-owner',rgLabel(m.byPath.get(s.paper)||{name:'Choose Paper',path:''}));
    else {
      if(s.project)chip(m.projects.find(p=>p.project_id===s.project)?.name||'Project',{project:'',subset:null});
      if(s.mode==='papers'){
        if(s.focus)chip('Neighbors · '+rgLabel(m.byPath.get(s.focus)),{focus:''});
        if(s.subset)chip('Index · '+rgCount(s.subset.length,'paper'),{subset:null});
        if(s.route)chip(m.routes.find(p=>p.route_id===s.route)?.name||'Track',{route:''});
        if(s.edge!=='both')chip(s.edge==='reading'?'Reading':'Comparison',{edge:'both'});
        if(s.story!=='')chip(rgStory[+s.story],{story:''});
      }
    }
    this.adapt();
  }
  showFilters(open){
    if(open)this.stopBrowse(false);
    this.expanded=!!open;this.menus.hidden=!open;
    if(open){
      this.hidePreview(true);
      this.menus.querySelector('.ax-picker,.ax-segments')?.focus({preventScroll:true});
      if(!this.reduced()&&!this.solid.matches&&!this.host.ownerDocument.body.classList.contains('atlas-simple'))
        this.menus.animate?.([{opacity:.6,transform:'translateY(-7px) scale(.955,.9)'},{opacity:1,transform:'none'}],{duration:205,easing:'cubic-bezier(.17,.81,.23,1)'});
    }
    if(!open&&this.filterChanged){
      this.filterChanged=false;
      if(!this.noAuto&&!this.reduced()){
        this.win.clearTimeout(this.fitLater);
        this.fitLater=this.win.setTimeout(()=>{if(!this.gone&&!this.noAuto&&this.s.mode!=='raw')this.fit(true);},250);
      }
    }
    this.filterButton?.setAttribute('aria-expanded',String(!!open));
    this.signature='';this.wake();
  }
  drawLegend(){
    const l=this.legend,s=this.s,m=this.model;
    const prev=l.contains(l.ownerDocument.activeElement)?this.focusKey():null;
    const ids=[...this.ids],count=ids.length;
    const n=ids.filter(id=>this.chosen.external.has(id)).length;
    const read=ids.filter(id=>m.byPath.get(id)?.read===true).length;
    const msg=count?rgCount(count,s.mode==='papers'?'paper':'node')+' · '+rgCount(this.edges.length,'link'):'No matching nodes. Check filters.';
    l.replaceChildren();
    const body=rgEl(l,'div','rg-summary');rgEl(body,'strong','rg-count',msg);
    if(s.mode==='papers'){
      rgEl(body,'span','rg-check','✓ '+read+' read');
      const names=new Set(ids.flatMap(id=>rgMany(m.byPath.get(id)?.routes)));
      const routes=rgEl(l,'div','rg-keys');
      for(const o of m.routes)if(names.has(o.route_id)){
        const b=rgBtn(routes,o.name,()=>this.choose({route:s.route===o.route_id?'':o.route_id,story:''}));
        b.style.setProperty('--ink',this.color(o));b.classList.add('rg-route');
        b.dataset.focusKey='route:'+o.route_id;b.dataset.tone=o.route_id;b.setAttribute('aria-pressed',String(o.route_id===s.route));
        const cnt=ids.filter(id=>rgMany(m.byPath.get(id)?.routes).includes(o.route_id)).length;
        rgEl(b,'span','rg-num',cnt);
        b.setAttribute('aria-label',s.route===o.route_id?'Show All Tracks':'Focus on '+o.name+', '+rgCount(cnt,'paper'));
      }
      const rel=rgEl(l,'div','rg-rel');
      if(s.edge!=='method')rgEl(rel,'span','','→ Next');
      if(s.edge!=='reading')rgEl(rel,'span','','◇ Compare');
      if(s.story!=='')rgEl(rel,'span','rg-check','➜ Path');
    }
    if(n)rgEl(l,'span','','◌ '+n+' external');
    const info=msg+(s.mode==='papers'?', '+read+' read':'');
    if(info!==this.live.textContent)this.live.textContent=info;
    if(prev)this.restoreKey(prev);
    if(!this.browseEl.hidden)this.searchNodes(true);
  }
  startNavigator(){
    this.live=rgEl(this.root,'span','rg-sr');this.live.setAttribute('role','status');
    const box=this.browseEl=rgEl(this.root,'section','rg-browse');
    box.hidden=true;box.setAttribute('aria-label','Browse visible nodes by name or number');
    const bar=rgEl(box,'div','rg-searchbar');
    const field=this.query=rgEl(bar,'input','rg-query');
    field.type='search';field.autocomplete='off';field.spellcheck=false;
    field.placeholder='Paper, author, or number';field.setAttribute('aria-label','Find a node in this layer');
    rgBtn(bar,'Close Find Node',()=>this.stopBrowse(true),'x');
    const ctrl=rgEl(box,'div','rg-steppers');
    this.navState=rgEl(ctrl,'span','rg-navcount');
    this.prevButton=rgBtn(ctrl,'Previous Node',()=>this.stepNode(-1),'chevron-up');
    this.nextButton=rgBtn(ctrl,'Next Node',()=>this.stepNode(1),'chevron-down');
    this.detail=rgEl(box,'div','rg-detail');
    this.detail.tabIndex=0;this.detail.setAttribute('role','region');
    this.detail.setAttribute('aria-label','Details and related papers');this.detail.setAttribute('aria-live','polite');this.detail.setAttribute('aria-atomic','true');
    const bottom=rgEl(box,'div','rg-bottom');
    this.openButton=rgBtn(bottom,'Open',()=>this.openNode());
    this.openButton.classList.add('rg-open');
    this.focusBtn=rgBtn(bottom,'Show Neighbors',()=>{
      const id=this.pinned;if(!id)return;
      this.choose({focus:this.s.focus===id?'':id});
      (this.root.querySelector('.rg-chip[data-focus-key="clear-focus"]')||this.findButton)?.focus({preventScroll:true});
    });
    rgEl(bottom,'span','','↑ ↓ Browse · Enter Open');
    field.oninput=()=>this.searchNodes(false);
    field.onkeydown=e=>{
      if(e.isComposing||!['ArrowUp','ArrowDown','Enter'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      if(e.key==='Enter'){if(!e.repeat)this.openNode();}else this.stepNode(e.key==='ArrowUp'?-1:1);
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
  searchHint(){
    return this.compactSearch?'Find':this.s.mode==='papers'?'Paper, author, or number':'Find a node';
  }
  browse(){
    if(!this.findButton||!this.ids)return;
    if(this.expanded)this.showFilters(false);
    this.findButton.setAttribute('aria-expanded','true');this.hidePreview(true);
    this.query.placeholder=this.searchHint();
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
      o&&[rgLabel(o),o.title,o.zh,o.authors,o.topic,o.method,o.innovation,o.summary,o.venue,o.paper_id,o.file?.name,o.searchText,
        ...rgMany(o.routes).map(id=>atlasTrackName(this.model.routes,id))].join(' ').toLowerCase().includes(q));
    const scroll=this.detail.scrollTop, panel=this.browseEl.scrollTop;
    this.cursor=Math.max(0,this.hitList.findIndex(o=>o.path===active));this.stepNode(0);
    if(active&&this.pinned===active){this.detail.scrollTop=scroll;this.browseEl.scrollTop=panel;}
  }
  stepNode(delta){
    const all=this.hitList||[],count=all.length;
    this.cursor=count?(this.cursor+delta+count)%count:0;
    const o=all[this.cursor];
    this.pinned=o?.path||null;
    this.navState.textContent=count?(this.cursor+1)+' of '+count:'No matches';
    this.openButton.disabled=!count;
    this.openButton.textContent=this.s.mode==='papers'?'Choose Version':'Open';
    this.openButton.setAttribute('aria-label',this.openButton.textContent);
    this.focusBtn.hidden=this.s.mode!=='papers'||!count;
    this.focusBtn.textContent=o&&o.path===this.s.focus?'Clear Focus':'Show Neighbors';
    this.focusBtn.setAttribute('aria-label',this.focusBtn.textContent);
    this.focusBtn.setAttribute('aria-description','Show the selected paper and its direct neighbors in the current view');
    this.prevButton.disabled=this.nextButton.disabled=count<2;
    this.detail.replaceChildren();this.detail.scrollTop=0;
    this.browseEl.scrollTop=0;
    if(o)this.describe(this.detail,o,true);
    else rgEl(this.detail,'p','','No matches in this layer. Try another search or check your filters.');
    this.signature='';this.wake();
  }
  openNode(){
    const id=this.pinned;if(!id||!this.ids.has(id))return;
    if(this.readNode(id,true))return;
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
    const bottom=(this.legend.offsetHeight||64)+73;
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
    const tracks=rgMany(record.routes).map(id=>atlasTrackName(this.model.routes,id)).join(' · ')||'Unassigned';
    const kind=paper?[tracks,record.topic].filter(Boolean).join(' / '):route?'Research Track':record.kind==='project'?'Project':'Material';
    rgEl(cap,'span','rg-tag',kind);
    if(paper)rgEl(cap,'span','rg-status',record.read===true?'✓ Read':'Unread');
    const title=rgEl(box,'div','rg-title');
    if(paper&&record.number!=null)rgEl(title,'span','rg-no',String(record.number).padStart(2,'0'));
    rgEl(title,'span','rg-name',paper?record.name:rgLabel(record)).style.color=color;
    if(paper){
      if(record.title&&record.title!==record.name)rgEl(box,'div','rg-fulltitle',record.title);
      const by=[rgMany(record.authors).join(', '),record.venue].filter(Boolean).join(' · ');
      if(by)rgEl(box,'div','rg-meta',by);
    }
    const line=(what,body)=>{
      if(!body)return;
      const p=rgEl(box,'div','rg-sum');if(what)rgEl(p,'b','',what);rgEl(p,'span','',body);
    };
    if(paper){
      if(record.method||record.summary)line('Method',record.method||record.summary);
      else rgEl(box,'div','rg-pending','No English summary yet.');
      line('Contribution',record.innovation);
      if(!full&&record.summary)rgEl(box,'div','rg-abstract',record.summary);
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
          rgEl(row,'span','rg-label',['Previous','Up Next','Compare'][i]);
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
      for(const text of [record.question,record.description])if(text&&!/\p{Script=Han}/u.test(text))line('',text);
      if(route){
        const list=this.model.papers.filter(p=>rgMany(p.routes).includes(record.route_id)&&(!this.s.project||rgMany(p.projects).includes(this.s.project)));
        rgEl(box,'div','rg-foot',list.filter(o=>o.read===true).length+' / '+list.length+' read · Open track');
      }
    }
  }
  hidePreview(suppress=false){
    this.win.clearTimeout(this.hoverTimer);this.win.clearTimeout(this.hideTimer);
    if(suppress)this.suppressedAt=this.lastPoint;
    if(suppress)this.dismissed=this.shown?.path||this.waiting||this.dismissed;
    this.overTip=false;this.waiting=null;this.hideTimer=this.hoverTimer=null;
    this.tip.hidden=true;this.shown=null;
  }
  preview(record,x,y,w,h,points){
    const box=this.tip;
    if(!this.browseEl.hidden||this.expanded||this.r.dragNode||this.r.panning){
      this.hidePreview();return;
    }
    if(this.overTip&&this.shown)return;
    if(!record||this.dismissed===record.path){
      if(!record&&!this.suppressedAt)this.dismissed=null;
      this.win.clearTimeout(this.hoverTimer);this.hoverTimer=null;this.waiting=null;
      if(this.shown&&!this.hideTimer)this.hideTimer=this.win.setTimeout(()=>{
        if(!this.overTip)this.hidePreview();
      },180);
      return;
    }
    this.dismissed=null;
    this.win.clearTimeout(this.hideTimer);this.hideTimer=null;
    if(this.waiting!==record.path&&this.shown!==record){
      this.hidePreview();
      if(this.host.ownerDocument.querySelector('.ax-reader[open],.ax-menu'))return;
      this.waiting=record.path;
      this.hoverTimer=this.win.setTimeout(()=>{this.hoverTimer=null;this.signature='';this.wake();},295);
      return;
    }
    if(this.hoverTimer)return;
    if(this.shown===record&&this.tipSize===this.viewSize&&Math.hypot(this.tipX-x,this.tipY-y)<12)return;
    this.tipX=x;this.tipY=y;
    if(this.shown!==record||this.tipSize!==this.viewSize){
      this.tipSize=this.viewSize;
      box.replaceChildren();this.describe(box,record);
      rgEl(box,'div','rg-more','Details in Find Node');
      this.shown=record;box.hidden=false;
      if(!this.reduced()&&!this.solid.matches&&!this.host.ownerDocument.body.classList.contains('atlas-simple'))
        box.animate?.([{opacity:.42,transform:'translateY(5px) scale(.97)'},{opacity:1,transform:'none'}],{duration:180,easing:'ease-out'});
    }
    const panel=this.panel();
    const leftRoom=panel?panel.x-22:w-16;
    box.classList.remove('rg-short','rg-hint','rg-sliver','rg-brief');
    box.style.maxWidth=leftRoom>=230?leftRoom+'px':'';
    let bw=box.offsetWidth,bh=box.offsetHeight;
    const gap=Math.min(126,Math.max(54,(this.nameWidths?.get(record.path)??rgLabel(record).length*4.6)+12));
    const candidates=[];
    const avoid=[this.box(this.chrome),this.box(this.legend),panel].filter(Boolean);
    // Try the full abstract beside the target before reducing the detail.
    const side=Math.floor(Math.max(x-36,(panel?.x??w)-x-36));
    for(let level=0;level<6;level++){
      if(level===1){
        if(side<245||side>=bw)continue;
        box.style.maxWidth=side+'px';
      }
      if(level===2){
        box.style.maxWidth=leftRoom>=230?leftRoom+'px':'';
        box.classList.add('rg-short');
      }
      if(level===3){
        if(!box.querySelector('.rg-abstract'))continue;
        box.classList.add('rg-brief');
      }
      if(level===4)box.classList.add('rg-hint');
      if(level===5){
        box.classList.add('rg-sliver');
        if(leftRoom>=100)box.style.maxWidth=leftRoom+'px';
      }
      bw=box.offsetWidth;bh=box.offsetHeight;
      if(box.scrollHeight>box.clientHeight+1||box.scrollWidth>box.clientWidth+1)continue;
    for(const ax of [x+gap,x-bw-gap,14,w-bw-14,x-bw/2,(panel?.x??w)-bw-8]){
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
      this.nameWidths?.clear();
      if(this.shorts.size){this.shorts.clear();this.refreshLabels();this.r.changed();}
      return;
    }
    const next=new Map(),m=this.model,r=this.r;
    this.nameWidths??=new Map();this.nameWidths.clear();
    const font=Math.min(30,Math.max(10,14*Math.sqrt(r.scale)));
    // Read the host's canvas typeface where available; otherwise use the
    // same system family as the inspector. Never mutate a shared PIXI style.
    const family=r.nodes?.find(n=>n.text?.style?.fontFamily)?.text.style.fontFamily;
    ctx.font=font+'px '+(Array.isArray(family)?family.join(', '):family||this.labelFamily||'system-ui');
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
      this.nameWidths.set(id,hw);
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
    this.hidePreview();this.signature='';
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
      if(lit&&!this.solid.matches&&!this.host.ownerDocument.body.classList.contains('atlas-simple')){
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
    this.gone=true;this.win.clearTimeout(this.gestureEnd);this.unhookClick();if(this.tip)this.hidePreview();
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
    this.documents=new Set();
    const apply=(doc)=>{
      this.documents.add(doc);
      doc.body.classList.toggle('atlas-simple',!!this.preferences?.simple);
    };
    apply(document);
    const workspace=this.app.workspace;
    this.registerEvent(workspace.on('window-open',(_,win)=>apply(win.document)));
    this.registerEvent(workspace.on('window-close',(_,win)=>this.documents.delete(win.document)));
    const refreshDesign=()=>{
      if(this.stopped)return;
      for(const leaf of workspace.getLeavesOfType('markdown').concat(workspace.getLeavesOfType('graph'))){
        const doc=leaf.view?.containerEl?.ownerDocument;if(doc)apply(doc);
      }
      for(const doc of this.documents)apply(doc);
      for(const graph of this.adapters?.values()||[]){graph.signature='';graph.wake();}
    };
    this.settingsReady=this.loadData().then(data=>{this.preferences=data||{};refreshDesign();})
      .catch(()=>{this.preferences={};});
    this.addCommand({id:'toggle-simple',name:'Toggle Simplified Appearance',callback:async()=>{
      await this.settingsReady;
      this.preferences.simple=!this.preferences.simple;refreshDesign();
      try{await this.saveData(this.preferences);}
      catch{new Notice('Appearance changed, but the preference could not be saved.');return;}
      new Notice(this.preferences.simple?'Simplified appearance enabled.':'Glass appearance restored.');
    }});
    installResearchList(this);
    this.adapters=new Map();this.lastPaper='';
    this.addRibbonIcon('orbit','Research Library',()=>this.openList(''));
    this.addCommand({id:'open-home',name:'Open Research Library',callback:()=>this.openList('')});
    for(const [mode,title] of [['papers','Papers'],['materials','Materials'],['routes','Tracks'],['raw','Native']]){
      this.addCommand({id:'open-native-'+mode,name:'Graph · '+title,callback:()=>this.openResearch({mode,paper:this.lastPaper})});
    }
    this.addCommand({id:'browse-graph-nodes',name:'Find Node',callback:async()=>{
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
          this.warn('Another plugin is managing the graph. Research Library is still available.');continue;
        }
        const a=new NativeResearch(this,v,{paper:this.lastPaper});
        try{
          if(a.mount())this.adapters.set(v,a);
          else this.warn('This graph version is incompatible. The native graph is still available.');
        }catch(e){a.dispose();this.warn('Research Atlas could not load this graph. The native graph is still available.');console.warn(e);}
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
    ws.onLayoutReady(()=>{refreshDesign();sync();later();});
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
    else this.warn('Enable the Graph view core plugin and try again.');
  }
  async openList(project){
    const ws=this.app.workspace;
    const path=(project&&researchModel(this.app).projects.find(o=>o.project_id===project)?.path)||'Home/Index.md';
    const leaf=ws.getLeavesOfType('markdown').find(l=>l.view.file?.path===path);
    if(leaf){await ws.revealLeaf(leaf);ws.setActiveLeaf(leaf,{focus:true});}else await ws.openLinkText(path,'',true);
  }
  onunload(){
    this.stopped=true;
    atlasCleanup(this);
    for(const doc of this.documents||[])doc.body.classList.remove('atlas-simple');
    this.documents?.clear();
    clearTimeout(this.syncTimer);clearTimeout(this.redrawTimer);
    for (const a of this.adapters?.values()||[])a.dispose();
    this.adapters?.clear();
  }
};

// Offline reading guide. Keys correspond to paper_id in catalog.json.
const ATLAS_PAPERS = {
  "2312.14135": {
    "name": "V*",
    "title": "V*: Guided Visual Search as a Core Mechanism in Multimodal LLMs",
    "authors": "Penghao Wu and Saining Xie",
    "venue": "CVPR 2024",
    "topic": "Guided visual search",
    "summary": "Searches likely image regions for small visual details.",
    "method": "SEAL identifies the object a question depends on. V* uses scene context to rank crops, searches them recursively and saves the object and its location in visual working memory.",
    "innovation": "The model can request a closer look when the full image lacks detail, then reason about the crop in its original context."
  },
  "2403.11481": {
    "name": "VideoAgent · Fan",
    "title": "VideoAgent: A Memory-augmented Multimodal Agent for Video Understanding",
    "authors": "Yue Fan et al.",
    "venue": "ECCV 2024",
    "topic": "Structured video memory",
    "summary": "Tracks objects across clips and queries their history with SQL.",
    "method": "VideoAgent indexes short clips by events and records object identities across time. An LLM retrieves captions, queries the object database and rechecks relevant clips.",
    "innovation": "Combining semantic search with object identities lets the agent locate an event and check whether the same object returns later."
  },
  "2412.01095": {
    "name": "VERA",
    "title": "VERA: Explainable Video Anomaly Detection via Verbalized Learning of Vision-Language Models",
    "authors": "Muchao Ye et al.",
    "venue": "CVPR 2025",
    "topic": "Explainable anomaly detection",
    "summary": "Learns questions that reveal and explain video anomalies.",
    "method": "A learner scores videos with guiding questions. An optimizer revises the questions using video labels, and inference refines segment scores with scene and temporal context.",
    "innovation": "The questions themselves adapt to the task, giving a frozen vision-language model an inspectable basis for its anomaly judgments."
  },
  "2501.03218": {
    "name": "Dispider",
    "title": "Dispider: Enabling Video LLMs with Active Real-Time Interaction via Disentangled Perception, Decision, and Reaction",
    "authors": "Rui Qian et al.",
    "venue": "CVPR 2025",
    "topic": "Proactive video interaction",
    "summary": "Decides when to speak while continuing to watch a stream.",
    "method": "Dispider divides a stream into clips as the scene changes. A decision module checks for relevant updates and triggers a separate model to generate a response asynchronously.",
    "innovation": "Separating response timing from answer generation lets the system keep observing during a reply and stay silent between relevant events."
  },
  "2210.03629": {
    "name": "ReAct",
    "title": "ReAct: Synergizing Reasoning and Acting in Language Models",
    "authors": "Shunyu Yao et al.",
    "venue": "ICLR 2023",
    "topic": "Reasoning and action",
    "summary": "Interleaves reasoning with actions and observations.",
    "method": "A language model alternates between reasoning about a task, acting on an external environment and interpreting the resulting observation.",
    "innovation": "Evidence from each action can change the plan midstream, leaving a trace of how the agent recovered from errors."
  },
  "2303.11366": {
    "name": "Reflexion",
    "title": "Reflexion: Language Agents with Verbal Reinforcement Learning",
    "authors": "Noah Shinn et al.",
    "venue": "NeurIPS 2023",
    "topic": "Learning from feedback",
    "summary": "Turns feedback from failed attempts into advice for retries.",
    "method": "An evaluator scores an attempt. The agent reflects on the trajectory and stores a short verbal lesson in episodic memory for its next trial.",
    "innovation": "Scores, test results and language feedback can all guide later attempts without updating model weights."
  },
  "2103.00020": {
    "name": "CLIP",
    "title": "Learning Transferable Visual Models From Natural Language Supervision",
    "authors": "Alec Radford et al.",
    "venue": "ICML 2021",
    "topic": "Image–text alignment",
    "summary": "Aligns images and text through contrastive learning.",
    "method": "An image encoder and a text encoder learn to match paired examples in a shared embedding space. At inference, a classifier compares an image with descriptions of candidate classes.",
    "innovation": "Writing new class descriptions lets the same model recognize categories without task-specific training examples."
  },
  "2301.12597": {
    "name": "BLIP-2",
    "title": "BLIP-2: Bootstrapping Language-Image Pre-training with Frozen Image Encoders and Large Language Models",
    "authors": "Junnan Li et al.",
    "venue": "ICML 2023",
    "topic": "Vision–language pretraining",
    "summary": "Connects frozen vision and language models with learned queries.",
    "method": "A small Q-Former learns to extract visual features aligned with text. A second training stage teaches it to supply those features as inputs to a frozen language model.",
    "innovation": "A compact trainable bridge lets pretrained encoders and language models work together while keeping both large networks fixed."
  },
  "2303.08128": {
    "name": "ViperGPT",
    "title": "ViperGPT: Visual Inference via Python Execution for Reasoning",
    "authors": "Dídac Surís et al.",
    "venue": "ICCV 2023",
    "topic": "Programmatic visual reasoning",
    "summary": "Writes Python programs that call visual tools to answer queries.",
    "method": "A code model turns a visual question into Python calls to an API for vision and language tasks. The program executes the calls and combines the results using ordinary control flow.",
    "innovation": "Each question gets its own inspectable procedure, so tools for perception can be reused in new combinations without further training."
  },
  "2305.10601": {
    "name": "Tree of Thoughts",
    "title": "Tree of Thoughts: Deliberate Problem Solving with Large Language Models",
    "authors": "Shunyu Yao et al.",
    "venue": "NeurIPS 2023",
    "topic": "Search over reasoning paths",
    "summary": "Scores competing reasoning paths before choosing an answer.",
    "method": "A language model proposes intermediate thoughts and evaluates the resulting partial solutions. A search algorithm expands promising branches and backtracks when needed.",
    "innovation": "Treating a coherent reasoning step as a search unit lets the model compare plans and reconsider early choices."
  },
  "2403.10517": {
    "name": "VideoAgent · Wang",
    "title": "VideoAgent: Long-form Video Understanding with Large Language Model as Agent",
    "authors": "Xiaohan Wang et al.",
    "venue": "ECCV 2024",
    "topic": "Adaptive frame retrieval",
    "summary": "Retrieves new frames to fill gaps in the current answer.",
    "method": "An LLM reviews captions of uniformly sampled frames and identifies missing evidence. CLIP retrieves matching frames, and a vision-language model captions them for another round.",
    "innovation": "The question and evidence so far determine which frames to inspect next and when the agent has enough information to stop."
  },
  "2312.02051": {
    "name": "TimeChat",
    "title": "TimeChat: A Time-sensitive Multimodal Large Language Model for Long Video Understanding",
    "authors": "Shuhuai Ren et al.",
    "venue": "CVPR 2024",
    "topic": "Temporal grounding",
    "summary": "Pairs frames with timestamps to locate events in long videos.",
    "method": "A frame encoder binds images to timestamps. A sliding Q-Former turns successive video windows into a sequence whose length grows with the video.",
    "innovation": "Explicit time cues and variable-length encoding let the model connect a description to when the event occurred."
  },
  "2302.04761": {
    "name": "Toolformer",
    "title": "Toolformer: Language Models Can Teach Themselves to Use Tools",
    "authors": "Timo Schick et al.",
    "venue": "NeurIPS 2023",
    "topic": "Self-supervised tool use",
    "summary": "Keeps API calls that improve prediction of the next words.",
    "method": "Toolformer samples candidate API calls in ordinary text, executes them and retains calls whose results improve prediction of the following tokens. It trains on these annotated examples.",
    "innovation": "A few demonstrations per tool can seed a training set that teaches when to use a tool, which one to call and what arguments to pass."
  },
  "2404.05726": {
    "name": "MA-LMM",
    "title": "MA-LMM: Memory-Augmented Large Multimodal Model for Long-Term Video Understanding",
    "authors": "Bo He et al.",
    "venue": "CVPR 2024",
    "topic": "Long-term visual memory",
    "summary": "Merges similar features in a running memory of past frames.",
    "method": "MA-LMM processes one frame at a time and maintains separate banks of visual features and query representations. It merges similar adjacent features as each bank fills.",
    "innovation": "The model can revisit earlier content while bounding memory use and the number of tokens sent to the language model."
  },
  "2405.19209": {
    "name": "VideoTree",
    "title": "VideoTree: Adaptive Tree-based Video Representation for LLM Reasoning on Long Videos",
    "authors": "Ziyang Wang et al.",
    "venue": "CVPR 2025",
    "topic": "Hierarchical video search",
    "summary": "Expands the parts of a frame tree relevant to a question.",
    "method": "VideoTree clusters similar frames, captions representative frames and scores them against the question. It splits relevant clusters into finer groups before answering.",
    "innovation": "The question controls how much detail each branch receives, preserving a broad overview alongside close inspection of key events."
  },
  "2310.08560": {
    "name": "MemGPT",
    "title": "MemGPT: Towards LLMs as Operating Systems",
    "authors": "Charles Packer et al.",
    "venue": "arXiv 2023 · v2 2024",
    "topic": "Virtual context management",
    "summary": "Moves information between active context and external memory.",
    "method": "MemGPT uses function calls to edit working memory, search prior messages and retrieve archived material. It brings selected records back into the model’s context window.",
    "innovation": "The model manages its own limited context, supporting long documents and conversations that span multiple sessions."
  },
  "2411.16934": {
    "name": "ESOM",
    "title": "Online Episodic Memory Visual Query Localization with Egocentric Streaming Object Memory",
    "authors": "Zaira Manigrasso et al.",
    "venue": "WACV 2026",
    "topic": "Object memory in egocentric video",
    "summary": "Finds where an object was last seen from stored tracks.",
    "method": "ESOM detects and tracks objects as frames arrive. Given an image of an object, it matches stored appearances and returns the latest continuous sequence of bounding boxes.",
    "innovation": "The online task measures whether a system can localize a previous sighting after a single pass through the video."
  },
  "2311.10122": {
    "name": "Video-LLaVA",
    "title": "Video-LLaVA: Learning United Visual Representation by Alignment Before Projection",
    "authors": "Bin Lin et al.",
    "venue": "EMNLP 2024",
    "topic": "Joint image and video learning",
    "summary": "Aligns image and video features before projecting them to text.",
    "method": "Video-LLaVA starts with image and video encoders aligned in a shared feature space. It trains a common projector and tunes the model on mixed visual instructions.",
    "innovation": "Early alignment allows image and video examples to improve each other’s performance through the same visual interface."
  },
  "2603.24558": {
    "name": "LensWalk",
    "title": "LensWalk: Agentic Video Understanding by Planning How You See in Videos",
    "authors": "Keliang Li et al.",
    "venue": "CVPR 2026",
    "topic": "Active video observation",
    "summary": "Plans which time spans to inspect and how densely to sample.",
    "method": "LensWalk lets an LLM choose the time range and sampling rate for each visual tool call. It can scan broadly, inspect a brief interval or compare several moments.",
    "innovation": "The agent can revise how it observes the source video as its understanding of the question changes."
  },
  "2502.12110": {
    "name": "A-Mem",
    "title": "A-Mem: Agentic Memory for LLM Agents",
    "authors": "Wujiang Xu et al.",
    "venue": "NeurIPS 2025",
    "topic": "Self-organizing agent memory",
    "summary": "Links new memories to older notes and updates their context.",
    "method": "A-Mem turns experiences into notes with keywords, tags and context. It retrieves related notes, links them and revises earlier descriptions when new information warrants it.",
    "innovation": "New observations can change how earlier memories are organized and retrieved, even after the original notes have been stored."
  },
  "1801.04264": {
    "name": "UCF-Crime",
    "title": "Real-world Anomaly Detection in Surveillance Videos",
    "authors": "Waqas Sultani et al.",
    "venue": "CVPR 2018",
    "topic": "Weakly supervised anomaly detection",
    "summary": "Ranks suspicious clips using only video-level labels.",
    "method": "A ranking loss compares the highest-scoring segments in abnormal and normal videos. Sparsity and temporal smoothness encourage localized, coherent anomaly scores.",
    "innovation": "The work introduces the UCF-Crime dataset and shows how to learn where an anomaly occurs without labeling each training frame."
  },
  "2512.02425": {
    "name": "WorldMM",
    "title": "WorldMM: Dynamic Multimodal Memory Agent for Long Video Reasoning",
    "authors": "Woongyeong Yeo et al.",
    "venue": "CVPR 2026",
    "topic": "Multimodal video memory",
    "summary": "Chooses among event, semantic and visual memories on demand.",
    "method": "WorldMM stores events at several timescales, updates relationships among entities and preserves visual details. An agent searches these memories iteratively.",
    "innovation": "Each retrieval can change the source and temporal scope of the next search, so a broad event can lead to a specific visual check."
  },
  "2406.11816": {
    "name": "VideoLLM-online",
    "title": "VideoLLM-online: Online Video Large Language Model for Streaming Video",
    "authors": "Joya Chen et al.",
    "venue": "CVPR 2024",
    "topic": "Online video dialogue",
    "summary": "Learns when to answer or stay silent as frames arrive.",
    "method": "LIVE converts timed annotations into streaming dialogues. The model learns to signal silence at each frame that needs no reply and to generate text when a reply is due.",
    "innovation": "The model learns to time its replies from existing video annotations and can continue a dialogue while the video is playing."
  },
  "2503.09516": {
    "name": "Search-R1",
    "title": "Search-R1: Training LLMs to Reason and Leverage Search Engines with Reinforcement Learning",
    "authors": "Bowen Jin et al.",
    "venue": "COLM 2025",
    "topic": "Search with reinforcement learning",
    "summary": "Learns when and what to search while solving a question.",
    "method": "Search-R1 interleaves model-generated queries with live search results. Reinforcement learning rewards the final answer and masks retrieved tokens in the policy update.",
    "innovation": "An outcome reward can teach several rounds of retrieval and reasoning without a labeled search plan for each question."
  },
  "2404.01014": {
    "name": "LAVAD",
    "title": "Harnessing Large Language Models for Training-free Video Anomaly Detection",
    "authors": "Luca Zanella et al.",
    "venue": "CVPR 2024",
    "topic": "Training-free anomaly detection",
    "summary": "Scores unusual events from sequences of frame captions.",
    "method": "LAVAD cleans frame captions using image–text similarity. An LLM summarizes local events and scores anomalies, then cross-modal matches refine the scores.",
    "innovation": "Text summaries bring temporal context to anomaly detection while visual comparisons help correct caption errors without retraining."
  },
  "2603.22918": {
    "name": "EVA",
    "title": "EVA: Efficient Reinforcement Learning for End-to-End Video Agent",
    "authors": "Yaolun Zhang et al.",
    "venue": "CVPR 2026",
    "topic": "Learned video exploration",
    "summary": "Learns to plan which video segments to inspect and revisit.",
    "method": "EVA summarizes the evidence, plans a viewing action, inspects the result and reassesses what it needs. Training combines supervised examples, preference learning and reinforcement learning.",
    "innovation": "The agent can vary the time span, frame count and resolution of each look to capture fast actions or fine details."
  },
  "2501.05510": {
    "name": "OVO-Bench",
    "title": "OVO-Bench: How Far is Your Video-LLMs from Real-World Online Video Understanding?",
    "authors": "Yifei Li, Junbo Niu et al.",
    "venue": "CVPR 2025",
    "topic": "Online video evaluation",
    "summary": "Tests recall, current understanding and delayed responses.",
    "method": "OVO-Bench places questions at precise timestamps. Its tasks ask models to recall the past, interpret the present or wait until later frames provide enough evidence.",
    "innovation": "Changing when a question is asked reveals whether a model can time a response using only the evidence available so far."
  },
  "2603.04257": {
    "name": "Memex(RL)",
    "title": "Memex(RL): Scaling Long-Horizon LLM Agents via Indexed Experience Memory",
    "authors": "Zhenting Wang et al.",
    "venue": "arXiv 2026",
    "topic": "Indexed experience memory",
    "summary": "Stores exact interactions behind short indexed summaries.",
    "method": "Memex keeps summaries and stable references in working context while archiving complete interactions. MemexRL trains the agent to write and follow references within a context budget.",
    "innovation": "The agent can recover the original evidence behind a compressed note when a later decision depends on a missing detail."
  },
  "2603.00550": {
    "name": "LAS-VAD",
    "title": "Weakly Supervised Video Anomaly Detection with Anomaly-Connected Components and Intention Reasoning",
    "authors": "Yu Wang and Shengjie Zhao",
    "venue": "CVPR 2026",
    "topic": "Anomaly semantics",
    "summary": "Groups related segments and contrasts cues to intent.",
    "method": "LAS-VAD groups video segments into components with shared semantics. It combines intention prototypes, contrastive learning and cues such as smoke or flames to score anomalies.",
    "innovation": "The training signal helps distinguish visually similar behaviors, such as picking up an item and stealing it, using video-level labels."
  },
  "2603.21957": {
    "name": "Token Compression",
    "title": "Unified Spatiotemporal Token Compression for Video-LLMs at Ultra-Low Retention",
    "authors": "Junhao Du et al.",
    "venue": "CVPR 2026",
    "topic": "Spatiotemporal token compression",
    "summary": "Allocates a shared token budget across space and time.",
    "method": "The method ranks visual tokens by attention and redundancy across frames. It merges omitted tokens into clusters and compresses the result again using the text query.",
    "innovation": "A global budget can preserve details from a brief event even when the model retains very few visual tokens."
  },
  "2503.12769": {
    "name": "ViSpeak",
    "title": "ViSpeak: Visual Instruction Feedback in Streaming Videos",
    "authors": "Shenghao Fu et al.",
    "venue": "ICCV 2025",
    "topic": "Visual instructions in streams",
    "summary": "Responds to visual cues such as a wave or a pointing gesture.",
    "method": "ViSpeak trains a streaming model to recognize interactions initiated through visible actions. Seven tasks cover behaviors such as waking the assistant, interrupting it and referring to objects.",
    "innovation": "The training set and benchmark test whether a visual event can itself act as an instruction and trigger a timely response."
  },
  "2411.17735": {
    "name": "3D-Mem",
    "title": "3D-Mem: 3D Scene Memory for Embodied Exploration and Reasoning",
    "authors": "Yuncong Yang et al.",
    "venue": "CVPR 2025",
    "topic": "Embodied scene memory",
    "summary": "Compares views of explored areas with unexplored frontiers.",
    "method": "3D-Mem incrementally stores informative views of the scene and snapshots of paths into unexplored space. An agent retrieves these views to answer a question or select a destination.",
    "innovation": "The same visual representation supports recalling spatial details and deciding where to look for missing evidence."
  },
  "2603.02096": {
    "name": "FluxMem",
    "title": "FluxMem: Adaptive Hierarchical Memory for Streaming Video Understanding",
    "authors": "Yiweng Xie et al.",
    "venue": "CVPR 2026",
    "topic": "Adaptive streaming memory",
    "summary": "Compresses repeated features across frames and within each one.",
    "method": "FluxMem removes redundant tokens between adjacent frames, then merges repetitive regions within a frame. Both stages adjust compression using statistics of the scene.",
    "innovation": "The system can vary the amount of memory devoted to each scene without retraining the video model or fixing one compression rate."
  },
  "2610.23998": {
    "name": "ProV-Mem",
    "title": "ProV-Mem: Proactive Memory for Streaming Video Question Answering",
    "authors": "Bingbing Wang et al.",
    "venue": "arXiv 2026",
    "topic": "Proactive video question answering",
    "summary": "Times model calls and filters repeated replies in a stream.",
    "method": "ProV-Mem uses temporal memory to trigger a frozen model, instructional memory to guide its answer and episodic memory to suppress near-duplicate replies.",
    "innovation": "The system can check an event without repeating an earlier reply. Its evaluation metric penalizes frequent, redundant or lengthy output."
  }
};
