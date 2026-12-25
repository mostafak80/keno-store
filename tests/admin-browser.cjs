/* The whole admin panel with an in-memory cloud: publishing, orders, prices, sections, roles. External requests are blocked. */
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('C:/Users/Mostafa/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(__dirname,'..');
const mock=`
MoxFirebase.init=async()=>null;MoxFirebase.loadDesignSettings=async()=>null;MoxFirebase.isConfigured=()=>true;
MoxFirebase.fetchLiveCatalog=async()=>JSON.parse(sessionStorage.getItem('test-live')||'null');
MoxFirebase.listReviews=async()=>[];MoxFirebase.listReviewSubmissions=async()=>[];
MoxFirebase.getCurrentUser=()=>window.__user||null;MoxFirebase.getIdToken=async()=>'token';
MoxFirebase.checkAdminAuthorization=async()=>({authorized:true,role:sessionStorage.getItem('test-role')||'OWNER'});
MoxFirebase.onAuthStateChanged=async callback=>{window.__auth=callback;return()=>{}};
window.__log=[];window.__orders=JSON.parse(sessionStorage.getItem('test-orders')||'[]');
MoxFirebase.getOrders=async()=>{__log.push('getOrders');return __orders};
MoxFirebase.getOrder=async id=>__orders.find(o=>o.id===id)||null;
MoxFirebase.subscribeOrders=async callback=>{window.__push=()=>callback(__orders.map(o=>MoxOrder.normalizeOrder(o)));setTimeout(__push,20);return()=>{}};
MoxFirebase.updateOrderStatus=async(id,status)=>{__log.push('status '+id+' '+status);__orders.find(o=>o.id===id).status=status;return true};
MoxFirebase.deleteOrder=async id=>{__log.push('delete '+id);__orders=__orders.filter(o=>o.id!==id);return true};
MoxFirebase.publishCatalog=async catalog=>{__log.push('live copy');window.__live=catalog;return true};
MoxFirebase.saveDesignSettings=async()=>{__log.push('design');return true};
MoxFirebase.getCareDashboard=async()=>({events:[],requests:[],orders:[]});MoxFirebase.recordCareEvent=async()=>true;MoxFirebase.signOut=async()=>{sessionStorage.setItem('test-signed-out','1')};
`;
(async()=>{
 let publish={status:200,body:{ok:true,sha:'s1'}};const published=[];
 const server=http.createServer((req,res)=>{const name=req.url.split('?')[0];
  if(name==='/api/publish'){let body='';req.on('data',d=>body+=d);req.on('end',()=>{published.push(JSON.parse(body));res.writeHead(publish.status,{'Content-Type':'application/json'});res.end(JSON.stringify(publish.body));});return;}
  const file=path.resolve(root,'.'+(name==='/'?'/index.html':name));if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  try{let body=fs.readFileSync(file);if(file.endsWith(path.join('js','firebase.js')))body=Buffer.from(body+mock);res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end();}}).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 const url='http://127.0.0.1:'+server.address().port,errors=[];
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const enter=async(page,hash='#admin')=>{await page.evaluate(async hash=>{window.__user={email:'owner@example.test'};await __auth(__user);location.hash=hash;},hash);await page.locator('#adminWorkspace').waitFor({state:'visible'});await page.waitForFunction(()=>typeof getAdminDraft==='function'&&getAdminDraft()&&window.MoxAdminAuth);};
 const open=async()=>{const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});await ctx.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());const page=await ctx.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.locator('#serviceGrid .service-card').first().waitFor();return page;};
 const price=(page,service,index=0)=>page.evaluate(([service,index])=>getAdminDraft().services.find(s=>s.id===service).plans[index].price,[service,index]);
 const tab=(page,name)=>page.locator(`[data-admin-tab=${name}]`).click();
 const yes=page=>page.locator('#confirmAccept').click();
 const publishNow=async page=>{await page.locator('#publishButton').click();await page.locator('#confirmDialog').waitFor({state:'visible'});const text=await page.locator('#confirmText').textContent();await yes(page);return text;};

 const prices=async()=>{ // Inline prices, sections, payments and publishing
  const page=await open();await enter(page);
  assert.equal(await page.locator('#adminTitle').textContent(),'الطلبات');assert(await page.locator('.site-header').isHidden(),'the store header does not cover the admin');
  assert(await page.locator('#publishButton').isDisabled());assert.match(await page.locator('#draftStatus').textContent(),/منشورة/);
  await tab(page,'adminServices');await page.locator('#viewAllPlansBtn').click();
  const before=await price(page,'pubg'),input=page.locator('[data-master-price]').first(),ref=(await input.getAttribute('data-master-price')).split(':');assert.equal(ref[0],'pubg');
  await input.fill('0');await input.dispatchEvent('change');assert.equal(await price(page,'pubg'),before,'a zero price is refused');
  await input.fill(String(before+5));await input.press('Enter');await page.waitForFunction(p=>getAdminDraft().services.find(s=>s.id==='pubg').plans[0].price===p,before+5);
  assert.match(await page.locator('#draftStatus').textContent(),/ما اتنشر/);

  // The site changed elsewhere: neither copy may be overwritten.
  publish={status:409,body:{error:'conflict'}};const list=await publishNow(page);assert.match(list,new RegExp(String(before+5)),'the confirmation names the new price');
  await page.waitForFunction(()=>/اتحدّث من مكان تاني/.test(document.querySelector('#adminMessage').textContent));
  assert.deepEqual(await page.evaluate(()=>__log.filter(x=>x==='live copy')),[]);assert.equal(await price(page,'pubg'),before+5,'the edit is kept');
  publish={status:200,body:{ok:true,sha:'s1'}};await publishNow(page);await page.waitForFunction(()=>window.__live);
  assert.equal(await page.evaluate(()=>__live.services.find(s=>s.id==='pubg').plans[0].price),before+5);assert.equal(published.length,2);assert.ok(published[1].baseUpdatedAt);
  await page.waitForFunction(()=>/منشورة/.test(document.querySelector('#draftStatus').textContent));

  // Categories
  await tab(page,'adminCategories');await page.locator('#addCategoryButton').click();await page.locator('#catNameInput').fill('قسم تجريبي');await page.locator('#catIdInput').fill('test-cat');await page.locator('#categoryForm button[type=submit]').click();
  await page.waitForFunction(()=>getAdminDraft().categories.some(c=>c.id==='test-cat'));
  const row=page.locator('#adminCategoriesBody tr',{hasText:'test-cat'});await row.locator('.is-danger').click();await yes(page);await page.waitForFunction(()=>!getAdminDraft().categories.some(c=>c.id==='test-cat'));
  // Payments
  await tab(page,'adminPayments');await page.locator('#addPaymentButton').click();await page.locator('#pmNameInput').fill('وسيلة تجريبية');await page.locator('#pmIdInput').fill('test-pay');await page.locator('#pmNumberInput').fill('01000000000');await page.locator('#paymentForm button[type=submit]').click();
  await page.waitForFunction(()=>getAdminDraft().paymentMethods.some(p=>p.id==='test-pay'));await page.locator('[data-move-pm-up="test-pay"]').click();
  assert.notEqual(await page.evaluate(()=>getAdminDraft().paymentMethods.at(-1).id),'test-pay');
  await page.locator('#adminPaymentsBody tr',{hasText:'وسيلة تجريبية'}).locator('.is-danger').click();await yes(page);await page.waitForFunction(()=>!getAdminDraft().paymentMethods.some(p=>p.id==='test-pay'));
  // Services: order, new offer, copy, delete, and a required field hidden in a folded section
  await tab(page,'adminServices');await page.locator('#viewServicesBtn').click();const second=await page.evaluate(()=>getAdminDraft().services[1].id);await page.locator(`[data-move-service="${second}"][data-dir=up]`).click();assert.equal(await page.evaluate(()=>getAdminDraft().services[0].id),second);
  await page.locator('[data-edit-service=netflix]').click();const count=await page.evaluate(()=>getAdminDraft().services.find(s=>s.id==='netflix').plans.length);
  await page.locator('#addPlanButton').click();await page.locator('#planLabelInput').fill('عرض تجريبي');await page.locator('#planPriceInput').fill('77');await page.locator('#planGroupInput').fill('تجربة');await page.locator('#savePlanBtn').click();await page.locator('#planDialog').waitFor({state:'hidden'});
  await page.evaluate(()=>{document.querySelector('#serviceForm [name=mark]').value='';});await page.locator('#saveServiceBtn').click();
  assert.equal(await page.locator('#editorDialog .editor-section').first().evaluate(e=>e.open),true,'the folded section opens to show the missing field');
  await page.locator('#serviceForm [name=mark]').fill('NETFLIX');await page.locator('#saveServiceBtn').click();await page.locator('#editorDialog').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>getAdminDraft().services.find(s=>s.id==='netflix').plans.length),count+1);
  const total=await page.evaluate(()=>getAdminDraft().services.length);await page.locator('[data-edit-service=netflix]').click();await page.locator('#cloneServiceButton').click();await page.waitForTimeout(200);
  if(await page.locator('#confirmDialog').isVisible())await yes(page);if(await page.locator('#editorDialog').isVisible())await page.locator('#saveServiceBtn').click();
  await page.waitForFunction(n=>getAdminDraft().services.length===n+1,total);
  // Texts and backup
  await tab(page,'adminTexts');const text=page.locator('.text-field-input[data-content-setting]').first(),original=await text.inputValue();await text.fill('كلام جديد');await page.locator('#textsSaveAllBtn').click();
  assert(await page.evaluate(()=>Object.values(getAdminDraft().settings.content).includes('كلام جديد')));
  await page.locator('#textsResetAllBtn').click();await yes(page);await page.waitForFunction(()=>!Object.values(getAdminDraft().settings.content).includes('كلام جديد'));assert.equal(await page.locator('.text-field-input[data-content-setting]').first().inputValue(),original);
  assert.equal(await page.evaluate(()=>JSON.stringify(getAdminDraft().settings).includes('MOX10')),false,'no invented discount text');
  await tab(page,'adminBackup');const [file]=await Promise.all([page.waitForEvent('download'),page.locator('#exportJson').click()]);const saved=JSON.parse(fs.readFileSync(await file.path(),'utf8'));assert.equal((saved.services||saved.catalog?.services).length,total+1);
  await page.locator('#discardDraft').click();await yes(page);await page.waitForFunction(n=>getAdminDraft().services.length===n,total);assert.equal(await price(page,'pubg'),before+5,'discarding returns to what is published');
  // Row actions stay in view on every common laptop width.
  for(const width of [1024,1280,1366,1440]){await page.setViewportSize({width,height:900});
   for(const [name,view] of [['adminOrders'],['adminServices','#viewServicesBtn'],['adminServices','#viewAllPlansBtn'],['adminPayments'],['adminCategories']]){const button=page.locator(`[data-admin-tab=${name}]`);if(width>1335)await button.click();else{await page.locator('#adminMenuBtn').click();await button.click();await page.locator('#adminSide').waitFor({state:'hidden'});}if(view)await page.locator(view).click();
    assert.deepEqual(await page.evaluate(name=>[...document.querySelectorAll('#'+name+' :is(.table-container,.plans-table-wrapper)')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.scrollWidth+'>'+e.clientWidth),name),[],width+' '+name+' '+(view||''));}}
  // Every show/hide switch in the settings hides its part of the store.
  await tab(page,'adminSettings');await page.locator('[data-section-setting]').first().locator('xpath=ancestor::details[1]').locator('summary').click();
  const parts=await page.locator('[data-section-setting]').evaluateAll(els=>els.map(e=>e.dataset.sectionSetting));for(const box of await page.locator('[data-section-setting]').all())await box.uncheck();
  await page.locator('#settingsForm button[type=submit]').click();await page.locator('#previewDraft').click();await page.locator('#returnFromPreview').waitFor({state:'visible'});
  const selectors={announcement:'.announcement',header:'.site-header',cartButton:'#headerCartBtn, #mobileCartBtn',heroTags:'.hero-tags',catalogToolbar:'.catalog-toolbar',customBanner:'.custom-banner',footer:'.site-footer'};
  assert.deepEqual(await page.evaluate(([parts,selectors])=>parts.filter(id=>{const els=[...document.querySelectorAll(selectors[id]||'#'+id)];return !els.length||els.some(e=>!e.hidden);}),[parts,selectors]),[]);
  await page.locator('#returnFromPreview').click();await page.locator('#adminWorkspace').waitFor({state:'visible'});await tab(page,'adminBackup');await page.locator('#discardDraft').click();await yes(page);await page.waitForFunction(()=>getAdminDraft().settings.sectionVisibility?.footer!==false);
  // Design controls apply at once and are wired once even after coming back to the admin.
  await tab(page,'adminDesign');await page.evaluate(()=>{location.hash='';});await page.locator('#storefront').waitFor({state:'visible'});await enter(page);await tab(page,'adminDesign');
  await page.locator('#designFontScale').fill('110');assert.equal(await page.evaluate(()=>MoxDesign.current().fontScale),110);await page.locator('#designSaveBtn').click();await page.waitForFunction(()=>/اتنشر/.test(document.querySelector('#designSaveMsg').textContent));
  assert.equal(await page.evaluate(()=>__log.filter(x=>x==='design').length),1);
  await page.context().close();
 };

 const stale=async()=>{ // An old draft on this device meets a newer published catalog.
  const page=await open();await enter(page);const old=await price(page,'pubg'),netflix=await price(page,'netflix');
  await page.evaluate(()=>{getAdminDraft().services.find(s=>s.id==='netflix').plans[0].price+=9;saveAdminDraft();
   const next=JSON.parse(JSON.stringify(window.MOX_CATALOG));next.updatedAt=new Date(Date.now()+6e4).toISOString();next.services.find(s=>s.id==='pubg').plans[0].price+=50;sessionStorage.setItem('test-live',JSON.stringify(next));});
  await page.reload();await page.locator('#serviceGrid .service-card').first().waitFor();await enter(page);
  assert.equal(await price(page,'pubg'),old+50,'the newer published price wins over the untouched old draft');assert.equal(await price(page,'netflix'),netflix+9,'the unpublished edit survives');
  await page.context().close();
 };

 const orders=async()=>{
  const page=await open();
  await page.evaluate(()=>{const plan=getStoreCatalog().services.find(s=>s.id==='pubg').plans[0],mk=(id,status,ago)=>({id,status,timestamp:Date.now()-ago*36e5,total:plan.price,paymentMethod:'فودافون كاش',customerPhone:'201000000000',hasReceipt:false,items:[{serviceId:'pubg',planId:plan.id,serviceName:'ببجي',planLabel:plan.label,quantity:1,price:plan.price}]});sessionStorage.setItem('test-orders',JSON.stringify([mk('MOX-A1','pending',1),mk('MOX-B2','paid',3),mk('MOX-C3','delivered',30)]));});
  await page.reload();await page.locator('#serviceGrid .service-card').first().waitFor();await enter(page);await page.locator('[data-order-row]').nth(2).waitFor();
  assert.equal(await page.locator('#adminOrdersBadge').textContent(),'1');
  const reads=await page.evaluate(()=>__log.filter(x=>x==='getOrders').length);const search=page.locator('#adminOrders input[type=search]');
  await search.pressSequentially('MOX-B2');await page.waitForFunction(()=>document.querySelectorAll('[data-order-row]').length===1);assert.equal(await page.evaluate(()=>__log.filter(x=>x==='getOrders').length),reads,'searching never re-reads the cloud');
  await search.fill('لا يوجد');await page.locator('#adminOrdersEmptyState').waitFor({state:'visible'});await search.fill('');await page.locator('[data-order-row]').nth(2).waitFor();
  await page.locator('[data-order-row=MOX-A1] select').selectOption('delivered');await page.waitForFunction(()=>__log.includes('status MOX-A1 delivered'));await page.waitForFunction(()=>document.querySelector('[data-order-row=MOX-A1]').dataset.status==='delivered');assert(await page.locator('#adminOrdersBadge').isHidden());
  await page.locator('[data-order-row=MOX-B2] [data-order-action=view-details]').click();await page.locator('#orderDetailsDialog').waitFor({state:'visible'});await page.locator('#orderModalStatusSelect').selectOption('processing');await page.waitForFunction(()=>__log.includes('status MOX-B2 processing'));await page.locator('[data-close-dialog=orderDetailsDialog]').first().click();
  await page.locator('[data-order-row=MOX-C3] [data-order-action=delete-order]').click();await page.locator('#confirmCancel').click();assert.equal(await page.evaluate(()=>__orders.length),3);
  await page.locator('[data-order-row=MOX-C3] [data-order-action=delete-order]').click();await yes(page);await page.waitForFunction(()=>__log.includes('delete MOX-C3')&&document.querySelectorAll('[data-order-row]').length===2);
  // A new order appears by itself.
  await page.evaluate(()=>{__orders=[{...__orders[0],id:'MOX-NEW',status:'pending',timestamp:Date.now()},...__orders];__push();});await page.locator('[data-order-row=MOX-NEW]').waitFor();assert.equal(await page.locator('#adminOrdersBadge').textContent(),'1');
  // The section stays in the address after a refresh, and signing out with nothing unsaved needs no question.
  await tab(page,'adminPayments');assert.match(await page.evaluate(()=>location.hash),/adminPayments/);
  await page.locator('#logoutButton').click();await page.waitForFunction(()=>sessionStorage.getItem('test-signed-out'));assert(await page.locator('#confirmDialog').isHidden());await page.locator('#adminWorkspace').waitFor({state:'hidden'});
  await page.context().close();
 };

 const roles=async()=>{
  for(const role of ['EDITOR','VIEWER']){
   const page=await open();await page.evaluate(role=>sessionStorage.setItem('test-role',role),role);await enter(page);
   for(const id of ['paymentsTab','settingsTab','designTab'])assert(await page.locator('#'+id).isHidden(),role+' '+id);
   await page.evaluate(()=>{getAdminDraft().services[0].plans[0].price+=1;saveAdminDraft();});assert(!(await page.locator('#publishButton').isVisible())||await page.locator('#publishButton').isDisabled(),role+' cannot publish');
   await page.context().close();
  }
 };
 try{await Promise.all([prices(),stale(),orders(),roles()]);
  assert.deepEqual(errors,[]);
  console.log('PASS: inline prices, conflict-safe publishing, old drafts, categories, payments, offers, texts, backup, design, live orders, address, sign-out and roles; no page errors.');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
