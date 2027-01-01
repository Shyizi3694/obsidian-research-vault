'use strict';
const {Plugin, MarkdownRenderChild, Notice} = require('obsidian');
const many = x => Array.isArray(x) ? x : x ? [x] : [];
const pathOf = x => String(x?.path || x || '').replace(/^\[\[/,'').split(/[|#\]]/)[0].replace(/\.md$/,'');
const fmt = p => String(p.number || '·').padStart(2,'0');
const route = p => many(p.routes)[0] || 'other';
const readCount = ps => ps.filter(p => p.read === true).length;
const tone = r => ['visual','agent','vlm'].includes(r) ? 'at-'+r : 'at-other';
const choices = [
 ['行李遗留',[2,17,22,28,27,34]],['移动回溯',[5,7,11,15,19,26]],
 ['异常提醒',[3,21,25,29,4,23,31,34]],['记忆预算',[16,14,20,22,18,30,33]],
 ['在线评测',[4,23,27,31,33,34]]
];
function el(parent,tag,cls,txt) {
 const a=parent.ownerDocument.createElement(tag); if(cls) a.className=cls;
 if(txt!=null) a.textContent=txt; parent.append(a);return a;
}
const box=(n,c,t)=>el(n,'div',c,t);
const label=(n,c,t)=>el(n,'span',c,t);
function button(n,t,fn,c='',tip=''){
 const a=el(n,'button','at-btn '+c,t);a.type='button';a.onclick=fn;
 if(tip){a.title=tip;a.setAttribute('aria-label',tip)} return a;
}
function select(n,options,value,tip,fn) {
 const s=el(n,'select','at-select');s.setAttribute('aria-label',tip);
 for(const [v,l] of options)el(s,'option','',l).value=v;
 s.value=value;s.onchange=()=>fn(s.value);return s;
}
function svg(n,tag,props){
 const a=n.ownerDocument.createElementNS('http://www.w3.org/2000/svg',tag);
 for(const [k,v] of Object.entries(props)) a.setAttribute(k,v);n.append(a);return a;
}
function pairs(papers,keys) {
 const index=new Map(papers.map(p=>[p.path,p])), directed=[],related=[],seen=new Set();
 for(const k of [...keys,'related']) for(const p of papers) for(const link of many(p[k])){
  const q=index.get(pathOf(link));if(!q||p===q)continue;
  const id=[p.path,q.path].sort().join('|'); if(seen.has(id))continue;seen.add(id);
  (k==='related'?related:directed).push([p,q,k!=='related']);
 }
 return directed.concat(related);
}
function expand(ps,edges,depth){
 const members=new Set(ps);
 for(let i=0;i<depth;i++){
  const layer=new Set(members);
  for(const [p,q] of edges){if(layer.has(p))members.add(q);if(layer.has(q))members.add(p)}
 }
 return members;
}
class Atlas extends MarkdownRenderChild {
 constructor(node,plugin,src,mode){
  super(node);this.app=plugin.app;this.src=src;this.mode=mode;
  this.state={depth:1,filter:'',status:'all',query:'',case:'',zoom:1,dx:0,dy:0,edges:'both'};
 }
 onload(){
  this.containerEl.classList.add('at-root');
  const schedule=()=>{clearTimeout(this.timer);this.timer=setTimeout(()=>this.draw(),140)};
  for(const event of ['changed','deleted','resolved']) this.registerEvent(this.app.metadataCache.on(event,schedule));
  for(const event of ['rename','create','delete']) this.registerEvent(this.app.vault.on(event,schedule));
  this.app.workspace.onLayoutReady(schedule);this.draw();
 }
 onunload(){clearTimeout(this.timer);this.dismiss();this.containerEl.replaceChildren()}
 dismiss(){clearTimeout(this.hide);this.tip?.remove();this.tip=null}
 open(p){if(!p)return;this.dismiss();this.app.workspace.openLinkText(p.path||p,this.src,true)}
 resolve(x){const key=pathOf(x);return key && this.app.metadataCache.getFirstLinkpathDest(key,this.src)}
 async mark(p,value) {
  if(this.saving)return;this.saving=true;
  try{let edited=false;
   await this.app.vault.process(p.file,body=>body.replace(/^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/,(_,start,fields,end)=>
    start+fields.replace(/^read:[ \t]*(?:false|true)(?=[ \t]*(?:#.*)?\r?$)/m,()=>{edited=true;return 'read: '+value})+end));
   if(!edited)await this.app.fileManager.processFrontMatter(p.file,f=>{f.read=value});
   p.read=value;this.draw()}
  catch(e){new Notice('无法修改阅读进度：'+e.message);this.draw()}
  finally{this.saving=false}
 }
 check(n,p){
  const x=el(n,'input','at-check');x.type='checkbox';x.checked=p.read===true;
  x.setAttribute('aria-label','已读 '+p.name);x.dataset.key=p.path;
  x.onchange=()=>this.mark(p,x.checked);return x;
 }
 draw(){
  const root=this.containerEl,S=this.state,doc=root.ownerDocument;
  const key=root.contains(doc.activeElement)&&doc.activeElement?.dataset?.key;
  const pane=root.closest('.markdown-preview-view'),topOffset=pane?.scrollTop;
  const scroll=root.querySelector('.at-rows')?.scrollTop||0;
  const active=key==='search'?doc.activeElement.selectionStart:null;
  const data=this.app.vault.getMarkdownFiles().filter(f=>!f.path.startsWith('Templates/')).map(file=>{
   let meta=this.app.metadataCache.getFileCache(file)?.frontmatter;
   return {...meta,file,path:pathOf(file),name:meta?.name||file.basename};
  });
  const current=data.find(o=>o.file.path===this.src);if(!current)return;
  this.current=current;
  this.papers=data.filter(p=>p.kind==='paper' && p.path.startsWith('Papers/')).sort((a,b)=>a.number-b.number);
  this.routes=data.filter(p=>p.kind==='route' && p.path.startsWith('Routes/')).sort((a,b)=>(a.route_id==='visual'?-1:b.route_id==='visual'?1:a.path.localeCompare(b.path)));
  this.projects=data.filter(p=>p.kind==='project'&&p.project_id&&p.path.startsWith('Projects/'));
  this.dismiss();root.replaceChildren();
  if(this.mode==='materials'){this.materials(root,current);return}
  const id=current.project_id,isRoute=this.mode==='route';
  const group=this.papers.filter(p=>isRoute?many(p.routes).includes(current.route_id):!id||many(p.projects).includes(id));
  const order=many(current.order).map(pathOf);
  if(order.length){const rank=p=>{let i=order.indexOf(p.path);return i<0?Infinity:i};group.sort((a,b)=>rank(a)-rank(b))}
  const next=group.find(p=>!p.read),done=readCount(group);
  const fields=[...new Set(['next_va',...this.projects.map(p=>p.next_field).filter(k=>/^next_\w+$/.test(k))])];
  this.edges=pairs(this.papers,id&&current.next_field&&fields.includes(current.next_field)?[current.next_field]:fields);
  S.view??=(isRoute||id?'papers':'routes');
  const header=box(root,'at-head'),left=box(header,'at-heading');
  const nav=box(left,'at-kicker');
  if(id||isRoute)button(nav,'研究总览',()=>this.open('Home/Index'),'at-flat');
  label(nav,'',id?' /  PROJECT':isRoute?' /  ROUTE':'RESEARCH  /  ATLAS');
  el(left,'h1','at-title',id||isRoute?current.name:'研究文献库');
  const meter=box(header,'at-meter');
  const count=box(meter,'at-row');label(count,'','已读 '+done+' / '+group.length);label(count,'',group.length?Math.round(100*done/group.length)+'%':'—');
  const bar=el(meter,'progress');bar.max=group.length||1;bar.value=done;bar.setAttribute('aria-label','已读进度');
  const tools=box(root,'at-tools'),seg=box(tools,'at-seg');
  for(const [v,t] of [['routes','路线图'],['papers','论文图'],['list','清单']]){
   const b=button(seg,t,()=>{S.view=v;this.draw()},S.view===v?'is-on':'');b.setAttribute('aria-pressed',S.view===v);
  }
  if(next)button(tools,'接着读   '+fmt(next)+'  '+next.name+'  →',()=>this.open(next),'at-next');
  else label(tools,'at-sub',group.length?'全部读完 ✓':'等待收录');
  if(S.view==='routes') this.routeView(root,group);
  else {
   const filters=box(root,'at-filters'),search=el(filters,'input','at-search');search.type='search';
   search.placeholder='检索论文、作者或主题';search.value=S.query;search.dataset.key='search';search.setAttribute('aria-label',search.placeholder);
   let composing=false;search.oncompositionstart=()=>composing=true;search.oncompositionend=()=>{composing=false;search.oninput()};
   search.oninput=()=>{if(!composing){S.query=search.value;this.draw()}};
   const change=k=>v=>{S[k]=v;S.zoom=1;S.dx=S.dy=0;S.focus=null;this.draw()};
   select(filters,[['','全部路线'],...this.routes.map(p=>[p.route_id,p.name])],S.filter,'路线',change('filter'));
   select(filters,[['all','全部状态'],['new','待读'],['read','已读']],S.status,'阅读状态',change('status'));
   if(!isRoute && (!id||id==='Visual-Agent'))select(filters,[['','推荐顺序'],...choices.map(([l],i)=>[String(i),l])],S.case,'问题路径',change('case'));
   const sequence=choices[S.case]?.[1];
   const rows=group.filter(p=>(!S.filter||many(p.routes).includes(S.filter))&&(S.status==='all'||!!p.read===(S.status==='read'))&&
     [p.name,p.authors,p.zh,p.topic,p.title,p.venue,p.paper_id,fmt(p)].join(' ').toLowerCase().includes(S.query.trim().toLowerCase())&&(!sequence||(many(p.projects).includes('Visual-Agent')&&sequence.includes(p.number))));
   if(sequence)rows.sort((a,b)=>sequence.indexOf(a.number)-sequence.indexOf(b.number));
   if(S.query||S.case||S.status!=='all'||S.filter)button(filters,'清除',()=>{Object.assign(S,{filter:'',status:'all',query:'',case:'',focus:null});this.draw()},'at-flat');
   if(!rows.length){
    box(root,'at-empty',group.length?'没有匹配的论文，请调整筛选条件。':'在论文属性中加入这个项目，即可在这里看到它。');
    if(key==='search'){search.focus({preventScroll:true});search.setSelectionRange(active,active)}
    return;
   }
   const grid=box(root,'at-grid'+(S.view==='list'?' is-wide':''));
   const panel=box(grid,'at-panel at-list'),line=box(panel,'at-row at-panehead');
   label(line,'at-bold',sequence?choices[S.case][0]:'阅读顺序');label(line,'at-sub',rows.length+' 篇');
   const list=box(panel,'at-rows');
   const chosen=rows.find(p=>p.path===S.focus)||rows.find(p=>!p.read)||rows[0];S.focus=chosen.path;
   for(const p of rows){
    const item=box(list,'at-item '+tone(route(p))+(p===chosen?' is-current':''));
    this.check(item,p);label(item,'at-id',fmt(p));
    const jump=button(item,'',()=>this.open(p),'at-paper');
    label(jump,'at-bold',p.name);label(jump,'at-sub',S.view==='list'?p.authors+'  ·  '+p.venue+'  ·  '+(p.topic||''):p.topic||p.venue);
    if(S.view==='list')this.links(item,p);
    else button(item,'◎',()=>{S.focus=p.path;S.zoom=1;S.dx=S.dy=0;this.draw()},'at-locate','在图上定位 '+p.name);
   }
   list.scrollTop=scroll;
   if(S.view!=='list'){
    const graph=box(grid,'at-panel at-graph');
    const members=expand(rows,this.edges.filter(([p,q])=>!(group.includes(p)&&!rows.includes(p))&&!(group.includes(q)&&!rows.includes(q))),id||isRoute?Number(S.depth):0);
    this.graph(graph,[...members],rows,chosen,!!id||isRoute,sequence);
   }
  }
  if(pane&&topOffset)pane.scrollTop=topOffset;
  if(key){const a=[...root.querySelectorAll('[data-key]')].find(x=>x.dataset.key===key);a?.focus({preventScroll:true});if(a&&active!==null)a.setSelectionRange(active,active)}
 }
 links(n,p){
  for(const [field,title] of [['pdf_zh','中文 PDF'],['pdf_en','英文 PDF']]){
   const f=this.resolve(p[field]);
   if(f)button(n,title,()=>this.open(f),'at-link');
   else label(n,'at-sub',field==='pdf_zh'?'中文待恢复':'原文待恢复');
  }
 }
 popup(a,p,external){
  const doc=a.ownerDocument;const show=()=>{
   this.dismiss();const t=this.tip=box(doc.body,'at-tip '+tone(route(p)));
   const l=box(t,'at-row');label(l,'at-bold',fmt(p)+'   '+p.name);label(l,'at-sub',p.read?'✓ 已读':'○ 待读');
   box(t,'at-sub',p.authors+'  ·  '+p.venue+(external?'  ·  外部 / '+many(p.projects).join('、'):''));
   for(const [k,v] of [['方法',p.method],['创新',p.innovation]]){
    if(v){const d=box(t,'at-copy');el(d,'b','',k+'　');label(d,'',v)}
   }
   if(!p.method)box(t,'at-copy',p.title);
   const actions=box(t,'at-actions');this.links(actions,p);button(actions,'详情 →',()=>this.open(p),'at-flat');
   const r=a.getBoundingClientRect(),win=doc.defaultView;
   t.style.left=Math.max(6,Math.min(win.innerWidth-t.offsetWidth-8,r.left+r.width/2-t.offsetWidth/2))+'px';
   t.style.top=Math.max(6, r.bottom+t.offsetHeight+10 < win.innerHeight?r.bottom+4:r.top-t.offsetHeight-4)+'px';
   t.onmouseenter=t.onfocusin=()=>clearTimeout(this.hide);t.onmouseleave=t.onfocusout=leave;
   t.onkeydown=e=>{if(e.key==='Escape')this.dismiss()};
  };
  const leave=()=>{clearTimeout(this.hide);this.hide=setTimeout(()=>this.dismiss(),320)};
  a.onmouseenter=a.onfocus=show;a.onmouseleave=a.onblur=leave;
  a.onkeydown=e=>{if(e.key==='Escape')this.dismiss();if(e.key==='ArrowDown'&&this.tip){e.preventDefault();this.tip.querySelector('button')?.focus()}};
 }
 graph(panel,ps,rows,chosen,local,sequence) {
  const S=this.state,head=box(panel,'at-panehead at-row'),external=ps.filter(p=>!rows.includes(p));
  const controls=box(head,'at-actions');
  select(controls,[['both','全部关系'],['next','阅读前后继'],['compare','方法对照']],S.edges,'关系类型',v=>{S.edges=v;this.draw()});
  if(local)select(controls,[[0,'仅本项目'],[1,'外部一层'],[2,'外部两层']],S.depth,'跨项目范围',v=>{S.depth=+v;this.draw()});
  const zoom=box(head,'at-actions');
  const view=box(panel,'at-map'),scene=box(view,'at-scene');
  const w=800,h=500;
  const edges=(S.edges==='compare'?pairs(this.papers,[]):this.edges).filter(([p,q,d])=>ps.includes(p)&&ps.includes(q)&&(S.edges!=='next'||d));
  const neighbors=edges.filter(([p,q])=>p===chosen||q===chosen);
  const near=new Set(neighbors.flatMap(([p,q])=>[p,q]));
  const svgRoot=svg(scene,'svg',{viewBox:'0 0 '+w+' '+h,preserveAspectRatio:'none','aria-hidden':true});
  const id='ra'+Math.random().toString(36).slice(2);
  const marker=svg(svg(svgRoot,'defs',{}),'marker',{id,markerWidth:6,markerHeight:6,refX:5,refY:3,orient:'auto'});
  svg(marker,'path',{d:'M0 0 L6 3 L0 6Z',fill:'currentColor'});
  const coords=new Map(),layout=ps.slice().sort((p,q)=>p.number-q.number);
  const position=(p,x,y)=>coords.set(p,[x,y]);
  if(layout.length<=10){
   const rest=layout.filter(p=>p!==chosen);position(chosen,400,244);
   rest.forEach((p,i)=>{let f=2*Math.PI*i/rest.length-Math.PI/2;position(p,400+305*Math.cos(f),244+187*Math.sin(f))});
  }else{
   const rank=new Map();
   for(const p of layout)rank.set(p,Math.max(0,...this.edges.filter(([a,b,d])=>b===p&&d&&rank.has(a)).map(([a])=>1+rank.get(a))));
   let cols=Math.max(...rank.values())+1;
   // Keep arrows pointing forward. Place terminal papers in less crowded columns.
   const load=i=>layout.filter(p=>rank.get(p)===i).length;
   for(const p of layout.slice().reverse()){
    const k=rank.get(p);
    if(load(k)<=6||this.edges.some(([a,b,d])=>a===p&&d&&rank.has(b)))continue;
    for(let i=k+1;i<cols;i++)if(load(i)<6){rank.set(p,i);break}
   }
   if(cols<4||cols>9||[...rank.values()].some(i=>load(i)>8)){
    cols=Math.ceil(Math.sqrt(layout.length*1.35));layout.forEach((p,i)=>rank.set(p,i%cols));
   }
   for(let i=0;i<cols;i++){
    const col=layout.filter(p=>rank.get(p)===i).sort((a,b)=>route(a).localeCompare(route(b))||a.number-b.number);
    col.forEach((p,j)=>position(p,58+(w-116)*i/(cols-1),h/2-12+(j-(col.length-1)/2)*Math.min(93,388/Math.max(1,col.length-1))+(i%2?7:-7)));
   }
  }
  function connect(p,q,dir,focus,extra){
   let [x,y]=coords.get(p),[X,Y]=coords.get(q);const dist=Math.hypot(X-x,Y-y)||1;
   const dx=(X-x)/dist,dy=(Y-y)/dist;
   const a=x+18*dx,b=y+18*dy,c=X-21*dx,d=Y-21*dy;
   const bend=(Math.abs(X-x)>125||Math.abs(Y-y)>112)?Math.min(40,dist*.09):0;
   const path=svg(svgRoot,'path',{d:'M'+a+' '+b+' Q'+((a+c)/2-bend*dy)+' '+((b+d)/2+bend*dx)+' '+c+' '+d,
    class:'at-edge '+(dir?'':'compare ')+(focus?'hot ':'')+(extra?'pathway':'')});
   if(dir)path.setAttribute('marker-end','url(#'+id+')');
  }
  const hot=([p,q])=>p===chosen||q===chosen;
  for(const e of edges.sort((a,b)=>Number(hot(a))-Number(hot(b))))connect(...e,hot(e));
  if(sequence)for(let i=1;i<rows.length;i++)connect(rows[i-1],rows[i],true,true,true);
  for(const p of ps){
   const out=external.includes(p),selected=p===chosen,lit=p.read===true;
   const [x,y]=coords.get(p);
   const a=button(scene,'',()=>this.open(p),'at-node '+tone(route(p))+(lit?' is-lit':'')+(selected?' is-selected':'')+(out?' is-outside':''));
   a.style.left=(x/w*100)+'%';a.style.top=(y/h*100)+'%';
   const title=p.name+(out?' · '+many(p.projects).join('、'):'');
   a.setAttribute('aria-label',title+(lit?' 已读':' 待读'));a.dataset.paper=p.path;
   if(p.name.includes('VideoAgent'))a.classList.add('at-va');
   label(a,'at-orb',fmt(p));
   if(lit)label(a,'at-tick','✓');
   if(out||ps.length<=12||selected||near.has(p)||lit||p.name.includes('VideoAgent'))label(a,'at-caption',(out?'外 · ':'')+p.name.replace('VideoAgent · ','VA · '));
   this.popup(a,p,out);
  }
  const transform=()=>{scene.style.transform='translate('+S.dx+'px,'+S.dy+'px) scale('+S.zoom+')'};
  const magnify=d=>{S.zoom=Math.min(2.5,Math.max(.75,S.zoom+d));transform()};
  button(zoom,'−',()=>magnify(-.2),'at-flat','缩小');button(zoom,'＋',()=>magnify(.2),'at-flat','放大');
  button(zoom,'复位',()=>{S.zoom=1;S.dx=S.dy=0;transform()},'at-flat');
  view.onwheel=e=>{if(e.ctrlKey||e.metaKey){e.preventDefault();magnify(e.deltaY<0?.15:-.15)}};
  view.onpointerdown=e=>{
   if(e.target.closest('button')||e.button!==0)return;this.dismiss();
   const x=e.clientX-S.dx,y=e.clientY-S.dy;view.setPointerCapture(e.pointerId);
   view.onpointermove=f=>{S.dx=f.clientX-x;S.dy=f.clientY-y;transform()};
   view.onlostpointercapture=()=>view.onpointermove=null;
  };transform();
  const legend=box(panel,'at-legend');
  for(const r of this.routes)if(ps.some(p=>many(p.routes).includes(r.route_id)))label(legend,tone(r.route_id),'● '+r.name);
  label(legend,'','→ 前后继　┄ 方法对照　✓ 已读'+(sequence?'　━ 问题路径':''));
  const info=box(panel,'at-info '+tone(route(chosen))),title=box(info,'at-actions');
  button(title,fmt(chosen)+'  '+chosen.name,()=>this.open(chosen),'at-flat at-bold');this.links(title,chosen);
  if(chosen.innovation)box(info,'at-brief',chosen.innovation);
  const branch=(name,list)=>{
   if(!list.length)return;const line=box(info,'at-branches');label(line,'at-sub',name);
   for(const p of list){const a=button(line,p.name,()=>this.open(p),'at-branch '+tone(route(p)));this.popup(a,p,external.includes(p))}
  };
  branch('前驱',neighbors.filter(([p,q,d])=>d&&q===chosen).map(e=>e[0]));
  branch('接读',neighbors.filter(([p,q,d])=>d&&p===chosen).map(e=>e[1]));
  branch('对照',neighbors.filter(e=>!e[2]).map(([p,q])=>p===chosen?q:p));
  if(external.length)for(const key of new Set(external.map(p=>many(p.projects).join('、'))))branch('外部 · '+key,external.filter(p=>many(p.projects).join('、')===key));
 }
 routeView(root,group){
  const grid=box(root,'at-grid at-routes'),left=box(grid,'at-panel at-projects');
  box(left,'at-panehead at-bold','研究项目');
  for(const proj of this.projects){
   const ps=this.papers.filter(p=>many(p.projects).includes(proj.project_id)),b=button(left,'',()=>this.open(proj),'at-project');
   box(b,'at-bold',proj.name+'   ↗');box(b,'at-sub',readCount(ps)+' / '+ps.length+' 篇已读');
   if(proj.description)box(b,'at-brief',proj.description);
  }
  const map=box(grid,'at-panel at-route-panel');
  const top=box(map,'at-panehead at-row');label(top,'at-bold','研究路线');label(top,'at-sub','按路线查看论文');
  const scene=box(map,'at-route-map'),rs=this.routes.filter(r=>group.some(p=>many(p.routes).includes(r.route_id)));
  const nodes=rs.map((r,i)=>{let angle=i*2*Math.PI/rs.length-Math.PI/2;
   return rs.length===1?[50,48]:rs.length===2?[50,23+50*i]:[50+31*Math.cos(angle),50+34*Math.sin(angle)]});
  const drawing=svg(scene,'svg',{viewBox:'0 0 100 100',preserveAspectRatio:'none','aria-hidden':true});
  for(const [i,r] of rs.entries()){
   const [x,y]=nodes[i],ps=group.filter(p=>many(p.routes).includes(r.route_id));
   for(const link of many(r.links)){
    const j=rs.findIndex(q=>q.path===pathOf(link));if(j<0)continue;
    const [X,Y]=nodes[j];svg(drawing,'line',{x1:x,y1:y,x2:X,y2:Y,class:'at-cross'});
   }
   const b=button(scene,'',()=>this.open(r),'at-island '+tone(r.route_id));b.style.left=x+'%';b.style.top=y+'%';
   label(b,'at-bold',r.name);label(b,'at-sub',readCount(ps)+' / '+ps.length+' 已读');
   const show=()=>{hint.replaceChildren();label(hint,'at-bold '+tone(r.route_id),r.name+'　');label(hint,'',r.question||r.description)};
   b.onmouseenter=b.onfocus=show;
  }
  const hint=box(map,'at-hint');scene.querySelector('button')?.onfocus();
  for(const r of rs){
   const line=box(left,'at-route-line');const f=button(line,r.name,()=>{this.state.filter=r.route_id;this.state.view='papers';this.draw()},'at-flat '+tone(r.route_id));
   label(line,'at-sub',group.filter(p=>many(p.routes).includes(r.route_id)).length+' 篇 →');
   f.title='筛选此路线';
  }
  const bridges=group.filter(p=>many(p.projects).length>1);if(bridges.length){
   const block=box(root,'at-panel at-info');box(block,'at-bold','跨项目收录');
   for(const p of bridges)button(block,p.name+'  ·  '+many(p.projects).join(' ↔ '),()=>this.open(p),'at-flat');
  }
 }
 materials(root,p){
  const block=box(root,'at-panel at-materials '+tone(route(p))),top=box(block,'at-panehead at-row');
  label(top,'at-bold','关联资料');const status=el(top,'label','at-actions');this.check(status,p);label(status,'',p.read?'已读':'标记已读');
  const fileList=new Map();
  const addFile=(x,desc)=>{const f=this.resolve(x);if(f&&f.path!==this.src&&!fileList.has(f.path))fileList.set(f.path,[f,desc||f.basename])};
  addFile(p.pdf_zh,'中文 PDF');addFile(p.pdf_en,'英文 PDF');addFile(p.supplement,'补充材料');
  many(p.materials).forEach(x=>addFile(x,pathOf(x).endsWith('-Notes')?'阅读笔记':null));
  const refs=this.app.metadataCache.resolvedLinks||{};
  for(const [path,targets] of Object.entries(refs))if(path.startsWith('Notes/')&&targets[this.src])addFile(path);
  for(const path of [this.src,...fileList.keys()])for(const x of Object.keys(refs[path]||{}))if(/^(Notes|Attachments)\//.test(x))addFile(x);
  const tree=box(block,'at-tree');box(tree,'at-core',p.name);const items=box(tree,'at-leaves');
  for(const [f,name] of fileList.values())button(items,name+'  ↗',()=>this.open(f),'at-leaf');
  if(!this.resolve(p.pdf_zh))label(items,'at-sub','中文待恢复');
  const bottom=box(block,'at-branches');button(bottom,'研究总览',()=>this.open('Home/Index'),'at-flat');
  for(const q of this.projects.filter(q=>many(p.projects).includes(q.project_id)))button(bottom,q.name+' →',()=>this.open(q),'at-flat');
 }
}
module.exports=class ResearchAtlas extends Plugin {
 onload(){
  this.registerMarkdownCodeBlockProcessor('research-atlas',(src,el,ctx)=>{
   ctx.addChild(new Atlas(el,this,ctx.sourcePath,src.trim()));
  });
  const home=()=>this.app.workspace.openLinkText('Home/Index','',false);
  this.addRibbonIcon('orbit','研究文献库',home);this.addCommand({id:'research-home',name:'研究总览',callback:home});
  this.app.workspace.onLayoutReady(()=>{if(this.app.workspace.activeLeaf?.view.getViewType()==='empty'&&this.app.vault.getAbstractFileByPath('Home/Index.md'))home()});
 }
};
