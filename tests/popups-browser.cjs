/* Pop-ups: a blocked Google window explains itself, and WhatsApp opens in exactly one place. External requests are stubbed. */
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('C:/Users/Mostafa/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(__dirname,'..'),wa='https://wa.me/201553881311?text=hi';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css'};
const sdk={
 app:'export const getApps=()=>[],getApp=()=>({}),initializeApp=()=>({});',
 auth:`export const getAuth=()=>({currentUser:null}),onAuthStateChanged=(a,cb)=>{cb(null);return()=>{}},signOut=async()=>{};
  export class GoogleAuthProvider{setCustomParameters(){}}
  export const signInWithPopup=async()=>{throw Object.assign(new Error('Firebase: Error (auth/popup-blocked).'),{code:'auth/popup-blocked'})};`,
 firestore:'export const getFirestore=()=>({});'
};
(async()=>{
 const server=http.createServer((req,res)=>{const name=decodeURIComponent(req.url.split('?')[0]),file=path.resolve(root,'.'+(name==='/'?'/index.html':name));if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  try{const body=fs.readFileSync(file);res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end();}}).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const ctx=await browser.newContext({viewport:{width:1440,height:900}}),url='http://127.0.0.1:'+server.address().port+'/';
  await ctx.route('**/*',r=>{const u=r.request().url();if(u.startsWith(url))return r.continue();const m=u.match(/firebase-(app|auth|firestore)\.js$/);
   if(m)return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:sdk[m[1]]});
   if(u.startsWith('https://wa.me/'))return r.fulfill({contentType:'text/html',body:'wa'});return r.abort();});
  const page=await ctx.newPage();page.setDefaultTimeout(8000);
  const load=async()=>{await page.goto(url);await page.locator('#serviceGrid .service-card').first().waitFor();};
  const send=()=>page.evaluate(link=>{const b=document.createElement('button');b.id='probe';b.style.cssText='position:fixed;inset:0;z-index:2147483647';b.onclick=()=>{b.remove();MoxOrder.openWhatsApp(link);};document.body.append(b);},wa);

  await load();await page.locator('#headerGoogleLoginBtn').click();
  await page.waitForFunction(()=>/Pop-ups and redirects/.test(document.querySelector('#toast').textContent));
  assert.doesNotMatch(await page.locator('#toast').textContent(),/Firebase/);
  await page.waitForTimeout(5000);assert.equal(await page.locator('#toast').isVisible(),true,'long instructions stay readable');

  // Allowed: one new tab that cannot reach back, and the store stays where it was.
  await load();await send();const opened=ctx.waitForEvent('page');await page.locator('#probe').click();const tab=await opened;await tab.waitForURL(/wa\.me/);
  assert.equal(await tab.evaluate(()=>window.opener),null);await page.waitForTimeout(400);assert.equal(page.url(),url);assert.equal(ctx.pages().length,2);await tab.close();

  // Blocked: the same tab goes to WhatsApp, so the order is never lost.
  await page.evaluate(()=>{window.open=()=>null;});await send();await page.locator('#probe').click();await page.waitForURL(/wa\.me/);assert.equal(ctx.pages().length,1);
  console.log('popups: ok');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
