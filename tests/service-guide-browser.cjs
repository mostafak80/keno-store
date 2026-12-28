/* Google AI Pro and CapCut Pro: all six offers, the WhatsApp text, questions and links, on the service pages and in the
   store. Served with the real security headers; WhatsApp is stubbed, so nothing is sent. */
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('C:/Users/Mostafa/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(__dirname,'..'),rules=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8')).headers;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.webp':'image/webp','.png':'image/png'};
const mock=`
MoxFirebase.init=async()=>null;MoxFirebase.loadDesignSettings=async()=>null;MoxFirebase.fetchLiveCatalog=async()=>null;
MoxFirebase.listReviews=async()=>[];MoxFirebase.listReviewSubmissions=async()=>[];MoxFirebase.getOrders=async()=>[];
MoxFirebase.getCurrentUser=()=>window.__user||null;MoxFirebase.checkAdminAuthorization=async()=>({authorized:true,role:'EDITOR'});
MoxFirebase.onAuthStateChanged=async callback=>{window.__auth=callback;return()=>{}};
MoxFirebase.createOrder=async order=>{window.__saved=order;return{success:true,cloud:false}};
`;
const OFFERS={
 'google-ai-pro':{name:'Google AI Pro',best:'سنة كاملة',plans:[['شهر واحد',300,'300 ج.م'],['6 شهور',1450,'نحو 241.67 ج.م'],['سنة كاملة',2450,'نحو 204.17 ج.م']]},
 capcut:{name:'CapCut Pro',best:'3 شهور',plans:[['شهر واحد',220,'220 ج.م'],['3 شهور',480,'160 ج.م'],['6 شهور',1050,'175 ج.م']]}
};
const money=n=>n.toLocaleString('en-US');
const checkMessage=(href,offer,[label,price])=>{const url=new URL(href),text=url.searchParams.get('text');
 assert.equal(url.origin+url.pathname,'https://wa.me/201553881311');
 for(const part of [offer.name,`المدة: ${label}`,`السعر الإجمالي: ${money(price)} جنيه`])assert.ok(text.includes(part),`${part} missing in ${text}`);
 for(const other of offer.plans)if(other[0]!==label)assert.ok(!text.includes(`المدة: ${other[0]}`));};
