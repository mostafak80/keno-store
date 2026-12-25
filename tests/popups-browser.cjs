/* Pop-ups: a refused Google window falls back to a tab, and WhatsApp opens in exactly one place. External requests are stubbed. */
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('C:/Users/Mostafa/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(__dirname,'..'),wa='https://wa.me/201553881311?text=hi';
const rules=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8')).headers;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css'};
const sdk=handler=>({
 app:'export const getApps=()=>[],getApp=()=>({}),initializeApp=()=>({});',
 auth:`export const getAuth=()=>({currentUser:null}),onAuthStateChanged=(a,cb)=>{cb(null);return()=>{}},signOut=async()=>{};
  export class GoogleAuthProvider{setCustomParameters(){}}
  const fail=code=>Object.assign(new Error('Firebase: Error ('+code+').'),{code});
  export const signInWithPopup=async()=>{const w=window.open('${handler}','42','width=500');if(!w)throw fail('auth/popup-blocked');w.focus();
   try{return await new Promise((ok,no)=>{window.__finish=()=>ok({user:{uid:'u',email:'visitor@example.test',getIdToken:async()=>'t'}});const t=setInterval(()=>{if(w.closed){clearInterval(t);no(fail('auth/popup-closed-by-user'));}},100);});}finally{w.close();}};`,
 firestore:'export const getFirestore=()=>({});'
});
(async()=>{
 const server=http.createServer((req,res)=>{const name=decodeURIComponent(req.url.split('?')[0]),file=path.resolve(root,'.'+(name==='/'?'/index.html':name));if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  if(name==='/__/auth/handler'){res.setHeader('Content-Type','text/html');return res.end('google');} // stands in for Google, on another origin
  try{const body=fs.readFileSync(file);for(const rule of rules)if(new RegExp('^'+rule.source+'$').test(name))for(const h of rule.headers)if(h.key!=='Strict-Transport-Security')res.setHeader(h.key,h.value.replace('; upgrade-insecure-requests',''));
   res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end();}}).listen(0);
 await new Promise(r=>server.once('listening',r));
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const ctx=await browser.newContext({viewport:{width:1440,height:900}}),port=server.address().port,url='http://127.0.0.1:'+port+'/',handler='http://localhost:'+port+'/__/auth/handler?x=1';
  await ctx.route('**/*',r=>{const u=r.request().url();if(u.startsWith(url)||u===handler)return r.continue();const m=u.match(/firebase-(app|auth|firestore)\.js$/);
   if(m)return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:sdk(handler)[m[1]]});
   if(u.startsWith('https://wa.me/'))return r.fulfill({contentType:'text/html',body:'wa'});return r.abort();});
  const page=await ctx.newPage();page.setDefaultTimeout(8000);
  const load=async()=>{await page.goto(url);await page.locator('#serviceGrid .service-card').first().waitFor();};
  const send=()=>page.evaluate(link=>{const b=document.createElement('button');b.id='probe';b.style.cssText='position:fixed;inset:0;z-index:2147483647';b.onclick=()=>{b.remove();MoxOrder.openWhatsApp(link);};document.body.append(b);},wa);

  // window.open refused: Google opens in an ordinary tab that still belongs to the store, and closes itself after sign-in.
  const refuse=()=>page.evaluate(()=>{window.open=()=>null;}),login=()=>page.locator('#headerGoogleLoginBtn').click();
  const toast=pattern=>page.waitForFunction(p=>{const t=document.querySelector('#toast');return !t.hidden&&new RegExp(p).test(t.textContent);},pattern,{timeout:15000});
  await load();await refuse();let next=ctx.waitForEvent('page');await login();let google=await next;await google.waitForURL(handler);
  assert.equal(await google.evaluate(()=>!!window.opener),true,'the tab keeps its opener');assert.equal(page.url(),url);
  let gone=google.waitForEvent('close');await page.evaluate(()=>window.__finish());await gone;await toast('أهلاً بك');

  // Closing that tab cancels, and a second try works.
  await load();await refuse();
  next=ctx.waitForEvent('page');await login();google=await next;await google.waitForURL(handler);await google.close();await toast('تم إلغاء');
  next=ctx.waitForEvent('page');await login();google=await next;await google.waitForURL(handler);gone=google.waitForEvent('close');await page.evaluate(()=>window.__finish());await gone;

  // Even the tab refused: explain how to allow it, and keep the message up long enough to read.
  await load();await refuse();await page.evaluate(()=>{HTMLAnchorElement.prototype.click=()=>{};});await login();await toast('Pop-ups and redirects');
  assert.doesNotMatch(await page.locator('#toast').textContent(),/Firebase/);
  await page.waitForTimeout(5000);assert.equal(await page.locator('#toast').isVisible(),true,'long instructions stay readable');

  // The helper page alone does nothing but say so.
  const alone=await ctx.newPage();await alone.goto(url+'auth-window.html');assert.match(await alone.locator('#authWindowText').textContent(),/اقفل التبويب/);await alone.close();

  // Allowed: one new tab that cannot reach back, and the store stays where it was.
  await load();await send();const opened=ctx.waitForEvent('page');await page.locator('#probe').click();const tab=await opened;await tab.waitForURL(/wa\.me/);
  assert.equal(await tab.evaluate(()=>window.opener),null);await page.waitForTimeout(400);assert.equal(page.url(),url);assert.equal(ctx.pages().length,2);await tab.close();

  // Blocked: the same tab goes to WhatsApp, so the order is never lost.
  await page.evaluate(()=>{window.open=()=>null;});await send();await page.locator('#probe').click();await page.waitForURL(/wa\.me/);assert.equal(ctx.pages().length,1);
  console.log('popups: ok');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
