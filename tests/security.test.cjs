const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const parser=require('../js/config.js');
global.window=global.window||undefined;
const {MoxOrder}=require('../js/order.js');

test('no admin PIN, plain admin email or browser-side GitHub key handling ships to visitors',()=>{
  const shipped=['index.html','app.js',...fs.readdirSync(path.join(root,'js')).map(f=>'js/'+f)].map(read).join('\n');
  assert.doesNotMatch(shipped,/ADMIN_PIN|BACKUP_PINS|loginWithPin|adminPinInput|enc_v2_/);
  assert.doesNotMatch(shipped,/[a-z0-9._-]+@gmail\.com/i);
  const config=parser.MoxConfig;
  assert.deepEqual(config.ADMIN_EMAILS,[]);
  for(const [hash,entry] of Object.entries(config.ADMIN_EMAIL_HASHES)){assert.match(hash,/^[a-f0-9]{64}$/);assert.equal(entry.role,'OWNER');}
});

test('the built-in admin list matches by hash and refuses everyone else',async()=>{
  const code=read('js/firebase.js'),hash=crypto.createHash('sha256').update('boss@example.test').digest('hex');
  const root={MoxConfig:{ADMIN_EMAILS:[],ADMIN_EMAIL_HASHES:{[hash]:{role:'OWNER'}}},crypto:crypto.webcrypto};
  new Function('window','TextEncoder',code)(root,TextEncoder);
  root.MoxFirebase.init=async()=>null;
  assert.deepEqual((({authorized,role})=>({authorized,role}))(await root.MoxFirebase.checkAdminAuthorization(' Boss@Example.test ')),{authorized:true,role:'OWNER'});
  assert.equal((await root.MoxFirebase.checkAdminAuthorization('other@example.test')).authorized,false);
  assert.equal((await root.MoxFirebase.checkAdminAuthorization('')).authorized,false);
});

test('no inline event handlers, which the production policy blocks silently',()=>{
  for(const file of ['index.html','404.html','app.js',...fs.readdirSync(path.join(root,'js')).map(f=>'js/'+f)])assert.doesNotMatch(read(file),/<[a-z][^>]*\son(?:click|error|load|change|input|submit)=/i,file);
});

test('a malformed order is repaired and flagged instead of breaking the admin list',()=>{
  const o=MoxOrder.normalizeOrder({id:'MOX-1',status:'hacked',total:'9',notes:{a:1},items:[null,'x',{serviceId:'pubg',quantity:'<img>',price:-5,fulfillment:[null,{label:'ID',value:7}]}]});
  assert.equal(o.items.length,1);assert.equal(o.malformed,true);assert.equal(o.status,'pending');assert.equal(o.notes,'');
  assert.deepEqual([o.items[0].quantity,o.items[0].price,o.items[0].fulfillment],[1,0,[{id:'',label:'ID',value:'7'}]]);
  const good={id:'MOX-2',status:'paid',total:35,items:[{serviceId:'pubg',planId:'p',quantity:2,price:5}]};
  assert.equal(MoxOrder.normalizeOrder(good).malformed,undefined);
  assert.equal(MoxOrder.normalizeOrder(null),null);
});

test('an order below the catalog price is flagged, a real discount code is not',()=>{
  const catalog={services:[{id:'pubg',plans:[{id:'p',price:100}]}],settings:{promoCodes:[]}};
  const order=(total,extra={})=>({status:'pending',total,items:[{serviceId:'pubg',planId:'p',quantity:2}],...extra});
  assert.deepEqual(MoxOrder.priceCheck(order(1),catalog),{expected:200});
  assert.equal(MoxOrder.priceCheck(order(200),catalog),null);
  assert.equal(MoxOrder.priceCheck(order(1,{status:'delivered'}),catalog),null);
  assert.equal(MoxOrder.priceCheck({status:'pending',total:0,items:[{serviceId:'custom',planId:''}]},catalog),null);
  assert.deepEqual(MoxOrder.priceCheck(order(150,{notes:'كود الخصم: FAKE99 (خصم 25%)'}),catalog),{expected:200});
});

test('a discount code that was not usable for the order does not hide an underpriced order',()=>{
  Object.assign(require('../js/order.js'),require('../js/promo.js'));
  const day=d=>({toMillis:()=>Date.parse(d+'T12:00:00Z')});
  const catalog={services:[{id:'pubg',plans:[{id:'p',price:100}]}],settings:{promoCodes:[
    {code:'OLD50',type:'percent',value:50,minTotal:0,expires:'2026-01-31',active:true},
    {code:'OFF50',type:'percent',value:50,minTotal:0,expires:'',active:false},
    {code:'BIG50',type:'percent',value:50,minTotal:1000,expires:'',active:true}]}};
  const order=(code,extra={})=>({status:'pending',total:100,items:[{serviceId:'pubg',planId:'p',quantity:2}],notes:'كود الخصم: '+code,createdAt:day('2026-03-01'),...extra});
  for(const code of ['OLD50','OFF50','BIG50'])assert.deepEqual(MoxOrder.priceCheck(order(code),catalog),{expected:200},code);
  // Placed while the code still ran: reviewing it later must not flag it.
  assert.equal(MoxOrder.priceCheck(order('OLD50',{createdAt:day('2026-01-20')}),catalog),null);
  // The server time wins over the time the customer's browser sent.
  assert.deepEqual(MoxOrder.priceCheck(order('OLD50',{timestamp:Date.parse('2026-01-20T12:00:00Z')}),catalog),{expected:200});
});

test('production headers stay strict and internal files are not deployed',()=>{
  const headers=Object.fromEntries(JSON.parse(read('vercel.json')).headers[0].headers.map(h=>[h.key,h.value]));
  const csp=headers['Content-Security-Policy'];
  const script=csp.match(/script-src ([^;]+)/)[1];
  assert.doesNotMatch(script,/unsafe-inline|unsafe-eval|\*|https:(?:\s|$)/);
  for(const part of ["default-src 'self'","script-src-attr 'none'","object-src 'none'","base-uri 'self'","frame-ancestors 'none'"])assert.ok(csp.includes(part),part);
  assert.equal(headers['Cross-Origin-Opener-Policy'],'same-origin-allow-popups');assert.match(headers['Strict-Transport-Security'],/max-age=\d{8}/);
  // Only the sign-in helper page relaxes the opener policy, and nothing else.
  const relaxed=JSON.parse(read('vercel.json')).headers.filter(r=>r.headers.some(h=>h.key==='Cross-Origin-Opener-Policy'&&h.value==='unsafe-none'));
  assert.deepEqual(relaxed.map(r=>[r.source,r.headers.length]),[['/auth-window.html',1]]);
  for(const [key,value] of Object.entries(headers))assert.ok(read('_headers').includes(`  ${key}: ${value}`),'_headers differs: '+key);
  const ignored=read('.vercelignore').split('\n');
  for(const entry of ['/tests','/tools','/qa','/.claude','/*.zip','/*.md','/firestore.rules'])assert.ok(ignored.includes(entry),entry);
  for(const needed of ['/api','/server','/js','/assets','/services','/404.html'])assert.ok(!ignored.includes(needed),needed);
});

test('the publish function is an ES module by name, so the host cannot compile it into a crash',()=>{
  assert.ok(fs.existsSync(path.join(root,'api/publish.mjs')));assert.ok(!fs.existsSync(path.join(root,'api/publish.js')));
});
