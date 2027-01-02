// Run against the distributed plugin without requiring Obsidian or personal data.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const source = readFileSync(join(__dirname, '../template/.obsidian/plugins/research-atlas/main.js'), 'utf8');
const start = source.indexOf('function researchModel(');
const end = source.indexOf('function installResearchList(', start);
assert(start >= 0 && end > start);
const model = runInNewContext(source.slice(start,end) + '\nresearchModel');
const path = id => 'Papers/' + id + '.md';
const files = [
  ['A', 'local', 'B', 'C'], ['B', 'local', 'C'], ['C', 'other', 'D'], ['D', 'other'],
  ['E', 'local', 'B']
].map(([id,project,next,other]) => ({
  path:path(id), basename:id, frontmatter:{
    kind:'paper', projects:[project], routes:['example'],
    next_va:next && path(next), related:other && path(other)
  }
}));
const m = model({vault:{getFiles:()=>files}, metadataCache:{getFileCache:file=>file}});
function check(options, expected, external='') {
  const g = m.select(options);
  const ids = values => [...values].map(p=>p.split('/').pop()[0]).sort().join('');
  assert.equal(ids(g.paths), expected);
  assert.equal(ids(g.external), external);
  assert.equal(ids(g.members), [...expected].filter(n=>!external.includes(n)).join(''));
  for(const e of g.edges) assert(g.paths.has(e.from) && g.paths.has(e.to));
}
const project = 'local';
check({project,depth:0}, 'ABE');
check({project}, 'ABCE', 'C');
check({project,depth:2}, 'ABCDE', 'CD');
check({focus:path('A')}, 'ABC');
check({focus:path('A'),edge:'reading'}, 'AB');
check({focus:path('A'),edge:'method'}, 'AC');
check({project,depth:2,focus:path('C')}, 'ABCD', 'CD');
check({project,subset:['A','B','D'].map(path),focus:path('A')}, 'AB');
check({subset:[]}, '');
check({subset:[path('E')],focus:path('B')}, 'E');
check({},'ABCDE');
console.log('Graph model checks passed.');

// Exercise the shipped adapter with a host that incorrectly reports a click
// after a drag. The renderer still owns pointer capture and native navigation.
const from = source.indexOf('class NativeResearch ');
const to = source.indexOf('module.exports=class', from);
assert(from >= 0 && to > from);
const Adapter = runInNewContext(source.slice(from, to) + '\nNativeResearch');
const host = new EventTarget();
host.getBoundingClientRect = () => ({left:0, top:0, right:200, bottom:150});
const win = Object.assign(new EventTarget(), {setTimeout, clearTimeout});
let action;
const original = () => { action = 'host'; };
const renderer = Object.create({onNodeClick:original});
const adapter = Object.assign(Object.create(Adapter.prototype), {
  host, win, r:renderer, stop:new AbortController(),
  root:{contains:()=>false, remove(){}}, s:{mode:'papers'},
  ids:new Set([path('A')]), model:m,
  readNode(id) { assert.equal(id, path('A')); action = 'reader'; return true; },
  clearLabels(){}, view:{}
});
adapter.hookClick();
function pointer(type, x, options={}) {
  const e = Object.assign(new Event(type, {cancelable:true}), {
    clientX:x, clientY:50, pointerId:1, button:0, ...options
  });
  assert((type === 'pointerdown' ? host : win).dispatchEvent(e));
  return e;
}
function activate(x, options={}, id=path('A')) {
  action = 'suppressed';
  const nativeEvent = pointer('pointerup', x, options);
  renderer.onNodeClick({nativeEvent}, id, 'paper');
  return action;
}
pointer('pointerdown', 20);
assert.equal(activate(22), 'reader');
pointer('pointerdown', 20);
pointer('pointermove', 90);
assert.equal(activate(20), 'suppressed'); // dragged away and back
pointer('pointerdown', 20);
assert.equal(activate(110), 'suppressed'); // no intervening move
pointer('pointerdown', 199);
assert.equal(activate(200), 'suppressed'); // just outside the canvas
pointer('pointerdown', 20);
pointer('pointercancel', 20);
assert.equal(activate(20), 'suppressed');
for (const options of [{button:1}, {button:2}, {ctrlKey:true}, {metaKey:true}, {altKey:true}, {shiftKey:true}]) {
  pointer('pointerdown', 20, options);
  assert.equal(activate(20, options), 'host');
}
assert.equal(activate(20, {}, path('B')), 'host');
for (const mode of ['raw', 'materials', 'routes']) {
  adapter.s.mode = mode;
  pointer('pointerdown', 20);
  assert.equal(activate(20), 'host');
}
adapter.s.mode = 'papers';
adapter.dispose();
assert.equal(renderer.onNodeClick, original);
assert(!Object.hasOwn(renderer, 'onNodeClick'));
pointer('pointerdown', 20);
assert.equal(adapter.gesture, null);
assert.equal(activate(20), 'host');
console.log('Graph gesture checks passed.');
