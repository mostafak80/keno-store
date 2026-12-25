/* Hostile orders in the admin, the admin gate, and the real production headers. External requests are blocked. */
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('C:/Users/Mostafa/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(__dirname,'..');
const headers=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8')).headers[0].headers.filter(h=>h.key!=='Strict-Transport-Security')
 .map(h=>[h.key,h.value.replace('; upgrade-insecure-requests','')]);
const evil='"><img src=x onerror="window.__xss=1"><script>window.__xss=1</script>';
const mock=`
MoxFirebase.init=async()=>null;MoxFirebase.loadDesignSettings=async()=>null;MoxFirebase.fetchLiveCatalog=async()=>null;
MoxFirebase.listReviews=async()=>[{id:'r',name:${JSON.stringify(evil)},comment:${JSON.stringify(evil)},rating:5,serviceId:'pubg',timestamp:Date.now()}];
MoxFirebase.listReviewSubmissions=async()=>[];MoxFirebase.getCurrentUser=()=>window.__user||null;
MoxFirebase.checkAdminAuthorization=async email=>({authorized:email==='owner@example.test',role:'OWNER'});
MoxFirebase.onAuthStateChanged=async callback=>{window.__auth=callback;return()=>{}};
MoxFirebase.getOrders=async()=>(window.__orders||[]).map(o=>MoxOrder.normalizeOrder(o));
MoxFirebase.getOrder=async id=>MoxOrder.normalizeOrder((window.__orders||[]).find(o=>o.id===id));
`;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
(async()=>{
 const server=http.createServer((req,res)=>{const name=decodeURIComponent(req.url.split('?')[0]),file=path.resolve(root,'.'+(name==='/'?'/index.html':name));if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  try{let body=fs.readFileSync(file);if(name==='/js/firebase.js')body=Buffer.from(body+mock);for(const [k,v] of headers)res.setHeader(k,v);res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end();}}).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const ctx=await browser.newContext({viewport:{width:1440,height:900}}),url='http://127.0.0.1:'+server.address().port;await ctx.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[],csp=[];page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(/Content Security Policy/i.test(m.text()))csp.push(m.text());});
  await page.goto(url);await page.locator('#serviceGrid .service-card').first().waitFor();

  // A forged browser session or a customer account never opens the admin.
  await page.evaluate(()=>{const s=JSON.stringify({role:'OWNER',email:'owner@example.test',expiresAt:Date.now()+1e7});localStorage.setItem('mox_admin_session_v3',s);sessionStorage.setItem('mox_admin_session_v3',s);location.hash='#admin';});
  await page.waitForTimeout(300);assert.equal(await page.locator('#adminView').isVisible(),false);
  await page.evaluate(async()=>{window.__user={email:'customer@example.test'};await __auth(__user);location.hash='#admin';});
  await page.waitForTimeout(300);assert.equal(await page.locator('#adminView').isVisible(),false);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('mox_admin_session_v3')),null);

  await page.evaluate(evil=>{
   const plan=getStoreCatalog().services.find(s=>s.id==='pubg').plans[0],base={timestamp:Date.now(),status:'pending',paymentMethod:'x',hasReceipt:false};
   window.__orders=[
    {...base,id:'MOX-HONEST-01',total:plan.price,items:[{serviceId:'pubg',planId:plan.id,serviceName:'ok',planLabel:plan.label,quantity:1,price:plan.price}]},
    {...base,id:'MOX-CHEAPER-1',total:1,items:[{serviceId:'pubg',planId:plan.id,serviceName:'cheap',planLabel:plan.label,quantity:1,price:1}]},
    {...base,id:'MOX-BROKEN-01',total:5,items:[null,7]},
    {...base,id:'MOX-SCRIPT-01',total:5,dateStr:evil,notes:evil,customerPhone:evil,customerAccount:evil,transferNumber:evil,paymentMethod:evil,hasReceipt:true,receipt:{dataUrl:'javascript:alert(1)',fileName:evil},items:[{serviceId:evil,planId:evil,serviceName:evil,planLabel:evil,quantity:evil,price:evil,fulfillment:[{label:evil,value:evil}]}]}];
  },evil);
  await page.evaluate(async()=>{window.__user={email:'owner@example.test'};await __auth(__user);location.hash='#admin';});
  await page.locator('#adminWorkspace').waitFor({state:'visible'});await page.waitForFunction(()=>window.MoxAdminAuth);
  await page.locator('[data-admin-tab=adminOrders]').click();
  await page.locator('[data-order-row]').nth(3).waitFor();
  const warning=id=>page.locator(`[data-order-row="${id}"] .order-price-alert`);
  assert.equal(await warning('MOX-HONEST-01').count(),0);
  assert.match(await warning('MOX-CHEAPER-1').textContent(),/أقل من سعر الموقع/);
  assert.match(await warning('MOX-BROKEN-01').textContent(),/غير سليمة/);
  for(const id of ['MOX-SCRIPT-01','MOX-BROKEN-01','MOX-CHEAPER-1']){
   await page.locator(`[data-order-row="${id}"] [data-order-action=view-details]`).click();await page.locator('#orderDetailsDialog').waitFor({state:'visible'});
   await page.evaluate(()=>document.getElementById('orderDetailsDialog').close());
  }
  assert.equal(await page.locator('img[src="x"]').count(),0);assert.equal(await page.evaluate(()=>window.__xss),undefined);
  // Every admin tab works under the production policy, including controls that once used inline handlers.
  for(const tab of await page.locator('[data-admin-tab]').all()){if(await tab.isVisible()){await tab.click();await page.waitForTimeout(120);}}
  await page.locator('[data-admin-tab=adminTexts]').click();
  const block=page.locator('.texts-section-block').first();await block.locator('.texts-section-header').click();assert.match(await block.getAttribute('class'),/collapsed/);assert.equal(await block.locator('.texts-cards-grid').isVisible(),false);
  await page.locator('[data-admin-tab=adminServices]').click();await page.locator('[data-edit-service=pubg]').click();await page.locator('#editorDialog').waitFor({state:'visible'});
  assert.deepEqual(errors,[]);assert.deepEqual(csp,[]);
  console.log('PASS: forged and customer sessions refused; hostile, broken and underpriced orders shown safely with warnings; no CSP violations under production headers.');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
