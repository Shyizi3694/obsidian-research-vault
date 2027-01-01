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
