const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const html=read('index.html'),full=read('assets/store.bundle.css'),visitor=read('assets/store.css');
const has=(css,name)=>new RegExp('[.#]'+name+'(?![\\w-])').test(css);

test('the visitor stylesheet keeps every styled class and id of the visitor markup',()=>{
  const adminView=html.indexOf('<section id="adminView"'),footer=html.indexOf('<!-- Site Footer -->'),editors=html.indexOf('<!-- Service Editor Dialog -->'),confirm=html.indexOf('<dialog id="confirmDialog"');
  assert.ok(adminView>0&&footer>adminView&&editors>footer&&confirm>editors);
  const markup=html.slice(html.indexOf('<body'),adminView)+html.slice(footer,editors);
  const names=new Set([...markup.matchAll(/\s(?:class|id)="([^"]+)"/g)].flatMap(m=>m[1].split(/\s+/)).filter(n=>/^[A-Za-z][\w-]*$/.test(n)));
  assert.ok(names.has('footer-main')&&names.has('mx-order'));
  const lost=[...names].filter(n=>has(full,n)&&!has(visitor,n)&&!/^admin/.test(n));
  assert.deepEqual(lost,[]);
});

test('the page loads the visitor stylesheet and it stays lighter than the full one',()=>{
  assert.match(html,/<link rel="stylesheet" href="\.\/assets\/store\.css" id="storeStyles">/);
  assert.ok(visitor.length<full.length*.75);
  assert.ok(!/#adminWorkspace|\.editor-dialog/.test(visitor));
});