(async()=>{
 const server=http.createServer((req,res)=>{const name=decodeURIComponent(req.url.split('?')[0]),file=path.resolve(root,'.'+(name.endsWith('/')?name+'index.html':name));if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  try{let body=fs.readFileSync(file);if(name==='/js/firebase.js')body=Buffer.from(body+mock);
   for(const rule of rules)if(new RegExp('^'+rule.source+'$').test(name))for(const h of rule.headers)if(h.key!=='Strict-Transport-Security')res.setHeader(h.key,h.value.replace('; upgrade-insecure-requests',''));
   res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end();}}).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const url='http://127.0.0.1:'+server.address().port,errors=[];
 try{
  await Promise.all([320,390,1280].map(async width=>{
   const ctx=await browser.newContext({viewport:{width,height:860}});
   await ctx.route('**/*',r=>{const u=r.request().url();return u.startsWith(url)?r.continue():u.startsWith('https://wa.me/')?r.fulfill({contentType:'text/html',body:'wa'}):r.abort();});
   const page=await ctx.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(/Content Security Policy/i.test(m.text())&&!/gstatic|googleapis|facebook|googletagmanager/.test(m.text()))errors.push(m.text());});
   const fits=async where=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&getComputedStyle(document.body).direction==='rtl'),`${where} overflows at ${width}`);
   for(const [id,offer] of Object.entries(OFFERS)){
    // The service page.
    await page.goto(`${url}/services/${id}/`);await fits(id);
    assert.equal(await page.locator('.sp-choice').count(),3);assert.equal(await page.locator('.sp-best').count(),1);
    assert.equal(await page.locator('.sp-choice.is-best .sp-choice-label').textContent(),offer.best);
    for(const plan of offer.plans){
     const card=page.locator('.sp-choice').filter({hasText:plan[0]});await card.click();
     assert.ok((await card.locator('.sp-choice-average').textContent()).startsWith(plan[2]+' في الشهر'));
     assert.equal(await page.locator('#spPickLabel').textContent(),plan[0]);assert.equal(await page.locator('#spPickPrice').textContent(),money(plan[1]));
     checkMessage(await page.locator('#spPickWa').getAttribute('href'),offer,plan);
    }
    await page.locator('.sp-choice input:checked').press('ArrowUp');assert.equal(await page.locator('#spPickLabel').textContent(),offer.plans[1][0],'arrow keys change the duration');
    const popup=ctx.waitForEvent('page');await page.locator('#spPickWa').click();const wa=await popup;await wa.waitForLoadState();checkMessage(wa.url(),offer,offer.plans[1]);await wa.close();
    assert.ok(await page.locator('.guide-faq summary').evaluateAll(els=>els.every(e=>e.childNodes.length===1)),'a question is one line of text');
    for(const question of await page.locator('.guide-faq details').all()){await question.locator('summary').click();assert.ok(await question.locator('p').isVisible());}
    await fits(id+' with open questions');
    const target=await page.locator('#spPickOrder').getAttribute('href');await page.locator('#spPickOrder').click();

    // The order sheet in the store, opened on the duration chosen on the page.
    await page.locator('#serviceDialog[open]').waitFor();
    assert.equal(target,`/#service/${id}/${await page.locator('.plan-option input:checked').getAttribute('value')}`);
    assert.equal(await page.locator('#selectedPlanLabel').textContent(),offer.plans[1][0]);
    assert.equal(await page.locator('#planGroups .mx-best').count(),1);assert.match(await page.locator('#planGroups .plan-option.is-best').textContent(),new RegExp('الأكثر توفيرًا[^]*'+offer.best));
    for(const plan of offer.plans){
     const row=page.locator('#planGroups .plan-option').filter({hasText:plan[0]});await row.click();
     assert.ok((await row.locator('.mx-plan-info').textContent()).startsWith(plan[2]+' في الشهر'));
     assert.equal(await page.locator('#footerDisplayPrice').textContent(),`${money(plan[1])} جنيه`);
     checkMessage(await page.locator('#guideWhatsApp').getAttribute('href'),offer,plan);
    }
    for(const block of await page.locator('#serviceGuide > details').all()){await block.locator('> summary').click();assert.ok(await block.locator('ul,ol,.guide-faq').first().isVisible());}
    assert.equal(await page.locator('#serviceGuide > details').count(),4);
    assert.ok(await page.locator('#serviceDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.querySelector('.mx-order-scroll').scrollWidth<=e.querySelector('.mx-order-scroll').clientWidth+1));
    // A full order carries the same service, duration and total.
    await page.evaluate(()=>{MoxOrder.openWhatsApp=link=>{window.__wa=link;return true;};});
    if(id==='google-ai-pro'){await page.locator('#orderButton').click();assert.equal(await page.evaluate(()=>window.__saved),undefined,'the Google email is required');await page.locator('#fulfill-account-email').fill('customer@example.test');}
    await page.locator('#orderButton').click();await page.waitForFunction(()=>window.__wa&&window.__saved);
    const text=new URL(await page.evaluate(()=>__wa)).searchParams.get('text'),last=offer.plans[2];
    assert.ok(text.includes(offer.name)&&text.includes(`العرض: ${last[0]}`)&&text.includes(`الإجمالي: ${money(last[1])} جنيه`),text);
    assert.equal(await page.evaluate(()=>__saved.total),last[1]);
   }
   // A link shared before Gemini moved opens Google AI Pro.
   await page.goto(`${url}/#service/gemini/gemini-2`);await page.reload();await page.locator('#serviceDialog[open]').waitFor();
   assert.match(await page.locator('#serviceDialog').textContent(),/Google AI Pro/);assert.equal(await page.locator('#planGroups .plan-option').count(),3);
   // Other services keep their sheet as it was.
   await page.goto(`${url}/#service/chatgpt`);await page.reload();await page.locator('#serviceDialog[open]').waitFor();
   assert.equal(await page.locator('#serviceGuide').isVisible(),false);assert.equal(await page.locator('#planGroups .mx-best').textContent(),'أوفر قيمة');
   await ctx.close();
  }));
  // Saving one of them from the admin keeps the features, steps and questions.
  const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(8000);await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
  await page.goto(url);await page.locator('#serviceGrid .service-card').first().waitFor();
  await page.evaluate(async()=>{window.__user={email:'editor@example.test'};await __auth(__user);location.hash='#admin';});
  await page.locator('#adminWorkspace').waitFor({state:'visible'});await page.waitForFunction(()=>typeof getAdminDraft==='function'&&getAdminDraft());await page.locator('#servicesTab').click();
  await page.locator('[data-edit-service="capcut"]').click();await page.locator('#serviceForm [name="name"]').fill('كاب كات — CapCut Pro');
  await page.locator('#saveServiceBtn').click();await page.waitForFunction(()=>!document.getElementById('editorDialog').open);
  const saved=await page.evaluate(()=>{const s=getAdminDraft().services.find(x=>x.id==='capcut');return{name:s.name,same:JSON.stringify(s.guide)===JSON.stringify(MOX_CATALOG.services.find(x=>x.id==='capcut').guide)};});
  assert.deepEqual(saved,{name:'كاب كات — CapCut Pro',same:true});
  assert.deepEqual(errors,[]);
  console.log('PASS: six offers with totals, averages, one badge per service, decoded WhatsApp messages, questions, order flow and admin save at 320/390/1280.');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
