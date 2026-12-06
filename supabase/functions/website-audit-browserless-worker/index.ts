import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
function isPublicIPv4(value: string): boolean {
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a,b,c] = parts;
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0 && c <= 255) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}
function isPublicIP(value: string): boolean {
  const ip = value.toLowerCase();
  if (ip.includes(":")) {
    const first = parseInt(ip.split(":")[0] || "0", 16);
    return first >= 0x2000 && first <= 0x3fff &&
      !ip.startsWith("2001:db8:") && !ip.startsWith("2001:10:") &&
      !ip.startsWith("2001:20:") && !ip.startsWith("2002:");
  }
  return isPublicIPv4(ip);
}
async function assertPublicHostname(hostname: string): Promise<void> {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      host.endsWith(".internal") || host.endsWith(".test") || host.endsWith(".invalid") ||
      host === "metadata.google.internal" || host.includes(":")) {
    throw new Error("Website Lab blocked a local, private, or unsupported host.");
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    if (!isPublicIPv4(host)) throw new Error("Website Lab blocked a private or reserved IP address.");
    return;
  }
  const results = await Promise.allSettled([
    Deno.resolveDns(host, "A"),
    Deno.resolveDns(host, "AAAA")
  ]);
  const addresses = results.flatMap(result => result.status === "fulfilled" ? result.value : []);
  if (!addresses.length) throw new Error("Website Lab could not resolve the target to a public IP address.");
  if (addresses.some(address => !isPublicIP(String(address)))) {
    throw new Error("Website Lab blocked a hostname that resolves to a private or reserved IP address.");
  }
}
const browserCode = `export default async ({page,context}) => {
 const started=Date.now(), errors=Array.isArray(context.previousErrors)?context.previousErrors.slice(0,30):[], failedRequests=Array.isArray(context.previousFailedRequests)?context.previousFailedRequests.slice(0,30):[], abortedRequests=Array.isArray(context.previousAbortedRequests)?context.previousAbortedRequests.slice(0,50):[], screenshots={}; for(const [name,url] of Object.entries(context.previousScreenshotUrls&&typeof context.previousScreenshotUrls==="object"?context.previousScreenshotUrls:{})){if(typeof name==="string"&&typeof url==="string"&&/^https:\\/\\//i.test(url))screenshots[name.replace(/\\.jpg$/i,"")]=url;} let authAttempted=false,authSucceeded=false,challenge=false,authLoginUrl=null,authDestinationUrl=null; const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const publicHostCache=new Map();
 const allowedDomains=(Array.isArray(context.allowedDomains)?context.allowedDomains:[]).map(value=>String(value).toLowerCase());
 const isPublicIPv4=ip=>{const p=ip.split(".").map(Number);if(p.length!==4||p.some(x=>!Number.isInteger(x)||x<0||x>255))return false;const[a,b,c]=p;return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===192&&b===0&&(c===0||c===2))||(a===192&&b===88&&c===99)||(a===198&&(b===18||b===19))||(a===198&&b===51&&c===100)||(a===203&&b===0&&c===113));};
 const isPublicIP=ip=>{ip=String(ip).toLowerCase();if(ip.includes(":")){const first=parseInt(ip.split(":")[0]||"0",16);return first>=0x2000&&first<=0x3fff&&!ip.startsWith("2001:db8:")&&!ip.startsWith("2001:10:")&&!ip.startsWith("2001:20:")&&!ip.startsWith("2002:");}return isPublicIPv4(ip);};
 const isPublicHost=async hostname=>{
  const host=String(hostname||"").toLowerCase().replace(/\\.$/,"");
  if(!host||host==="localhost"||host.endsWith(".localhost")||host.endsWith(".local")||host.endsWith(".internal")||host.endsWith(".test")||host.endsWith(".invalid")||host==="metadata.google.internal"||host.includes(":"))return false;
  if(/^\\d{1,3}(?:\\.\\d{1,3}){3}$/.test(host))return isPublicIPv4(host);
  const cached=publicHostCache.get(host);if(cached&&cached.expires>Date.now())return cached.ok;
  try{
   const answers=[];
   for(const type of ["A","AAAA"]){
    const response=await fetch("https://cloudflare-dns.com/dns-query?name="+encodeURIComponent(host)+"&type="+type,{headers:{accept:"application/dns-json"},signal:AbortSignal.timeout(3500)});
    if(!response.ok)throw new Error("DNS safety check unavailable");
    const body=await response.json();
    for(const answer of body.Answer||[])if(answer.type===(type==="A"?1:28))answers.push(String(answer.data||""));
   }
   const ok=answers.length>0&&answers.every(isPublicIP);
   publicHostCache.set(host,{ok,expires:Date.now()+60_000});return ok;
  }catch{return false;}
 };
 await page.setBypassServiceWorker(true).catch(()=>{});
 await page.evaluateOnNewDocument(()=>{window.__autonomiqVitals={lcp:null,cls:0};try{new PerformanceObserver(list=>{const entry=list.getEntries().at(-1);if(entry)window.__autonomiqVitals.lcp=Math.round(entry.startTime);}).observe({type:"largest-contentful-paint",buffered:true});new PerformanceObserver(list=>{for(const entry of list.getEntries())if(!entry.hadRecentInput)window.__autonomiqVitals.cls+=entry.value;}).observe({type:"layout-shift",buffered:true});}catch{}});
 await page.evaluateOnNewDocument(()=>{
  for(const name of ["RTCPeerConnection","webkitRTCPeerConnection"]){
   try{Object.defineProperty(window,name,{value:undefined,writable:false,configurable:false});}catch{}
  }
  try{Object.defineProperty(window,"open",{value:()=>null,writable:false,configurable:false});}catch{}
 });
 page.on("popup",popup=>popup.close().catch(()=>{}));
 await page.setRequestInterception(true);
 page.on("request",async request=>{
  try{
   const parsed=new URL(request.url());
   if(!["http:","https:"].includes(parsed.protocol))return await request.abort("blockedbyclient");
   if(request.resourceType()==="websocket")return await request.abort("blockedbyclient");
   if(!allowedDomains.includes(parsed.hostname.toLowerCase()))return await request.abort("blockedbyclient");
   if(!await isPublicHost(parsed.hostname))return await request.abort("blockedbyclient");
   return await request.continue();
  }catch{return await request.abort("blockedbyclient").catch(()=>{});}
 });
 page.on("console",m=>{
  if(m.type()!=="error"||errors.length>=30)return;
  const message=String(m.text()).slice(0,400);
  if(!authSucceeded&&(/\\b401\\b|status of 401/i.test(message)))return;
  errors.push(message);
 });
 page.on("pageerror",e=>{if(errors.length<30)errors.push(String(e.message||e).slice(0,400));});
 page.on("response",r=>{
  if(authSucceeded&&r.status()>=400&&errors.length<30){
   const detail="HTTP "+r.status()+" "+r.request().method()+" "+r.url().slice(0,700);
   if(!errors.some(item=>item.includes(r.url())))errors.push(detail);
  }
 });
 page.on("requestfailed",r=>{
  const error=String(r.failure()?.errorText||"failed").slice(0,200);
  const resourceType=r.resourceType();
  const entry={url:r.url().slice(0,1000),error,resourceType};
  if(error==="net::ERR_ABORTED"&&["image","stylesheet","font","document"].includes(resourceType)){
   if(abortedRequests.length<50)abortedRequests.push(entry);
   return;
  }
  if(failedRequests.length<30)failedRequests.push(entry);
 });
 const safeText=async()=>await page.evaluate(()=>document.body?.innerText?.slice(0,8000)||"");
 const waitForAppReady=async(label=null)=>{
  await page.waitForFunction(()=>document.readyState!=="loading"&&!!document.body&&(document.body.innerText||"").trim().length>20,{timeout:15000}).catch(()=>null);
  await sleep(900);
  if(label){
   await page.waitForFunction(wanted=>{
    const norm=value=>String(value||"").replace(/\\s+/g," ").trim().toLowerCase();
    const selectors='aside button,aside a,.side-nav button,.side-nav a,.sidebar button,.sidebar a,[data-sidebar] button,[data-sidebar] a,[class*=sidebar] button,[class*=sidebar] a';
    return Array.from(document.querySelectorAll(selectors)).some(item=>norm(item.innerText||item.getAttribute("aria-label")||item.getAttribute("title"))===norm(wanted)&&!!(item.offsetWidth||item.offsetHeight||item.getClientRects().length)&&!item.disabled);
   },{timeout:10000},label).catch(()=>null);
  }
 };
 const captureScreenshot=async(options={})=>{
  const originalStyles=await page.evaluate(()=>{
   const selectors='input[type="password"],input[type="email"],input[autocomplete="username"],input[autocomplete="current-password"],input[autocomplete="email"],input[name*="password" i],input[name*="email" i],input[name*="username" i]';
   return Array.from(document.querySelectorAll(selectors)).map((element,index)=>({index,style:element.getAttribute("style")}));
  }).catch(()=>[]);
  await page.evaluate(()=>{
   const selectors='input[type="password"],input[type="email"],input[autocomplete="username"],input[autocomplete="current-password"],input[autocomplete="email"],input[name*="password" i],input[name*="email" i],input[name*="username" i]';
   document.querySelectorAll(selectors).forEach(element=>{
    element.style.setProperty("color","transparent","important");
    element.style.setProperty("text-shadow","none","important");
    element.style.setProperty("-webkit-text-security","disc","important");
    element.style.setProperty("caret-color","transparent","important");
   });
  }).catch(()=>null);
  const shot=await page.screenshot(options).catch(()=>null);
  await page.evaluate(styles=>{
   const selectors='input[type="password"],input[type="email"],input[autocomplete="username"],input[autocomplete="current-password"],input[autocomplete="email"],input[name*="password" i],input[name*="email" i],input[name*="username" i]';
   const elements=Array.from(document.querySelectorAll(selectors));
   for(const item of styles||[]){const element=elements[item.index];if(!element)continue;if(item.style===null)element.removeAttribute("style");else element.setAttribute("style",item.style);}
  },originalStyles).catch(()=>null);
  return shot;
 };
 const persistedScreenshotNames=new Set(Object.keys(context.previousScreenshotUrls&&typeof context.previousScreenshotUrls==="object"?context.previousScreenshotUrls:{}).map(name=>name.replace(/\\.jpg$/i,"")+".jpg"));
 const sendProgress=async(payload)=>{
  if(!context.progressUrl||!context.progressToken)return {ok:false,error:"Progress endpoint or token was not supplied."};
  try{
   const safePayload={...payload};
   const targetOrigin=new URL(context.targetUrl).origin;
   if(typeof safePayload.pageUrl!=="string")safePayload.pageUrl=context.targetUrl;
   else{
    try{
     const candidate=new URL(safePayload.pageUrl);
     if(candidate.origin!==targetOrigin){
      safePayload.pageUrl=context.targetUrl;
      safePayload.detail=(String(safePayload.detail||"")+" Browser location was outside the audited origin; the page-level evidence retains the inspected destination.").slice(0,500);
     }
    }catch{safePayload.pageUrl=context.targetUrl;}
   }
   const result=await page.evaluate(async ({url,payload})=>{
    const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),mode:"cors",credentials:"omit"});
    const body=await response.text();
    return {status:response.status,ok:response.ok,body:body.slice(0,300)};
   },{url:context.progressUrl,payload:safePayload});
   if(result.ok&&safePayload.screenshotBase64&&safePayload.screenshotName){
    try{if(JSON.parse(result.body||"{}").screenshotUpdated===true)persistedScreenshotNames.add(safePayload.screenshotName+".jpg");}catch{}
   }
   return result;
  }catch(error){return {ok:false,error:String(error?.message||error).slice(0,300)};}
 };
 const flushScreenshotEvidence=async()=>{
  const entries=Object.entries(screenshots);
  for(let index=0;index<entries.length;index++){
   const [name,base64]=entries[index];
   if(!base64||persistedScreenshotNames.has(name+".jpg"))continue;
   const result=await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"saving_evidence",progress:Math.min(93,82+Math.round(10*(index+1)/Math.max(1,entries.length))),label:"Persisting screenshot evidence · "+(index+1)+"/"+entries.length,detail:"Saving a captured browser screenshot to private audit storage before report generation.",pageUrl:context.targetUrl,screenshotName:name,screenshotBase64:base64});
   if(!result.ok)progressProbe.screenshotFlushError={name,status:result.status||null,error:result.error||result.body||"Upload failed"};
  }
 };
 let progressProbe={configured:!!(context.progressUrl&&context.progressToken)};
 if(progressProbe.configured){
  try{
   progressProbe.channel=await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"launching_browser",progress:8,label:"Live browser progress channel connected",detail:"The managed Chromium session is connected to the live evidence stream.",pageUrl:page.url()});
  }catch(error){progressProbe.channel={ok:false,error:String(error?.message||error).slice(0,300)};}
 }
 const visiblePasswordField=async()=>{const field=await page.$('input[type="password"]').catch(()=>null);if(field&&await field.isVisible().catch(()=>false))return field;return null;};
 const pauseForLogin=async(message)=>{
  authLoginUrl=page.url();
  await page.evaluate(()=>{document.querySelectorAll('input[type="password"]').forEach(e=>{e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));});document.querySelectorAll('input[type="email"],input[autocomplete="username"],input[autocomplete="email"],input[name*="user" i],input[name*="email" i]').forEach(e=>{e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));});}).catch(()=>{});
  const screenshotBase64=await captureScreenshot({type:"jpeg",quality:88,encoding:"base64",fullPage:false}).catch(()=>null);
  if(context.progressUrl&&context.progressToken&&screenshotBase64)await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"authenticating",progress:20,label:"Sign-in required on a discovered page",detail:"Chromium reached a protected destination. The audit is paused for secure credentials; no password or username value is included in the screenshot.",pageUrl:authLoginUrl,screenshotName:"login-page",screenshotBase64});
  return {requiresAuthentication:true,authMessage:message,title:await page.title().catch(()=>"Sign-in required"),url:authLoginUrl,authAttempted,screenshotBase64};
 };
 const initialUrl=context.auth?.loginUrl||context.targetUrl;
 // Keep the verified website session in Supabase Vault between isolated Browserless batches.
 await page.setViewport({width:1440,height:900,deviceScaleFactor:1});
 await page.setBypassCSP(true).catch(()=>{});
 const captureBrowserState=async()=>{
  try{
   const cookies=await page.cookies(context.targetUrl);
   const safeCookies=(Array.isArray(cookies)?cookies:[]).filter(cookie=>/(auth|session|token|sid|sess|identity|login)/i.test(String(cookie.name||""))).slice(0,30).map(cookie=>({name:cookie.name,value:String(cookie.value||"").slice(0,2048),domain:cookie.domain,path:cookie.path,expires:cookie.expires,httpOnly:cookie.httpOnly,secure:cookie.secure,sameSite:cookie.sameSite}));
   const storage=await page.evaluate(()=>({
    localStorage:Object.entries(localStorage).filter(([key])=>/(auth|session|token|supabase|login|identity|credential)/i.test(key)).slice(0,30).map(([key,value])=>[key,String(value).slice(0,2048)]),
    sessionStorage:Object.entries(sessionStorage).filter(([key])=>/(auth|session|token|supabase|login|identity|credential)/i.test(key)).slice(0,30).map(([key,value])=>[key,String(value).slice(0,2048)])
   }));
   return {origin:new URL(context.targetUrl).origin,cookies:safeCookies,localStorage:Array.isArray(storage.localStorage)?storage.localStorage:[],sessionStorage:Array.isArray(storage.sessionStorage)?storage.sessionStorage:[]};
  }catch{return null;}
 };
 let restoredSession=false;
 const savedBrowserState=context.auth?.browserState;
 if(savedBrowserState&&typeof savedBrowserState==="object"){
  try{
   const savedCookies=Array.isArray(savedBrowserState.cookies)?savedBrowserState.cookies.filter(cookie=>cookie&&typeof cookie.name==="string"&&typeof cookie.value==="string").slice(0,30).map(cookie=>({name:cookie.name,value:cookie.value,domain:cookie.domain,path:cookie.path,expires:cookie.expires,httpOnly:cookie.httpOnly,secure:cookie.secure,sameSite:cookie.sameSite})):[]; 
   if(savedCookies.length)await page.setCookie(...savedCookies);
   const localEntries=Array.isArray(savedBrowserState.localStorage)?savedBrowserState.localStorage.slice(0,100):[];
   const sessionEntries=Array.isArray(savedBrowserState.sessionStorage)?savedBrowserState.sessionStorage.slice(0,100):[];
   if((localEntries.length||sessionEntries.length)&&typeof page.evaluateOnNewDocument==="function"){
    await page.evaluateOnNewDocument(state=>{
     if(state.origin&&location.origin!==state.origin)return;
     try{for(const [key,value] of state.localStorage||[])if(typeof key==="string"&&typeof value==="string")localStorage.setItem(key,value);}catch{}
     try{for(const [key,value] of state.sessionStorage||[])if(typeof key==="string"&&typeof value==="string")sessionStorage.setItem(key,value);}catch{}
    },{origin:savedBrowserState.origin||new URL(context.targetUrl).origin,localStorage:localEntries,sessionStorage:sessionEntries});
   }
   await page.goto(context.targetUrl,{waitUntil:"domcontentloaded",timeout:30000});
   await waitForAppReady();
   const sessionEvidence=await page.evaluate(()=>{
    const visible=element=>!!(element&&(element.offsetWidth||element.offsetHeight||element.getClientRects().length));
    const passwordVisible=Array.from(document.querySelectorAll('input[type="password"]')).some(visible);
    const keys=Object.keys(localStorage||{}).concat(Object.keys(sessionStorage||{}));
    const signedInControl=Array.from(document.querySelectorAll('a[href*="logout" i],a[href*="signout" i],button,[aria-label]')).some(element=>visible(element)&&/sign out|log out|logout/i.test((element.innerText||element.getAttribute("aria-label")||"").trim()));
    return {passwordVisible,storageEvidence:keys.some(key=>/(auth|session|token|supabase)/i.test(key)),signedInControl};
   });
   const restoredCookies=await page.cookies(context.targetUrl);
   const cookieEvidence=Array.isArray(restoredCookies)&&restoredCookies.some(cookie=>/(auth|session|token|sid|sess|identity|login)/i.test(String(cookie.name||"")));
   const currentPath=new URL(page.url()).pathname;
   const loginPath=context.auth?.loginUrl?new URL(context.auth.loginUrl).pathname:"";
   restoredSession=!sessionEvidence.passwordVisible&&currentPath!==loginPath&&(cookieEvidence||sessionEvidence.signedInControl||sessionEvidence.storageEvidence);
   if(restoredSession){
    authAttempted=true;authSucceeded=true;authLoginUrl=context.auth?.loginUrl||null;authDestinationUrl=page.url();
    const shot=await captureScreenshot({type:"jpeg",quality:78,encoding:"base64",fullPage:false}).catch(()=>null);
    if(shot)screenshots["authenticated-session"]=shot;
    if(context.progressUrl&&context.progressToken)await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"authenticated_session",progress:18,label:"Authenticated browser session restored",detail:"Chromium restored the previously verified encrypted website session from Supabase Vault and continued without asking for credentials again.",pageUrl:page.url(),screenshotName:"authenticated-session",screenshotBase64:shot});
   }
  }catch{restoredSession=false;}
 }
 if(!restoredSession){
 let response=await page.goto(initialUrl,{waitUntil:"domcontentloaded",timeout:30000});
 await sleep(900);
 const password=await visiblePasswordField();
 if(password){
  authLoginUrl=page.url();
  screenshots["login-page"]=await captureScreenshot({type:"jpeg",quality:82,encoding:"base64",fullPage:false}).catch(()=>null);
  if(context.progressUrl&&context.progressToken&&screenshots["login-page"])await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"authenticating",progress:10,label:"Captured the website sign-in screen",detail:"Saved the actual sign-in page before entering credentials. No password or typed credential values are included in the screenshot.",pageUrl:page.url(),screenshotName:"login-page",screenshotBase64:screenshots["login-page"]});
  if(!context.auth?.username||!context.auth?.password){
   const body=await safeText();
   const screenshotBase64=await captureScreenshot({type:"jpeg",quality:90,encoding:"base64"});
   return {requiresAuthentication:true,authMessage:"This website requires sign-in. Enter an authorized test username and password to continue.",title:await page.title(),url:page.url(),bodyText:body.slice(0,2000),screenshotBase64};
  }
  authAttempted=true;
  const userSelectors=[
   'input[type="email"]',
   'input[autocomplete="username"]',
   'input[autocomplete="email"]',
   'input[placeholder*="email" i]',
   'input[aria-label*="email" i]',
   'input[name*="user" i]',
   'input[name*="email" i]',
   'input[id*="user" i]',
   'input[id*="email" i]'
  ];
  let user=null;
  for(const selector of userSelectors){
   const field=await page.$(selector);
   if(field&&await field.isVisible().catch(()=>false)){user=field;break;}
  }
  // Some sites use a generic text input for the username. Use it only when
  // the login form has exactly one visible text field, avoiding search boxes.
  if(!user){
   const fallback=await page.$('form input[type="text"]');
   const fallbackCount=await page.evaluate(()=>Array.from(document.querySelectorAll('form input[type="text"]')).filter(e=>e.offsetWidth||e.offsetHeight||e.getClientRects().length).length);
   if(fallback&&fallbackCount===1&&await fallback.isVisible().catch(()=>false))user=fallback;
  }
  if(user){
   // Type through real keyboard events so controlled frameworks receive the same
   // input sequence as a person. Avoid direct .value assignment and stale framework
   // value trackers, which can make a field look filled but submit an empty value.
   const typeInto=async(field,value)=>{
    await field.click();
    await page.keyboard.down("Control");
    await page.keyboard.press("A");
    await page.keyboard.up("Control");
    await page.keyboard.type(String(value),{delay:12});
   };
   await typeInto(user,context.auth.username);
   await typeInto(password,context.auth.password);
   const valuesReady=await page.evaluate((expectedUser,expectedPassword)=>({
    username:Array.from(document.querySelectorAll('input[type="email"],input[autocomplete="username"],input[autocomplete="email"],input[placeholder*="email" i],input[aria-label*="email" i],input[name*="user" i],input[name*="email" i],input[id*="user" i],input[id*="email" i]')).some(e=>(e.offsetWidth||e.offsetHeight||e.getClientRects().length)&&String(e.value||"").trim()===expectedUser),
    password:Array.from(document.querySelectorAll('input[type="password"]')).some(e=>(e.offsetWidth||e.offsetHeight||e.getClientRects().length)&&String(e.value||"")===expectedPassword)
   }),String(context.auth.username).trim(),String(context.auth.password));
   if(!valuesReady.username||!valuesReady.password){
    const screenshotBase64=await captureScreenshot({type:"jpeg",quality:88,encoding:"base64"});
    return {requiresAuthentication:true,authMessage:"The browser could not fill both visible sign-in fields. Check the login form and retry.",title:await page.title(),url:page.url(),authAttempted:true,screenshotBase64};
   }
   const isAutonomiqLogin=new URL(initialUrl).hostname==="autonomiq-nu.vercel.app";
   const loginPath="/"+new URL(initialUrl).pathname.split("/").filter(Boolean).join("/");
   // Start API and route waits before clicking. The original login route is
   // derived from the submitted site; do not assume every website uses /login.
   const authResponsePromise=isAutonomiqLogin?page.waitForResponse(r=>r.url().includes("/functions/v1/auth-login-guard")&&r.request().method()==="POST",{timeout:30000}).catch(()=>null):Promise.resolve(null);
   const routeTransitionPromise=page.waitForFunction(expectedPath=>{
    const visible=e=>!!(e&&(e.offsetWidth||e.offsetHeight||e.getClientRects().length));
    const loginForm=Array.from(document.querySelectorAll('input[type="password"]')).some(visible);
    const busy=Array.from(document.querySelectorAll("button")).some(b=>visible(b)&&/signing in|please wait/i.test(b.innerText||""));
    const alert=Array.from(document.querySelectorAll('[role="alert"],.auth-error')).some(e=>visible(e)&&String(e.innerText||"").trim().length>0);
    const currentPath="/"+location.pathname.split("/").filter(Boolean).join("/");
    const sessionCookie=document.cookie.split(";").some(item=>/^\s*sb-[a-z0-9-]+-auth-token(?:\.\d+)?=/i.test(item));
    return currentPath!==expectedPath||(!busy&&alert)||(!busy&&!loginForm)||sessionCookie;
   },{timeout:35000},loginPath).catch(()=>null);
   const submit=await page.$('form button[type="submit"],form input[type="submit"],button[type="submit"],input[type="submit"],button[name*="login" i],button[id*="login" i]');
   const submitState=submit?await submit.evaluate(el=>({
    visible:!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length),
    disabled:!!el.disabled||el.getAttribute("aria-disabled")==="true"
   })).catch(()=>({visible:false,disabled:true})):null;
   // Puppeteer ElementHandle does not implement Playwright's isEnabled(); inspect
   // the real DOM disabled state instead of calling a Playwright-only method.
   if(submit&&submitState?.visible&&!submitState.disabled)await submit.click();
   else await password.press("Enter");
   const [authResponse]=await Promise.all([authResponsePromise,routeTransitionPromise]);
   const authPayload=authResponse?await authResponse.json().catch(()=>null):null;
   const authGuardSucceeded=Boolean(authResponse?.ok()&&authPayload?.ok===true&&typeof authPayload?.session?.access_token==="string"&&typeof authPayload?.session?.refresh_token==="string");
   if(authGuardSucceeded)await page.waitForFunction(()=>{try{return Object.keys(localStorage).concat(Object.keys(sessionStorage)).some(key=>/(auth|session|token|supabase)/i.test(key))||document.cookie.split(";").some(item=>/^\s*sb-[a-z0-9-]+-auth-token(?:\.\d+)?=/i.test(item));}catch{return false;}},{timeout:12000}).catch(()=>null);
   await sleep(250);
   const state=await page.evaluate(()=>{
    const visible=e=>!!(e&&(e.offsetWidth||e.offsetHeight||e.getClientRects().length));
    const alert=Array.from(document.querySelectorAll('[role="alert"],.auth-error')).find(e=>visible(e)&&String(e.innerText||"").trim());
    const signedInControl=Array.from(document.querySelectorAll('a[href*="logout" i],a[href*="signout" i],button,[aria-label]')).some(element=>visible(element)&&/sign out|log out|logout/i.test((element.innerText||element.getAttribute("aria-label")||"").trim()));
    const sessionMarker=(()=>{try{return Object.keys(localStorage).concat(Object.keys(sessionStorage)).some(key=>/(auth|session|token|supabase)/i.test(key))||document.cookie.split(";").some(item=>/^\s*sb-[a-z0-9-]+-auth-token(?:\.\d+)?=/i.test(item));}catch{return false;}})();
    return {pathname:location.pathname,href:location.href,alertText:alert?String(alert.innerText||"").trim().slice(0,500):"",busy:Array.from(document.querySelectorAll("button")).some(b=>visible(b)&&/signing in|please wait/i.test(b.innerText||"")),signedInControl,sessionMarker};
   });
   const body=await safeText();
   challenge=/captcha|two[- ]factor|verification code|authenticator|multi[- ]factor|\\bmfa\\b|single sign.on/i.test(body);
   const loginError=!!state.alertText||/incorrect password|invalid credentials|invalid login credentials|invalid email|wrong password|unable to sign in|could not sign in|sign[- ]in failed|login failed|authentication failed|email or password/i.test(body);
   const still=await visiblePasswordField();
   const currentLoginPath="/"+state.pathname.split("/").filter(Boolean).join("/");
   authSucceeded=(!challenge&&!loginError)&&((authGuardSucceeded&&state.sessionMarker)||((currentLoginPath!==loginPath||state.signedInControl||state.sessionMarker)&&!still&&!state.busy));
   if(!authSucceeded){
    const safeMessage=challenge?"The site requires CAPTCHA, MFA or SSO. Complete that step manually in the browser, then retry.":state.alertText||(state.busy?"The sign-in request is still processing after 25 seconds. Check the authentication service and retry.":authResponse&&!authResponse.ok()?"The sign-in service returned HTTP "+authResponse.status()+". "+(state.pathname==="/login"?"Review the sign-in error shown on the page.":""):"The login page remained open, so authentication was not confirmed.");
    await page.evaluate(()=>{document.querySelectorAll('input[type="password"]').forEach(e=>{e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));});document.querySelectorAll('input[autocomplete="username"],input[type="email"],input[name*="user" i],input[name*="email" i]').forEach(e=>{e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));});});
    const screenshotBase64=await captureScreenshot({type:"jpeg",quality:88,encoding:"base64"});
    const authTransient=Boolean(state.busy&&!state.alertText&&!challenge&&!loginError&&(!authResponse||authGuardSucceeded));
    return {requiresAuthentication:true,authTransient,authMessage:authTransient?"The sign-in service is still processing. AUTONOMIQ will retry using the encrypted handoff without asking for credentials again.":String(safeMessage).slice(0,500),title:await page.title(),url:state.href,bodyText:body.slice(0,2000),authAttempted:true,authHttpStatus:authResponse?.status?.()??null,screenshotBase64};
   }
   authLoginUrl=authLoginUrl||initialUrl;
   await page.goto(context.targetUrl,{waitUntil:"domcontentloaded",timeout:30000});
   await waitForAppReady();
   if(await visiblePasswordField()){
    authSucceeded=false;
    await page.evaluate(()=>{document.querySelectorAll('input[type="password"],input[type="email"],input[autocomplete="username"],input[autocomplete="email"],input[name*="email" i],input[name*="username" i]').forEach(element=>{element.value="";element.dispatchEvent(new Event("input",{bubbles:true}));});});
    const screenshotBase64=await captureScreenshot({type:"jpeg",quality:86,encoding:"base64"}).catch(()=>null);
    return {requiresAuthentication:true,authMessage:"The login step appeared to complete, but the submitted website URL reopened its sign-in form. Chromium could not retain a verified authenticated session; check the redirect and session persistence, then retry.",title:await page.title(),url:page.url(),authAttempted:true,screenshotBase64};
   }
   authDestinationUrl=page.url();
   if(context.progressUrl&&context.progressToken){
    const shot=await captureScreenshot({type:"jpeg",quality:78,encoding:"base64",fullPage:false}).catch(()=>null);
    if(shot)screenshots["authenticated-session"]=shot;
    await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"authenticated_session",progress:18,label:"Authenticated session verified",detail:"Chromium confirmed the signed-in destination and resumed the protected website in the same browser session.",pageUrl:page.url(),screenshotName:"authenticated-session",screenshotBase64:shot});
   }
  }else{
   const screenshotBase64=await captureScreenshot({type:"jpeg",quality:88,encoding:"base64"});
   return {requiresAuthentication:true,authMessage:"The login form was detected, but no visible username/email field was found. Use a standard email/username field or complete sign-in manually.",title:await page.title(),url:page.url(),authAttempted:true,screenshotBase64};
  }
 }
 }
 const origin=new URL(context.targetUrl).origin;
 const cursor=context.cursor&&typeof context.cursor==="object"?context.cursor:{};
 const auditStartedAt=Number(context.auditStartedAt)||Number(cursor.auditStartedAt)||Date.now();
 const previousElapsedMs=Math.max(0,Number(context.previousElapsedMs)||0);
 const auditBudgetMs=900000;
 const wallClockLimitMs=1200000;
 const browserElapsedMs=()=>previousElapsedMs+(Date.now()-started);
 const wallClockElapsedMs=()=>Date.now()-auditStartedAt;
 const auditBudgetExpired=()=>browserElapsedMs()>=auditBudgetMs||wallClockElapsedMs()>=wallClockLimitMs;
 const completedSections=new Set(Array.isArray(cursor.completedSections)?cursor.completedSections.map(value=>String(value).trim().toLowerCase()):[]);
 const sectionAttempts=cursor.sectionAttempts&&typeof cursor.sectionAttempts==="object"?{...cursor.sectionAttempts}:{};
 const completedUrls=new Set(Array.isArray(cursor.completedUrls)?cursor.completedUrls.map(String):[]);
 const linksToVisit=Array.isArray(cursor.queuedUrls)?cursor.queuedUrls.filter(value=>typeof value==="string"&&value.length<2048):[];
 const queuedLinks=new Set(linksToVisit);
 const visited=new Set(completedUrls);
 const pages=Array.isArray(context.previousPages)?context.previousPages.slice(0,100):[];
 const homeDone=cursor.homeDone===true;
 const batchSize=Math.max(2,Math.min(10,Number(context.batchSize)||8));
 let batchProcessed=0;
 const inspect=async()=>{
  try{
  const data=await page.evaluate(()=>({
   title:document.title||"",url:location.href,
   description:document.querySelector('meta[name="description"]')?.getAttribute("content")||"",
   h1:Array.from(document.querySelectorAll("h1")).slice(0,8).map(x=>(x.innerText||"").trim()).filter(Boolean),
   headings:Array.from(document.querySelectorAll("h1,h2,h3")).slice(0,30).map(x=>(x.innerText||"").trim()).filter(Boolean),
   links:Array.from(document.querySelectorAll("a[href]")).slice(0,200).map(a=>({label:(a.innerText||a.getAttribute("aria-label")||"").trim().slice(0,120),href:a.href})),
   controls:Array.from(document.querySelectorAll("button:not(.side-nav button),[role=button]:not(.side-nav [role=button]),input,select,textarea,summary")).slice(0,150).map(e=>({label:(e.innerText||e.getAttribute("aria-label")||e.getAttribute("placeholder")||e.getAttribute("name")||"").trim().slice(0,100),role:e.getAttribute("role")||e.tagName.toLowerCase(),type:e.getAttribute("type")||"",disabled:!!e.disabled,visible:!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)})),
   forms:Array.from(document.querySelectorAll("form")).slice(0,20).map(f=>({method:(f.method||"get").toUpperCase(),fields:Array.from(f.querySelectorAll("input,select,textarea")).slice(0,20).map(e=>({label:(e.getAttribute("aria-label")||e.getAttribute("placeholder")||e.getAttribute("name")||"Field").slice(0,80),required:!!e.required,type:e.getAttribute("type")||e.tagName.toLowerCase()}))})),
   navItems:Array.from(document.querySelectorAll("nav button,nav a,[role=navigation] button,[role=navigation] a,aside button,aside a,.side-nav button,.side-nav a,.sidebar button,.sidebar a,[data-sidebar] button,[data-sidebar] a,[class*=sidebar] button,[class*=sidebar] a")).slice(0,100).map((b,index)=>({index,label:(b.innerText||b.getAttribute("aria-label")||b.getAttribute("title")||"").trim().replace(/\\s+/g," ").slice(0,80),disabled:!!b.disabled,visible:!!(b.offsetWidth||b.offsetHeight||b.getClientRects().length),href:b.href||"",tag:b.tagName.toLowerCase()})).filter(item=>item.label&&!/sign out|log out|logout|notifications|help|profile|account|expand sidebar|collapse sidebar|toggle sidebar|close navigation|open navigation/i.test(item.label)),
   images:Array.from(document.querySelectorAll("img")).slice(0,100).map(i=>({alt:i.alt||"",src:i.currentSrc||i.src})),
   metrics:(()=>{const n=performance.getEntriesByType("navigation")[0],paints=performance.getEntriesByType("paint"),fcp=paints.find(entry=>entry.name==="first-contentful-paint");return {ttfbMs:n&&n.responseStart?Math.round(n.responseStart-n.startTime):null,loadMs:n&&n.loadEventEnd?Math.round(n.loadEventEnd-n.startTime):null,domContentLoadedMs:n&&n.domContentLoadedEventEnd?Math.round(n.domContentLoadedEventEnd-n.startTime):null,fcpMs:fcp?Math.round(fcp.startTime):null,lcpMs:window.__autonomiqVitals?.lcp??null,cls:window.__autonomiqVitals?.cls??null,transferBytes:n?Number(n.transferSize)||0:0,horizontalOverflow:document.documentElement.scrollWidth>innerWidth+2,scrollWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth}})()
  }));
  return data;
  }catch(error){
   const inspectionError=String(error?.message||error).slice(0,300);
   const url=page.url();
   errors.push("Page inspection failed at "+url+": "+inspectionError);
   return {title:await page.title().catch(()=>"Unknown page"),url,description:"",h1:[],headings:[],links:[],controls:[],forms:[],navItems:[],images:[],metrics:{ttfbMs:null,loadMs:null,domContentLoadedMs:null,fcpMs:null,lcpMs:null,cls:null,transferBytes:0,horizontalOverflow:null,scrollWidth:null,viewportWidth:null},inspectionError};
  }
 };
 const safeInteract=async(data,pageNumber=1)=>{
  const details=[];
  let tested=0,skipped=0,failures=0,needsConfirmation=0,dropdownOptionsTested=0;
  const candidates=await page.$$('button,[role="button"],summary,[role="tab"],[aria-expanded],[aria-pressed]');
  const maxSafeControls=12;
  for(const [candidateIndex,el] of candidates.slice(0,80).entries()){
   const meta=await el.evaluate(element=>{
    const label=(element.innerText||element.getAttribute("aria-label")||element.getAttribute("title")||"").replace(/\\s+/g," ").trim().slice(0,100);
    return {label,type:(element.getAttribute("type")||"").toLowerCase(),role:element.getAttribute("role")||"",ariaExpanded:element.getAttribute("aria-expanded"),ariaPressed:element.getAttribute("aria-pressed"),ariaSelected:element.getAttribute("aria-selected"),ariaControls:element.getAttribute("aria-controls"),disabled:!!element.disabled,visible:!!(element.offsetWidth||element.offsetHeight||element.getClientRects().length),inPrimaryNav:!!element.closest('nav,aside,[role="navigation"],.side-nav,.sidebar')};
   }).catch(()=>null);
   if(!meta||!meta.visible||meta.disabled||meta.type==="submit"||meta.inPrimaryNav||/^(help|notifications?|profile|account|toggle sidebar|workspace menu)$/i.test(meta.label||"")){skipped++;if(context.progressUrl&&context.progressToken&&candidateIndex%25===0)await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"testing_functionality",progress:Math.min(80,72+Math.ceil(8*Math.min(pageNumber,Math.max(1,Number(context.maxPages)||100))/Math.max(1,Number(context.maxPages)||100))),label:"Inspecting controls · "+(candidateIndex+1)+"/"+Math.min(candidates.length,150),detail:"Verified "+tested+" · skipped "+skipped+" · awaiting confirmation "+needsConfirmation,pageUrl:page.url()});continue;}
   const label=meta.label||"Unlabelled control";
   const navigationSafe=/^(view|open|explore|browse|learn|read more|see|show|hide|expand|collapse|next|previous)\\b/i.test(label);
   const dangerous=/delete|remove|pay|purchase|checkout|send|submit|book|confirm|logout|sign out|unsubscribe|transfer|save|execute|publish|deploy|invite|connect|disconnect|create|new |start|trigger|replay|retry|test|launch|edit|update|approve/i.test(label)||
     (!navigationSafe&&/workflow|agent|template|builder|marketplace|integration|credential|settings|memory/i.test(label));
   if(dangerous){
    needsConfirmation++;
    const reason="Not clicked. This action may create, change, publish, send, execute or otherwise affect account data and requires explicit user approval.";
    details.push({label,status:"needs_confirmation",observedResult:reason,reason:"Requires explicit user approval before the browser can perform it."});
    if(context.progressUrl&&context.progressToken)await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"testing_functionality",progress:Math.min(80,72+Math.ceil(8*Math.min(pageNumber,Math.max(1,Number(context.maxPages)||100))/Math.max(1,Number(context.maxPages)||100))),label:"Needs your confirmation · "+label,detail:reason,pageUrl:page.url()});
    continue;
   }
   const safe=meta.role==="tab"||meta.ariaExpanded!==null||meta.ariaPressed!==null||!!meta.ariaControls||/menu|expand|collapse|show more|read more|open navigation|tab|accordion|filter|sort|toggle|next|previous|close|help|notification|profile|view details|show details|hide details/i.test(label)||navigationSafe;
   if(!safe){skipped++;continue;}
   if(tested>=maxSafeControls){skipped++;continue;}
   try{
    const before=await page.evaluate(()=>({url:location.href,title:document.title,text:(document.body?.innerText||"").slice(0,2400)}));
    const tabInfo=meta.role==="tab"?await el.evaluate(element=>{const list=element.closest('[role="tablist"]');const active=list?.querySelector('[role="tab"][aria-selected="true"]');return {activeLabel:active?(active.innerText||active.getAttribute("aria-label")||"").trim().slice(0,100):null};}):null;
    const actionability=await el.evaluate(async element=>{
     const first=element.getBoundingClientRect();
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
     const rect=element.getBoundingClientRect(),style=getComputedStyle(element);
     const x=rect.left+rect.width/2,y=rect.top+rect.height/2,hit=document.elementFromPoint(x,y);
     return {
      visible:rect.width>0&&rect.height>0&&style.display!=="none"&&style.visibility!=="hidden"&&Number(style.opacity||1)>0,
      enabled:!element.disabled&&element.getAttribute("aria-disabled")!=="true",
      unobstructed:!!hit&&(hit===element||element.contains(hit)),
      stable:Math.abs(first.left-rect.left)<2&&Math.abs(first.top-rect.top)<2&&Math.abs(first.width-rect.width)<2&&Math.abs(first.height-rect.height)<2
     };
    }).catch(()=>null);
    if(!actionability||!actionability.visible||!actionability.enabled||!actionability.unobstructed||!actionability.stable){
     skipped++;
     const reason=!actionability?"The control disappeared before interaction.":!actionability.visible?"The control is not visibly rendered.":!actionability.enabled?"The control is disabled.":!actionability.unobstructed?"Another element covers the control.":"The control is moving; it was skipped rather than force-clicked.";
     details.push({label,status:"skipped",observedResult:"The browser did not click this control because it was not safely actionable.",reason});
     continue;
    }
    // One post-action screenshot is sufficient; avoid a second pre-click capture/upload per control.
    await el.click({delay:25,timeout:1800,force:true,noWaitAfter:true});
    await sleep(140);
    await page.evaluate(()=>document.getElementById("autonomiq-qa-pointer")?.remove()).catch(()=>null);
    const after=await page.evaluate(()=>({url:location.href,title:document.title,text:(document.body?.innerText||"").slice(0,2400)}));
    const currentState=await el.evaluate(element=>({ariaExpanded:element.getAttribute("aria-expanded"),ariaPressed:element.getAttribute("aria-pressed"),ariaSelected:element.getAttribute("aria-selected")})).catch(()=>({}));
    const stateChanged=currentState.ariaExpanded!==meta.ariaExpanded||currentState.ariaPressed!==meta.ariaPressed||currentState.ariaSelected!==meta.ariaSelected;
    const contentChanged=after.text!==before.text||after.url!==before.url||after.title!==before.title;
    const changed=stateChanged||contentChanged;
    const slug=label.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,38)||"control";
    const screenshotName="interaction-"+String(pageNumber).padStart(2,"0")+"-"+String(tested+1).padStart(2,"0")+"-"+slug;
    const screenshot=await captureScreenshot({type:"jpeg",quality:76,encoding:"base64",fullPage:false}).catch(()=>null);
    if(screenshot)screenshots[screenshotName]=screenshot;
    let restored=false;
    if(meta.role==="tab"&&tabInfo?.activeLabel){
     const restore=await page.$$(' [role="tab"]');
     for(const tab of restore){const tabLabel=await tab.evaluate(element=>(element.innerText||element.getAttribute("aria-label")||"").trim().slice(0,100)).catch(()=>"");if(tabLabel===tabInfo.activeLabel){await tab.click().catch(()=>null);restored=true;break;}}
    }else if(meta.ariaExpanded!==null||meta.ariaPressed!==null){
     await el.click({delay:15}).catch(()=>null);restored=true;
    }
    tested++;
    const observedResult=changed
      ?(after.url!==before.url?"Navigated to "+after.url:after.text!==before.text?"Visible page content changed after the click.":"The control's selected or expanded state changed.")
      :"No visible page or control state change was detected.";
    const status=changed?"passed":"no_change";
    details.push({label,status,observedResult,reason:restored?"The reversible state was restored after capturing evidence.":changed?"The browser observed a visible result.":"The click completed, but the browser could not verify an outcome.",durationMs:320,viewport:"Desktop 1440×900",pointerScreenshotName:pointerScreenshot?pointerName:null,screenshotName:screenshot?screenshotName:null});
    // Screenshot bytes are uploaded in the batch checkpoint flush, not serially per control.
   }catch(error){
    failures++;details.push({label,status:"failed",observedResult:"The browser could not complete this interaction.",reason:String(error?.message||error).slice(0,180)});
   }
  }
  skipped+=Math.max(0,candidates.length-100);
  const selects=await page.$$("select");
  for(const select of selects.slice(0,6)){
   const meta=await select.evaluate(element=>({label:(element.getAttribute("aria-label")||element.getAttribute("name")||element.getAttribute("id")||element.parentElement?.innerText||"").trim().slice(0,100),insideForm:!!element.closest("form"),disabled:!!element.disabled,value:element.value,options:Array.from(element.options).map(option=>({value:option.value,label:(option.textContent||"").trim()}))})).catch(()=>null);
   if(!meta||meta.insideForm||meta.disabled||!/(filter|sort|view|category|status|type|page|limit)/i.test(meta.label))continue;
   const option=meta.options.find(item=>item.value&&item.value!==meta.value);if(!option)continue;
   try{
    await select.select(option.value);await sleep(250);
    const slug=meta.label.toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,30)||"dropdown";
    const screenshotName="interaction-"+String(pageNumber).padStart(2,"0")+"-dropdown-"+slug;
    const screenshot=await captureScreenshot({type:"jpeg",quality:76,encoding:"base64",fullPage:false}).catch(()=>null);
    if(screenshot){
     screenshots[screenshotName]=screenshot;
     if(context.progressUrl&&context.progressToken)await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"testing_functionality",progress:Math.min(80,72+Math.ceil(8*Math.min(pageNumber,Math.max(1,Number(context.maxPages)||100))/Math.max(1,Number(context.maxPages)||100))),label:"Dropdown option evidence · "+meta.label,detail:"Captured a reversible dropdown option selection and restored the original value.",pageUrl:page.url(),screenshotName,screenshotBase64:screenshot});
    }
    await select.select(meta.value).catch(()=>null);
    dropdownOptionsTested++;
    details.push({label:meta.label+" → "+option.label,status:"passed",observedResult:"Selected the "+option.label+" option and restored the original selection.",reason:"Read-only dropdown option tested without submitting a form.",durationMs:250,viewport:"Desktop 1440×900",screenshotName:screenshot?screenshotName:null});
   }catch(error){failures++;details.push({label:meta.label,status:"failed",observedResult:"The dropdown option could not be selected.",reason:String(error?.message||error).slice(0,180)});}
  }
  return {tested,skipped,failures,needsConfirmation,dropdownOptionsTested,details};
 };
 await page.setViewport({width:1440,height:900,deviceScaleFactor:1});
 await sleep(250);
 await waitForAppReady();
 const initialSidebarExpanded=await page.evaluate(()=>{
  const button=Array.from(document.querySelectorAll("button")).find(element=>/expand sidebar|open sidebar/i.test((element.innerText||element.getAttribute("aria-label")||element.getAttribute("title")||"").trim())&&!!(element.offsetWidth||element.offsetHeight||element.getClientRects().length)&&!element.disabled);
  if(!button)return false;button.click();return true;
 }).catch(()=>false);
 if(initialSidebarExpanded)await sleep(450);
 await waitForAppReady();
 const first=await inspect();visited.add(page.url());
 const enqueueLinks=data=>{for(const a of (Array.isArray(data?.links)?data.links:[])){try{const u=new URL(a.href);if(u.origin===origin&&u.pathname!==new URL(context.targetUrl).pathname&&!visited.has(u.href)&&!queuedLinks.has(u.href)&&!u.hash&&u.pathname!=="#"&&!/logout|delete|remove|checkout|purchase|payment|cart|signout|sign-out/i.test(String(a.label||"")+" "+u.pathname)){queuedLinks.add(u.href);linksToVisit.push(u.href);}}catch{}}};
 const maxPages=Math.max(1,Math.min(100,Number(context.maxPages||100)));
 const collect=async(data,resp,interaction,fullMatrix=false)=>{
  const evidenceIndex=pages.length+1;
  await page.setViewport({width:1440,height:900,deviceScaleFactor:1});
  await sleep(180);
  const desktopMetrics=await page.evaluate(()=>({horizontalOverflow:document.documentElement.scrollWidth>innerWidth+2,scrollWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,loadMs:null,fcpMs:null,lcpMs:null,measurement:"Desktop layout check; navigation timing is recorded separately."}));
  const screenshotKey="section-"+String(evidenceIndex).padStart(2,"0")+"-desktop";
  screenshots[screenshotKey]=await captureScreenshot({type:"jpeg",quality:78,encoding:"base64",fullPage:false});
  if(context.progressUrl&&context.progressToken){
   try{
    progressProbe.firstScreenshot=await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"discovering_pages",progress:Math.min(88,20+Math.round(65*evidenceIndex/maxPages)),label:"Desktop evidence captured · "+(data.section||data.title||"Home"),detail:"Captured the desktop view for "+(data.section||data.title||"the website home page")+". All desktop captures are completed before tablet and mobile sweeps.",pageUrl:data.url,screenshotName:screenshotKey,screenshotBase64:screenshots[screenshotKey]});
   }catch(error){progressProbe.firstScreenshot={ok:false,error:String(error?.message||error).slice(0,300)};}
  }
  return {url:data.url,section:data.section||null,title:data.title,httpStatus:resp?.status?.()??null,inspectionError:data.inspectionError||null,metrics:data.metrics,guide:{headings:data.headings,navigation:data.links.slice(0,30),controls:data.controls.slice(0,60),forms:data.forms},responsiveChecks:[{device:"Desktop",maker:"Generic",group:"Per-page responsive sweep",width:1440,height:900,metrics:desktopMetrics}],interactions:interaction||{tested:0,skipped:data.controls.filter(c=>c.visible).length,failures:0,details:[]}};
 };
 let afterFirstInteractions=first;
 if(!homeDone){
  const firstInteractions=await safeInteract(first);
  afterFirstInteractions=await inspect();
  enqueueLinks(afterFirstInteractions);
  pages.push(await collect(first,response,firstInteractions,true));
  completedUrls.add(first.url);
  batchProcessed++;
 }else{
  enqueueLinks(first);
 }
 const appSectionsRaw=(Array.isArray(afterFirstInteractions.navItems)?afterFirstInteractions.navItems:first.navItems||[]).filter(item=>!item.disabled&&item.label&&!/^(home|dashboard|new workflow|create workflow|sign out|log out|logout)$/i.test(item.label));
 const appSections=appSectionsRaw.filter((item,index,all)=>all.findIndex(other=>String(other.label||"").trim().toLowerCase()===String(item.label||"").trim().toLowerCase())===index);
 for(let sectionIndex=0;sectionIndex<appSections.length&&batchProcessed<batchSize&&pages.length<maxPages;sectionIndex++){
  const section=appSections[sectionIndex];
  const sectionKey=String(section.label||"").trim().toLowerCase();
  if(completedSections.has(sectionKey))continue;
  let sectionSucceeded=false;
  try{
   await page.setViewport({width:1440,height:900,deviceScaleFactor:1});
   const resp=await page.goto(context.targetUrl,{waitUntil:"domcontentloaded",timeout:25000});
   await waitForAppReady();
   if(await visiblePasswordField()){
    return await pauseForLogin(authAttempted?"The authenticated website session expired while opening "+section.label+". Re-enter the authorized test account to resume.":"The "+section.label+" section requires sign-in. Enter an authorized test account to continue.");
   }
   // Some applications restore a collapsed sidebar after a full navigation.
   const expanded=await page.evaluate(()=>{
    const button=Array.from(document.querySelectorAll("button")).find(element=>/expand sidebar|open sidebar/i.test((element.innerText||element.getAttribute("aria-label")||element.getAttribute("title")||"").trim())&&!!(element.offsetWidth||element.offsetHeight||element.getClientRects().length)&&!element.disabled);
    if(!button)return false;button.click();return true;
   }).catch(()=>false);
   if(expanded)await sleep(450);
   await waitForAppReady(section.label);
   const beforeText=await safeText();
   const beforeUrl=page.url();
   const clicked=await page.evaluate(label=>{
    const norm=value=>String(value||"").replace(/\\s+/g," ").trim().toLowerCase();
    const selectors="nav button,nav a,[role=navigation] button,[role=navigation] a,aside button,aside a,header button,header a,.side-nav button,.side-nav a,.sidebar button,.sidebar a,[data-sidebar] button,[data-sidebar] a,[class*=sidebar] button,[class*=sidebar] a";
    const candidates=Array.from(document.querySelectorAll(selectors));
    const element=candidates.find(item=>norm(item.innerText||item.getAttribute("aria-label")||item.getAttribute("title"))===norm(label)&&!!(item.offsetWidth||item.offsetHeight||item.getClientRects().length)&&!item.disabled);
    if(!element)return false;element.scrollIntoView({block:"nearest"});element.click();return true;
   },section.label).catch(()=>false);
   if(!clicked){
    // Retry once after waiting for React hydration and opening the sidebar.
    await sleep(1200);
    const expandedAgain=await page.evaluate(()=>{
     const button=Array.from(document.querySelectorAll("button")).find(element=>/expand sidebar|open sidebar/i.test((element.innerText||element.getAttribute("aria-label")||element.getAttribute("title")||"").trim())&&!!(element.offsetWidth||element.offsetHeight||element.getClientRects().length)&&!element.disabled);
     if(!button)return false;button.click();return true;
    }).catch(()=>false);
    if(expandedAgain)await sleep(350);
   }
   const clickedAgain=clicked||await page.evaluate(label=>{
    const norm=value=>String(value||"").replace(/\\s+/g," ").trim().toLowerCase();
    const selectors="nav button,nav a,[role=navigation] button,[role=navigation] a,aside button,aside a,header button,header a,.side-nav button,.side-nav a,.sidebar button,.sidebar a,[data-sidebar] button,[data-sidebar] a,[class*=sidebar] button,[class*=sidebar] a";
    const element=Array.from(document.querySelectorAll(selectors)).find(item=>norm(item.innerText||item.getAttribute("aria-label")||item.getAttribute("title"))===norm(label)&&!!(item.offsetWidth||item.offsetHeight||item.getClientRects().length)&&!item.disabled);
    if(!element)return false;element.scrollIntoView({block:"nearest"});element.click();return true;
   },section.label).catch(()=>false);
   if(!clickedAgain){
    pages.push({url:context.targetUrl,section:section.label,title:"Section navigation failed",httpStatus:resp?.status?.()??null,metrics:{loadMs:null,domContentLoadedMs:null,transferBytes:0,horizontalOverflow:null},guide:{headings:[],navigation:[],controls:[],forms:[]},responsiveChecks:[],interactions:{tested:0,skipped:0,failures:1,details:[{label:section.label,status:"failed",observedResult:"The navigation control was not visible after the application finished loading.",reason:"The sidebar item could not be found in the hydrated browser DOM."}]}});
    continue;
   }
   const transitionStart=Date.now();
   const transitionDetected=await page.waitForFunction((oldText,label,oldUrl)=>{
    const text=document.body?.innerText||"";
    const hashChanged=location.href!==oldUrl;
    const norm=value=>String(value||"").replace(/\\s+/g," ").trim().toLowerCase();
    const active=Array.from(document.querySelectorAll('[aria-current="page"],[aria-selected="true"],.active,[data-state="active"]')).some(el=>norm(el.innerText||el.getAttribute("aria-label")||"").includes(norm(label)));
    return hashChanged||active||text!==oldText;
   },{timeout:12000},beforeText,section.label,beforeUrl).then(()=>true).catch(()=>false);
   await sleep(500);
   const data=await inspect();
   const afterText=await safeText();
   if(afterText.trim().length<20||(!transitionDetected&&afterText===beforeText&&page.url()===beforeUrl)){
    pages.push({url:context.targetUrl,section:section.label,title:"Section content did not change",httpStatus:resp?.status?.()??null,metrics:{loadMs:null,domContentLoadedMs:null,transferBytes:0,horizontalOverflow:null,routeTransitionMs:Date.now()-transitionStart},guide:{headings:[],navigation:[],controls:[],forms:[]},responsiveChecks:[],interactions:{tested:0,skipped:0,failures:1,details:[{label:section.label,status:"failed",observedResult:"The click did not reveal new section content.",reason:"The browser URL or visible page content did not change after clicking the navigation item."}]}});
    continue;
   }
   enqueueLinks(data);
   const currentUrl=page.url();
   const normalizedTarget=context.targetUrl.endsWith("/")?context.targetUrl.slice(0,-1):context.targetUrl;
   data.section=section.label;
   data.url=page.url();
   data.metrics={...(data.metrics||{}),ttfbMs:null,loadMs:null,domContentLoadedMs:null,fcpMs:null,lcpMs:null,cls:null,transferBytes:null,routeTransitionMs:Date.now()-transitionStart,navigationType:"SPA transition"};
   const interactions=await safeInteract(data,pages.length+1);
   const pageResult=await collect(data,resp,interactions,false);
   for(let i=pages.length-1;i>=0;i--){if(pages[i].section===section.label&&["Section navigation failed","Section content did not change"].includes(String(pages[i].title||"")))pages.splice(i,1);}
   pageResult.requestedUrl=beforeUrl;
   pages.push(pageResult);
   sectionSucceeded=true;
   if(context.progressUrl&&context.progressToken){
    await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"discovering_pages",progress:Math.min(78,20+Math.round(55*pages.length/maxPages)),label:"Inspected "+(section.label||"website section"),detail:"Chromium opened "+(section.label||data.title)+" and captured desktop evidence. Tablet and mobile sweeps run only after the desktop crawl is complete.",pageUrl:data.url,screenshotName:"section-"+String(pages.length).padStart(2,"0")+"-desktop",screenshotBase64:screenshots["section-"+String(pages.length).padStart(2,"0")+"-desktop"]});
   }
  }catch(e){
   pages.push({url:context.targetUrl,section:section.label,title:"Section navigation failed",httpStatus:null,metrics:{loadMs:null,domContentLoadedMs:null,transferBytes:0,horizontalOverflow:null},guide:{headings:[],navigation:[],controls:[],forms:[]},responsiveChecks:[],interactions:{tested:0,skipped:0,failures:1,details:[{label:section.label,status:"failed",observedResult:"The section could not be opened.",reason:String(e.message||e).slice(0,300)}]}});
  }finally{
   const attempts=(Number(sectionAttempts[sectionKey])||0)+1;
   sectionAttempts[sectionKey]=attempts;
   if(sectionSucceeded||attempts>=2)completedSections.add(sectionKey);
   batchProcessed++;
  }
 }
 while(linksToVisit.length&&batchProcessed<batchSize&&pages.length<maxPages){
  const href=linksToVisit.shift();if(!href||visited.has(href))continue;visited.add(href);
  try{
   const resp=await page.goto(href,{waitUntil:"domcontentloaded",timeout:22000});
   await waitForAppReady();
   if(await visiblePasswordField()){
     return await pauseForLogin(authAttempted?"The authenticated session expired while opening a discovered destination. Re-enter the authorized test account to resume.":"A discovered destination requires sign-in. Enter an authorized test account to continue.");
    }
   const data=await inspect();enqueueLinks(data);const interactions=await safeInteract(data,pages.length+1);pages.push(await collect(data,resp,interactions,false));completedUrls.add(href);batchProcessed++;
  }
  catch(e){pages.push({url:href,title:"Navigation failed",httpStatus:null,metrics:{loadMs:null,domContentLoadedMs:null,transferBytes:0,horizontalOverflow:null},guide:{headings:[],navigation:[],controls:[],forms:[]},responsiveChecks:[],interactions:{tested:0,skipped:0,failures:1,details:[{label:"Navigation",status:"failed",observedResult:"The page could not be loaded.",reason:String(e.message||e).slice(0,300)}]}});completedUrls.add(href);batchProcessed++;}
 }
 const remainingSections=appSections.some(item=>!completedSections.has(String(item.label||"").trim().toLowerCase()));
 const hasMore=(remainingSections||linksToVisit.length>0)&&pages.length<maxPages&&!auditBudgetExpired();
 if(hasMore){
  const nextCursor={auditStartedAt,homeDone:true,completedSections:[...completedSections],sectionAttempts:{...sectionAttempts},completedUrls:[...completedUrls],queuedUrls:linksToVisit.slice(0,500)};
  const nextProgress=Math.min(88,20+Math.round(65*pages.length/maxPages));
  await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"discovering_pages",progress:nextProgress,label:"Saved exploration checkpoint · "+pages.length+" pages",detail:"This browser batch is complete. The authenticated audit is queued to resume from the saved section and URL cursor; no completed page needs to be repeated.",pageUrl:page.url()});
  await flushScreenshotEvidence();
  return {ok:true,partial:true,pages,cursor:nextCursor,screenshotNames:Object.keys(screenshots),progressProbe,authAttempted,authSucceeded,authLoginUrl,authDestinationUrl,authState:authSucceeded?await captureBrowserState():null,errors,failedRequests,abortedRequests,elapsedMs:Date.now()-started};
 }
 const canonicalRoute=(value)=>{try{const u=new URL(String(value||context.targetUrl),context.targetUrl);u.hash="";while(u.pathname.length>1&&u.pathname.endsWith("/"))u.pathname=u.pathname.slice(0,-1);return u.origin+u.pathname+u.search;}catch{const raw=String(value||context.targetUrl).split("#")[0];return raw.endsWith("/")?raw.slice(0,-1):raw;}};
 const uniquePages=[];
 const routeIndex=new Map();
 const mergeUnique=(left,right)=>{const out=[...(left||[])];const seen=new Set(out.map(item=>JSON.stringify(item)));for(const item of (right||[])){const key=JSON.stringify(item);if(!seen.has(key)){out.push(item);seen.add(key);}}return out;};
 const isPageFailure=(item)=>["Section navigation failed","Section content did not change","Authentication session expired","Navigation failed"].includes(String(item?.title||""));
 for(let sourceIndex=0;sourceIndex<pages.length;sourceIndex++){
  const item=pages[sourceIndex];
  item._sourceIndices=Array.isArray(item._sourceIndices)?item._sourceIndices:[sourceIndex+1];
  const key=canonicalRoute(item.url)+"|"+String(item.section||"").trim().toLowerCase();
  const existingIndex=routeIndex.get(key);
  if(existingIndex===undefined){routeIndex.set(key,uniquePages.length);uniquePages.push(item);continue;}
  const existing=uniquePages[existingIndex];
  const indices=mergeUnique(existing._sourceIndices,item._sourceIndices);
  const aliases=mergeUnique(existing.redirectAliases||[],item.redirectAliases||[]);
  if(item.requestedUrl&&item.requestedUrl!==item.url&&!aliases.includes(item.requestedUrl))aliases.push(item.requestedUrl);
  if(existing.requestedUrl&&existing.requestedUrl!==existing.url&&!aliases.includes(existing.requestedUrl))aliases.push(existing.requestedUrl);
  const preferred=isPageFailure(existing)&&!isPageFailure(item)?item:existing;
  const secondary=preferred===existing?item:existing;
  const merged={...secondary,...preferred,_sourceIndices:indices,redirectAliases:aliases};
  merged.guide={...(secondary.guide||{}),...(preferred.guide||{})};
  for(const field of ["headings","navigation","controls","forms"])merged.guide[field]=mergeUnique(secondary.guide?.[field],preferred.guide?.[field]);
  merged.responsiveChecks=mergeUnique(secondary.responsiveChecks,preferred.responsiveChecks);
  const details=mergeUnique(secondary.interactions?.details,preferred.interactions?.details);
  merged.interactions={...(secondary.interactions||{}),...(preferred.interactions||{}),details,
   tested:details.filter(x=>["passed","no_change"].includes(String(x.status||""))).length,
   skipped:details.filter(x=>String(x.status||"")==="skipped").length,
   failures:details.filter(x=>String(x.status||"")==="failed").length,
   needsConfirmation:details.filter(x=>String(x.status||"")==="needs_confirmation").length};
  uniquePages[existingIndex]=merged;
 }
 pages.splice(0,pages.length,...uniquePages);
 const findings=[];
 for(const p of pages.filter(p=>p.inspectionError))findings.push({severity:"high",category:"Browser diagnostics",title:"Page content inspection could not be completed",description:"Chromium opened the page but its DOM inspection step failed. This page is not counted as functionally verified.",evidence:String(p.inspectionError).slice(0,300),recommendation:"Review the browser runtime error and rerun this page after the browser inspection issue is resolved."});
 const home=pages[0];
 // Desktop screenshots have been captured for every discovered page above.
 // Run the 56-device layout matrix only after the complete desktop sweep.
 const deviceProfiles=(Array.isArray(context.viewportProfiles)?context.viewportProfiles:[]).slice(0,56).sort((a,b)=>{
  const order={"laptops & desktops":0,"tablets":1,"phones":2};
  return (order[String(a.group||"").toLowerCase()]??3)-(order[String(b.group||"").toLowerCase()]??3);
 });
 const deviceMatrixDone=cursor.deviceMatrixDone===true||auditBudgetExpired();
 if(!deviceMatrixDone&&home&&home.title!=="Section navigation failed"&&home.title!=="Section content did not change"){
  await page.goto(context.targetUrl,{waitUntil:"domcontentloaded",timeout:25000}).catch(()=>null);
  await waitForAppReady();
  if(await visiblePasswordField())return await pauseForLogin(authAttempted?"The authenticated session expired before the device matrix. Re-enter the authorized test account to resume.":"The website requires sign-in before its device matrix can be tested. Enter an authorized test account to continue.");
  for(const profile of deviceProfiles){
   const width=Math.min(2560,Math.max(320,Number(profile.width)||390)),height=Math.min(3000,Math.max(568,Number(profile.height)||844));
   await page.setViewport({width,height,deviceScaleFactor:1});await sleep(90);
   const metrics=await page.evaluate(()=>({horizontalOverflow:document.documentElement.scrollWidth>innerWidth+2,scrollWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,loadMs:null,fcpMs:null,lcpMs:null,measurement:"Layout-only viewport compatibility check; no new document navigation was measured."}));
   home.responsiveChecks.push({device:String(profile.device||"Device"),maker:String(profile.maker||"Generic"),group:String(profile.group||"Other"),width,height,metrics});
  }
 }
 const captureResponsiveSweep=async(device,width,height,progressValue,startIndex=0,endIndex=pages.length)=>{
  if(context.progressUrl&&context.progressToken){
   await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"checking_responsive",progress:progressValue,label:"Starting complete "+device.toLowerCase()+" screenshot sweep",detail:"Desktop evidence for all discovered pages is complete. Chromium is now capturing "+device.toLowerCase()+" screenshots page by page.",pageUrl:context.targetUrl,screenshotName:"section-01-desktop",screenshotBase64:screenshots["section-01-desktop"]});
  }
  for(let pageIndex=startIndex;pageIndex<Math.min(pages.length,endIndex);pageIndex++){
   const pageResult=pages[pageIndex],pageNumber=Number(pageResult._sourceIndices?.[0]||pageIndex+1);
   if(["Section navigation failed","Section content did not change","Authentication session expired","Navigation failed"].includes(String(pageResult.title||""))) {
    pageResult.responsiveChecks.push({device:device+" (not verified)",maker:"Generic",group:"Per-page responsive sweep",width,height,metrics:null,error:"Not captured because this page/section did not pass desktop navigation verification."});
    continue;
   }
   try{
    const targetForPage=pageResult.section?context.targetUrl:(pageResult.url||context.targetUrl);
    await page.goto(targetForPage,{waitUntil:"domcontentloaded",timeout:22000});
    await waitForAppReady();
    if(authAttempted&&await visiblePasswordField()){
     authSucceeded=false;
     pageResult.responsiveChecks.push({device:device+" (session expired)",maker:"Generic",group:"Per-page responsive sweep",width,height,metrics:null,error:"Authentication expired while reopening this page."});
     break;
    }
    if(pageResult.section){
     const expanded=await page.evaluate(()=>{
     const button=Array.from(document.querySelectorAll("button")).find(element=>/expand sidebar|open sidebar/i.test((element.innerText||element.getAttribute("aria-label")||element.getAttribute("title")||"").trim())&&!!(element.offsetWidth||element.offsetHeight||element.getClientRects().length)&&!element.disabled);
     if(!button)return false;button.click();return true;
    }).catch(()=>false);
    if(expanded)await sleep(350);
     await waitForAppReady(pageResult.section);
     const before=await safeText();
     const clicked=await page.evaluate(label=>{
      const norm=value=>String(value||"").replace(/\\s+/g," ").trim().toLowerCase();
      const selectors="nav button,nav a,[role=navigation] button,[role=navigation] a,aside button,aside a,header button,header a,.side-nav button,.side-nav a,.sidebar button,.sidebar a,[data-sidebar] button,[data-sidebar] a,[class*=sidebar] button,[class*=sidebar] a";
      const item=Array.from(document.querySelectorAll(selectors)).find(element=>norm(element.innerText||element.getAttribute("aria-label")||element.getAttribute("title"))===norm(label)&&!!(element.offsetWidth||element.offsetHeight||element.getClientRects().length)&&!element.disabled);
      if(!item)return false;item.scrollIntoView({block:"nearest"});item.click();return true;
     },pageResult.section).catch(()=>false);
     if(!clicked)throw new Error("The section navigation item was not visible during the "+device.toLowerCase()+" sweep.");
     await page.waitForFunction((oldText,label)=>{const text=document.body?.innerText||"";return text!==oldText||location.hash.toLowerCase().includes(String(label||"").toLowerCase().replace(/\\s+/g,"%20"));},{timeout:8000},before,pageResult.section).catch(()=>null);
     await sleep(300);
    }
    await page.setViewport({width,height,deviceScaleFactor:1});await sleep(220);
    const metrics=await page.evaluate(()=>({horizontalOverflow:document.documentElement.scrollWidth>innerWidth+2,scrollWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,loadMs:null,fcpMs:null,lcpMs:null,measurement:"Layout-only responsive screenshot; page navigation timing is reported separately."}));
    const screenshotKey="section-"+String(pageNumber).padStart(2,"0")+"-"+device.toLowerCase();
    screenshots[screenshotKey]=await captureScreenshot({type:"jpeg",quality:78,encoding:"base64",fullPage:false});
    pageResult.responsiveChecks.push({device,maker:"Generic",group:"Per-page responsive sweep",width,height,metrics});
    if(context.progressUrl&&context.progressToken){
     const shot=screenshots[screenshotKey];
     await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"checking_responsive",progress:Math.min(92,progressValue+Math.round(18*pageNumber/Math.max(1,pages.length))),label:device+" screenshot · "+(pageResult.section||pageResult.title),detail:"Captured "+device.toLowerCase()+" view for page "+pageNumber+" of "+pages.length+".",pageUrl:pageResult.url,screenshotName:screenshotKey,screenshotBase64:shot});
    }
   }catch(error){
    pageResult.responsiveChecks.push({device,maker:"Generic",group:"Per-page responsive sweep",width,height,metrics:null,error:String(error?.message||error).slice(0,240)});
   }
  }
 };
 // All desktop captures are complete. Tablet screenshots are finished for every page before the mobile sweep begins.
 const responsivePhase=cursor.phase==="mobile"?"mobile":"tablet";
 const responsiveStart=Math.max(0,Math.min(pages.length,Number(cursor.responsiveIndex)||0));
 const responsiveEnd=Math.min(pages.length,responsiveStart+batchSize);
 if(!auditBudgetExpired()){
 if(responsivePhase==="tablet"){
  await captureResponsiveSweep("Tablet",820,1180,68,responsiveStart,responsiveEnd);
  if(responsiveEnd<pages.length){
   const nextCursor={auditStartedAt,homeDone:true,completedSections:[...completedSections],completedUrls:[...completedUrls],queuedUrls:linksToVisit.slice(0,500),phase:"tablet",responsiveIndex:responsiveEnd,deviceMatrixDone:true};
   await flushScreenshotEvidence();
  return {ok:true,partial:true,pages,cursor:nextCursor,screenshotNames:Object.keys(screenshots),progressProbe,authAttempted,authSucceeded,authLoginUrl,authDestinationUrl,authState:authSucceeded?await captureBrowserState():null,errors,failedRequests,abortedRequests,elapsedMs:Date.now()-started};
  }
  const nextCursor={auditStartedAt,homeDone:true,completedSections:[...completedSections],completedUrls:[...completedUrls],queuedUrls:linksToVisit.slice(0,500),phase:"mobile",responsiveIndex:0,deviceMatrixDone:true};
  await flushScreenshotEvidence();
  return {ok:true,partial:true,pages,cursor:nextCursor,screenshotNames:Object.keys(screenshots),progressProbe,authAttempted,authSucceeded,authLoginUrl,authDestinationUrl,authState:authSucceeded?await captureBrowserState():null,errors,failedRequests,abortedRequests,elapsedMs:Date.now()-started};
 }
 await captureResponsiveSweep("Mobile",390,844,80,responsiveStart,responsiveEnd);
 if(responsiveEnd<pages.length){
  const nextCursor={auditStartedAt,homeDone:true,completedSections:[...completedSections],completedUrls:[...completedUrls],queuedUrls:linksToVisit.slice(0,500),phase:"mobile",responsiveIndex:responsiveEnd,deviceMatrixDone:true};
  await flushScreenshotEvidence();
  return {ok:true,partial:true,pages,cursor:nextCursor,screenshotNames:Object.keys(screenshots),progressProbe,authAttempted,authSucceeded,authLoginUrl,authDestinationUrl,authState:authSucceeded?await captureBrowserState():null,errors,failedRequests,abortedRequests,elapsedMs:Date.now()-started};
 }
 }
 await page.setViewport({width:1440,height:900,deviceScaleFactor:1});
 if(context.progressUrl&&context.progressToken){
  await sendProgress({jobId:context.jobId,token:context.progressToken,stage:"analyzing_results",progress:82,label:"Browser evidence collection completed",detail:"Collected "+pages.length+" page/section records and "+Object.keys(screenshots).length+" screenshots. Preparing findings and the three reports.",pageUrl:page.url(),screenshotName:"section-01-desktop",screenshotBase64:screenshots["section-01-desktop"]});
 }
 for(const p of pages){
  if(["Section navigation failed","Section content did not change","Authentication session expired","Navigation failed"].includes(String(p.title||""))){
   findings.push({severity:"high",category:"Navigation",title:"Website section could not be verified",description:"Chromium could not open this destination as a real application page.",evidence:String(p.section||p.url)+" · "+String((p.interactions?.details||[])[0]?.reason||p.title),recommendation:"Verify the sidebar navigation state, application hydration and authenticated session. Retest this destination through the actual visible navigation control."});
  }
  if(!p.title)findings.push({severity:"medium",category:"SEO",title:"Missing page title",description:"This page does not expose a document title.",evidence:p.url,recommendation:"Add a concise, unique title element."});
  if(!p.guide.headings.length)findings.push({severity:"low",category:"Accessibility",title:"No heading structure detected",description:"No H1, H2 or H3 headings were found.",evidence:p.url,recommendation:"Use semantic headings to structure the page."});
  if(p.metrics?.horizontalOverflow)findings.push({severity:"high",category:"Responsive",title:"Desktop horizontal overflow detected",description:"The page content exceeds the desktop viewport width.",evidence:p.url,recommendation:"Inspect fixed-width elements, tables and oversized media."});
  for(const check of (p.responsiveChecks||[])){if(check.metrics?.horizontalOverflow)findings.push({severity:"high",category:"Responsive",title:String(check.device)+" horizontal overflow detected",description:"The rendered page exceeds the "+String(check.width)+"px "+String(check.device)+" viewport.",evidence:p.url+" · scroll width "+String(check.metrics.scrollWidth)+"px, viewport "+String(check.width)+"px.",recommendation:"Fix fixed-width containers, overflowing tables, grids and unwrapped content at this breakpoint."});}
  if(p.httpStatus&&p.httpStatus>=400)findings.push({severity:"high",category:"Reliability",title:"Page returned an HTTP error",description:"The page returned HTTP "+p.httpStatus+".",evidence:p.url,recommendation:"Verify route handling and server response."});
 }
 const navigationSectionsTested=pages.filter(p=>p.section&&!["Section navigation failed","Section content did not change","Authentication session expired"].includes(String(p.title||""))).length;
 const expectedSections=Math.min(appSections.length,maxPages-1);
 const pagesDiscovered=Math.max(1,appSections.length+completedUrls.size+linksToVisit.length);
 const pagesTested=pages.filter(p=>!p.inspectionError&&!["Navigation failed","Section navigation failed","Section content did not change","Authentication session expired"].includes(String(p.title||""))).length;
 const pageCrawlComplete=pagesTested>=Math.min(maxPages,pagesDiscovered)&&linksToVisit.length===0;
 const sectionCrawlComplete=navigationSectionsTested>=expectedSections;
 const crawlComplete=pageCrawlComplete&&sectionCrawlComplete&&!auditBudgetExpired();
 const coverage={pagesDiscovered,pagesTested,navigationSectionsDiscovered:appSections.length,navigationSectionsTested,crawlLimit:maxPages,executionBudgetMs:auditBudgetMs,executionBudgetReached:browserElapsedMs()>=auditBudgetMs,elapsedMs:browserElapsedMs(),wallClockLimitMs,wallClockLimitReached:wallClockElapsedMs()>=wallClockLimitMs,wallClockElapsedMs:wallClockElapsedMs(),sitemapPagesDiscovered:0,controlsFound:pages.reduce((n,p)=>n+p.guide.controls.length,0),controlsTested:pages.reduce((n,p)=>n+p.interactions.tested,0),dropdownOptionsTested:pages.reduce((n,p)=>n+(p.interactions.dropdownOptionsTested||0),0),controlsSkipped:pages.reduce((n,p)=>n+p.interactions.skipped,0),controlsNeedConfirmation:pages.reduce((n,p)=>n+(p.interactions.needsConfirmation||0),0),interactionFailures:pages.reduce((n,p)=>n+p.interactions.failures,0),formsChecked:pages.reduce((n,p)=>n+p.guide.forms.length,0),consoleErrors:errors.length,runtimeErrors:errors.length,failedRequests:failedRequests.length,viewportProfilesTested:pages.reduce((n,p)=>n+p.responsiveChecks.filter((item)=>!!item.metrics).length,0),deviceMatrixProfilesConfigured:deviceProfiles.length,uniqueViewportProfilesTested:(home?.responsiveChecks||[]).filter(item=>item.group&&item.group!=="Per-page responsive sweep").length,crawlComplete};
 if(!coverage.crawlComplete)findings.push({severity:"medium",category:"Coverage",title:"Application crawl incomplete",description:"The crawler discovered "+coverage.pagesDiscovered+" sections or pages but inspected "+coverage.pagesTested+" within the configured limit.",evidence:"Inspected "+coverage.pagesTested+" of "+coverage.pagesDiscovered+" discovered destinations.",recommendation:"Increase the audit page limit or split the application into smaller audit scopes."});
 if(coverage.executionBudgetReached)findings.push({severity:"medium",category:"Coverage",title:"Fifteen-minute browser-work budget reached",description:"The audit reached its configured 15-minute total browser-work budget. Completed evidence is retained and unvisited pages or remaining device sweeps are explicitly left unverified.",evidence:"Elapsed browser-work time: "+Math.round(coverage.elapsedMs/1000)+" seconds.",recommendation:"Run a focused audit on the remaining sections or reduce the page scope. Do not interpret missing screenshots as a pass."});
 if(coverage.controlsFound>0&&coverage.controlsTested===0)findings.push({severity:"medium",category:"Coverage",title:"No interactive controls were exercised",description:"Visible controls were found but none passed the safe-interaction policy.",evidence:coverage.controlsFound+" visible controls detected; 0 safely interacted.",recommendation:"Review skipped controls and authorize specific non-destructive interactions."});
 if(errors.length)findings.push({severity:"medium",category:"Reliability",title:"Browser runtime errors detected",description:errors.length+" console or page errors were recorded.",evidence:errors.slice(0,5).join(" | "),recommendation:"Inspect browser runtime errors and fix the affected components."});
 if(failedRequests.length)findings.push({severity:"medium",category:"Network",title:"Failed network requests detected",description:failedRequests.length+" network requests failed during the session.",evidence:failedRequests.slice(0,5).map(x=>x.url+" ("+x.error+")").join(" | "),recommendation:"Inspect failed requests, API responses and third-party dependencies."});
 const coveragePenalty=coverage.crawlComplete?0:Math.min(30,Math.ceil((coverage.pagesDiscovered-coverage.pagesTested)/Math.max(1,coverage.pagesDiscovered)*30));
 const interactionPenalty=coverage.controlsFound?Math.min(20,Math.ceil((coverage.controlsSkipped+coverage.controlsNeedConfirmation)/coverage.controlsFound*20)):0;
 const score=Math.max(0,100-findings.reduce((n,f)=>n+(f.severity==="critical"?25:f.severity==="high"?12:f.severity==="medium"?6:2),0)-coveragePenalty-interactionPenalty-Math.min(20,errors.length*2)-Math.min(15,failedRequests.length));
 const passedChecks=pagesTested+coverage.viewportProfilesTested+coverage.controlsTested+coverage.dropdownOptionsTested;
 const failedChecks=findings.length+coverage.interactionFailures+Math.min(10,errors.length)+Math.min(10,failedRequests.length);
 const summaryCounts={passed:Math.max(0,passedChecks-failedChecks),findings:findings.length,critical:findings.filter(f=>f.severity==="critical").length,high:findings.filter(f=>f.severity==="high").length,medium:findings.filter(f=>f.severity==="medium").length,low:findings.filter(f=>f.severity==="low").length};
 const htmlEscape=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const describeScreenshot=name=>{
  const sectionMatch=name.match(/section-(\\d+)-(desktop|tablet|mobile)/i);
  if(sectionMatch)return "Page "+Number(sectionMatch[1])+" · "+sectionMatch[2].toUpperCase()+" viewport capture";
  const pointerMatch=name.match(/pointer-(\\d+)-(\\d+)-(.+)/i);
  if(pointerMatch)return "Page "+Number(pointerMatch[1])+" · QA pointer before click "+pointerMatch[2]+" · "+pointerMatch[3].replace(/-/g," ");
  const interactionMatch=name.match(/interaction-(\\d+)-(\\d+)-(.+)/i);
  if(interactionMatch)return "Page "+Number(interactionMatch[1])+" · Control action "+interactionMatch[2]+" · "+interactionMatch[3].replace(/-/g," ");
  if(name==="login-page")return "Website sign-in page before credentials were entered";
  return name.replace(/[-_]/g," ");
 };
 const screenshotSrc=(image)=>/^https:\\/\\//i.test(image)?image:"data:image/jpeg;base64,"+image;
 const screenshotFigures=Object.entries(screenshots).map(([name,image])=>'<figure class="evidence"><img src="'+screenshotSrc(image)+'" alt="'+htmlEscape(describeScreenshot(name))+'"><figcaption><b>'+htmlEscape(describeScreenshot(name))+'</b><span>'+htmlEscape(name)+'</span></figcaption></figure>').join("");
 const pageRows=pages.map((p,index)=>'<tr><td><b>'+htmlEscape(p.section||p.title||"Page "+(index+1))+'</b><small>'+htmlEscape(p.url)+'</small>'+(p.inspectionError?'<small>Inspection error: '+htmlEscape(p.inspectionError)+'</small>':"")+'</td><td>'+htmlEscape(p.httpStatus??"—")+'</td><td>'+htmlEscape(p.guide?.controls?.length||0)+'</td><td>'+htmlEscape(p.interactions?.tested||0)+'</td><td>'+htmlEscape(p.interactions?.failures||0)+'</td><td>'+htmlEscape(p.inspectionError||p.title==="Section navigation failed"||p.title==="Section content did not change"?"Not verified":"Inspected")+'</td></tr>').join("");
 const interactionRows=pages.flatMap(p=>(p.interactions?.details||[]).map(action=>'<tr><td>'+htmlEscape(p.section||p.title)+'</td><td>'+htmlEscape(action.label)+'</td><td><span class="pill '+htmlEscape(action.status)+'">'+htmlEscape(String(action.status||"unknown").replace(/_/g," "))+'</span></td><td>'+htmlEscape(action.observedResult||action.reason||"No observed result recorded")+'</td></tr>')).join("");
 const findingCards=findings.map(f=>'<article class="finding"><div class="finding-top"><span class="pill '+htmlEscape(f.severity)+'">'+htmlEscape(String(f.severity||"info").toUpperCase())+'</span><b>'+htmlEscape(f.title)+'</b></div><p>'+htmlEscape(f.description)+'</p><p><b>Evidence</b> · '+htmlEscape(f.evidence||"No specific evidence recorded.")+'</p><p><b>Recommended correction</b> · '+htmlEscape(f.recommendation||"Investigate and retest.")+'</p></article>').join("");
 const severityRank={critical:0,high:1,medium:2,low:3,info:4};
 const priorityFixes=findings.slice().sort((a,b)=>(severityRank[String(a.severity||"info").toLowerCase()]??4)-(severityRank[String(b.severity||"info").toLowerCase()]??4));
 const priorityPlanHtml=priorityFixes.map((f,index)=>'<article class="priority"><div><span class="pill '+htmlEscape(f.severity)+'">'+htmlEscape(String(f.severity||"info").toUpperCase())+'</span> <b>'+htmlEscape(f.title)+'</b></div><p><b>Why this matters:</b> '+htmlEscape(f.description)+'</p><p><b>Evidence to reproduce:</b> '+htmlEscape(f.evidence||"No specific evidence recorded.")+'</p><p><b>Recommended engineering action:</b> '+htmlEscape(f.recommendation||"Investigate and retest.")+'</p><p class="muted">Remediation priority '+(index+1)+' of '+priorityFixes.length+'</p></article>').join("");
 const reportDate=new Date().toLocaleString("en-IN",{dateStyle:"long",timeStyle:"short",timeZone:"Asia/Kolkata"});
 const reportContents='<section class="toc"><h2>Report contents</h2><ol><li>How to use this report</li><li>Executive summary and audit scope</li><li>Page and section coverage</li><li>Control interaction results</li><li>Prioritized findings and remediation plan</li><li>Responsive and device compatibility</li><li>Browser screenshot evidence</li><li>Diagnostics, methodology and limitations</li></ol></section>';
 const reportReaderGuide='<section class="toc"><h2>How to use this report</h2><ol><li><b>Start with scope and coverage.</b> Check the target URL, pages discovered, pages tested and whether the crawl is complete. A discovered page is not automatically a verified page.</li><li><b>Read the score with its limitations.</b> The score summarizes this run and its observed evidence; it is not a certification, guarantee or exhaustive penetration test.</li><li><b>Prioritize findings by severity.</b> Critical issues block or seriously compromise core use; High issues create major reliability or usability risk; Medium issues affect quality or important secondary behavior; Low issues are minor improvements.</li><li><b>Use evidence before fixing.</b> Each finding should identify the affected page, observed behavior, screenshot or diagnostic evidence and a recommended correction. Retest after making a change.</li><li><b>Check interaction status carefully.</b> Passed means a visible outcome was observed; No change means the click had no verified effect; Failed means the browser encountered an error; Needs confirmation means the action was deliberately not performed.</li><li><b>Do not assume missing evidence is a pass.</b> Login-gated, unvisited, timed-out or otherwise skipped pages and device views remain unverified and are called out in coverage.</li><li><b>Understand the safety boundary.</b> Forms are inspected but not submitted. Purchases, payments, messages, account changes and destructive actions are not executed.</li></ol><p class="muted">This report is based on the submitted website and the browser evidence captured during this run. It does not replace a manual security assessment or user acceptance test.</p></section>';

 const reportHtml='<!doctype html><html><head><meta charset="utf-8"><style>'+
 '@page{size:A4;margin:18mm 15mm 20mm}@page:first{margin-top:16mm}*{box-sizing:border-box}body{font-family:Inter,Arial,sans-serif;color:#172033;font-size:10px;line-height:1.55;margin:0;background:#fff}h1{font-size:27px;line-height:1.2;margin:0 0 8px;color:#111c35;letter-spacing:-.6px}h2{font-size:17px;margin:25px 0 10px;color:#152544;letter-spacing:-.2px}h3{font-size:12px;margin:16px 0 8px;color:#29456d}p{margin:5px 0 9px}.muted,small{color:#667085}.cover{padding:28px 26px;background:#101a33;color:#fff;border-radius:16px;margin:0 0 22px}.cover h1{color:#fff;font-size:30px}.cover p{color:#d7e1f2}.eyebrow{text-transform:uppercase;letter-spacing:1.5px;font-size:8px;color:#8bded2;font-weight:700;margin-bottom:12px}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin:15px 0}.kpi{border:1px solid #dce4f0;border-radius:10px;padding:12px;background:#f8faff}.kpi b{display:block;font-size:22px;color:#182a4b}.kpi span{font-size:8px;color:#667085}.callout{padding:12px 14px;border-radius:10px;background:#f1f5ff;border:1px solid #dce5fa;margin:12px 0}.callout.warn{background:#fff7e8;border-color:#f2d39a}.pill{display:inline-block;padding:3px 7px;border-radius:999px;background:#eef2f8;color:#344054;font-size:8px;text-transform:uppercase;font-weight:700}.pill.passed,.pill.done{background:#e7f7ef;color:#087443}.pill.no_change,.pill.failed,.pill.needs_confirmation{background:#fff2e0;color:#945000}.pill.critical,.pill.high{background:#feeceb;color:#b42318}.pill.medium{background:#fff4e5;color:#9a4d00}.pill.low,.pill.info{background:#edf3ff;color:#3157c8}.table-wrap{border:1px solid #dce3ef;border-radius:10px;overflow:hidden;margin:10px 0 16px}table{width:100%;border-collapse:collapse}th{background:#142341;color:#fff;text-align:left;font-size:8px;padding:9px}td{border-bottom:1px solid #e7ecf3;padding:8px;vertical-align:top;font-size:8.5px}tr:last-child td{border-bottom:0}td small{display:block;overflow-wrap:anywhere;margin-top:3px}.finding{border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin:10px 0;break-inside:avoid}.finding-top{display:flex;gap:8px;align-items:center}.finding p{font-size:9px;margin:7px 0}.evidence-grid{display:grid;grid-template-columns:1fr;gap:14px}.evidence{margin:0;padding:10px;border:1px solid #dce3ef;border-radius:12px;break-inside:avoid;page-break-inside:avoid}.evidence img{display:block;width:100%;height:auto;max-height:155mm;object-fit:contain;border-radius:6px;background:#f4f6fa}.evidence figcaption{margin-top:8px;font-size:9px;color:#344054}.evidence figcaption span{display:block;color:#667085;font-size:8px;overflow-wrap:anywhere}.section-intro{color:#475467;font-size:9px}.page-break{break-before:page;page-break-before:always}.two-col{display:grid;grid-template-columns:1fr 1fr;gap:10px}.stat{background:#f8faff;border:1px solid #e3e9f3;padding:10px;border-radius:9px}.stat b{display:block;font-size:15px}.footnote{font-size:8px;color:#667085;border-top:1px solid #e2e8f0;padding-top:8px;margin-top:24px}.toc,.meta-grid{border:1px solid #dce4f0;border-radius:12px;padding:14px 16px;margin:14px 0;background:#fbfcff}.toc h2{margin:0 0 8px}.toc ol{margin:0;padding-left:20px;columns:2;column-gap:24px}.toc li{margin:5px 0;break-inside:avoid}.meta-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.meta-card{background:#f5f7fb;border-radius:8px;padding:9px 11px}.meta-card b{display:block;font-size:8px;color:#667085;text-transform:uppercase;letter-spacing:.5px}.meta-card span{display:block;font-size:9px;color:#172033;overflow-wrap:anywhere}.priority{border-left:3px solid #3157c8;padding:10px 13px;margin:10px 0;background:#f8faff;break-inside:avoid}.priority p{font-size:9px;margin:6px 0}tr,td,th{break-inside:avoid;page-break-inside:avoid}.table-wrap{overflow:visible}'+
 '</style></head><body>'+
 '<section class="cover"><div class="eyebrow">AUTONOMIQ · Website quality intelligence</div><h1>Website audit & quality study</h1><p>'+htmlEscape(context.targetUrl)+'</p><p>Prepared '+htmlEscape(reportDate)+' · Run ID '+htmlEscape(context.jobId||"Not recorded")+'</p><p>Evidence source: isolated Browserless Chromium · '+htmlEscape(pages.length)+' attempted pages / sections</p></section>'+
 '<section class="meta-grid"><div class="meta-card"><b>Website under test</b><span>'+htmlEscape(context.targetUrl)+'</span></div><div class="meta-card"><b>Audit run</b><span>'+htmlEscape(context.jobId||"Not recorded")+'</span></div><div class="meta-card"><b>Authentication</b><span>'+htmlEscape(authAttempted?(authSucceeded?"Verified":"Not verified"):"Not required / not detected")+'</span></div><div class="meta-card"><b>Coverage conclusion</b><span>'+htmlEscape(coverage.crawlComplete?"Complete within configured scope":"Partial — unvisited destinations remain unverified")+'</span></div></section>'+
 reportContents+reportReaderGuide+
 '<h2>Executive summary</h2><p>'+htmlEscape((authSucceeded?"Authenticated browser session verified. ":"")+'Successfully inspected '+pagesTested+' of '+pages.length+' attempted destinations. '+findings.length+' findings were recorded. '+(coverage.crawlComplete?"The configured crawl completed.":"The crawl is incomplete; unvisited destinations are not verified."))+'</p>'+
 '<div class="kpis"><div class="kpi"><b>'+htmlEscape(score)+'/100</b><span>Evidence-based score</span></div><div class="kpi"><b>'+htmlEscape(pagesTested)+'</b><span>Pages actually tested</span></div><div class="kpi"><b>'+htmlEscape(coverage.controlsTested)+'</b><span>Controls interacted with</span></div><div class="kpi"><b>'+htmlEscape(Object.keys(screenshots).length)+'</b><span>Captured screenshots</span></div></div>'+
 '<div class="callout '+(coverage.crawlComplete?"":"warn")+'"><b>Coverage status: '+(coverage.crawlComplete?"Complete within configured scope":"PARTIAL — review unvisited pages")+'</b><br>Discovered '+htmlEscape(coverage.pagesDiscovered)+' · Inspected '+htmlEscape(pagesTested)+' · Navigation sections '+htmlEscape(coverage.navigationSectionsTested)+' / '+htmlEscape(coverage.navigationSectionsDiscovered)+' · Interaction failures '+htmlEscape(coverage.interactionFailures)+'.</div>'+
 (authAttempted?'<div class="callout"><b>Authentication: '+(authSucceeded?"VERIFIED":"NOT VERIFIED")+'</b><br>Login page: '+htmlEscape(authLoginUrl||"Not recorded")+'<br>Post-login destination: '+htmlEscape(authDestinationUrl||"Not recorded")+'</div>':"")+
 '<h2>Page and section coverage</h2><div class="table-wrap"><table><thead><tr><th>Page / section</th><th>HTTP</th><th>Controls</th><th>Clicked</th><th>Failures</th><th>Result</th></tr></thead><tbody>'+pageRows+'</tbody></table></div>'+
 '<h2>Control interaction evidence</h2><p class="section-intro">Each row reports what Chromium observed after an actual click. A click without a visible outcome is not counted as a pass. Actions requiring confirmation were not executed.</p><div class="table-wrap"><table><thead><tr><th>Page / section</th><th>Control</th><th>Status</th><th>Observed result</th></tr></thead><tbody>'+interactionRows+'</tbody></table></div>'+
 '<h2>Prioritized remediation plan</h2>'+ (priorityPlanHtml||'<div class="callout">No corrective actions were identified by the checks that ran. This is not proof that untested behavior is defect-free.</div>')+
 '<h2>Detailed findings register</h2>'+ (findingCards||'<div class="callout">No findings were recorded by the checks that ran. Untested pages and actions are not guaranteed defect-free.</div>')+
 '<h2>Responsive coverage</h2><p>Desktop screenshots are captured for inspected pages first, followed by tablet and mobile sweeps within the seven-minute browser-work budget. Any page or viewport not reached before the budget is marked unverified. The homepage device matrix tests up to 56 profiles for layout overflow; it does not reuse a single page-load time as a device-specific performance result.</p>'+
 '<div class="two-col"><div class="stat"><b>'+htmlEscape(coverage.viewportProfilesTested)+'</b><span>Viewport layout checks</span></div><div class="stat"><b>'+htmlEscape(coverage.runtimeErrors)+'</b><span>Runtime / console errors</span></div><div class="stat"><b>'+htmlEscape(coverage.failedRequests)+'</b><span>Failed network requests</span></div><div class="stat"><b>'+htmlEscape(coverage.formsChecked)+'</b><span>Forms inspected, not submitted</span></div></div>'+
 '<div class="page-break"><h2>Browser screenshot evidence</h2><p class="section-intro">Screenshots are captured directly from the isolated Chromium session. Captions identify the actual page, viewport or interaction. Screenshots are not replaced with placeholders.</p><div class="evidence-grid">'+screenshotFigures+'</div></div>'+
 '<h2>Diagnostics and methodology</h2><p>Browser console/runtime errors: '+htmlEscape(errors.length)+' · Failed requests: '+htmlEscape(failedRequests.length)+' · Aborted requests: '+htmlEscape(abortedRequests.length)+'.</p><p>This audit inspects public same-origin pages, tests reversible navigation and controls, measures page rendering, and checks responsive layouts. It does not submit forms, make payments, send messages, publish content, delete records or change account settings without explicit approval. CAPTCHA, MFA, bot protection and inaccessible pages are reported as limitations.</p><p class="footnote">AUTONOMIQ · Confidential browser evidence · Measurements reflect this specific run and should not be interpreted as a guarantee of real-user performance.</p>'+
 '</body></html>';
 const renderPdf=async(html)=>{await page.setContent(html,{waitUntil:"domcontentloaded"});await page.evaluate(async()=>{try{await document.fonts.ready;}catch{}await Promise.all(Array.from(document.images).map(image=>image.decode().catch(()=>null)));});return await page.pdf({format:"A4",printBackground:true,preferCSSPageSize:true,displayHeaderFooter:true,headerTemplate:"<div></div>",footerTemplate:'<div style="font-family:Arial,sans-serif;font-size:8px;width:100%;padding:0 15mm;color:#667085;text-align:right">AUTONOMIQ · Confidential · Page <span class="pageNumber"></span> / <span class="totalPages"></span></div>',margin:{top:"18mm",bottom:"20mm",left:"15mm",right:"15mm"}});};
 const pdf=await renderPdf(reportHtml);
 const pdfBytes=new Uint8Array(pdf);let pdfBinary="";for(let i=0;i<pdfBytes.length;i+=0x8000)pdfBinary+=String.fromCharCode(...pdfBytes.subarray(i,i+0x8000));const pdfBase64=btoa(pdfBinary);
 const toBase64=bytes=>{const value=new Uint8Array(bytes);let binary="";for(let i=0;i<value.length;i+=0x8000)binary+=String.fromCharCode(...value.subarray(i,i+0x8000));return btoa(binary);};
 const performanceMatrix=(pages[0]?.responsiveChecks||[]).filter(item=>!["Desktop","Tablet","Mobile"].includes(item.device));
 const performancePageRows=pages.map(p=>{
  const m=p.metrics||{};
  return '<tr><td><b>'+htmlEscape(p.section||p.title)+'</b><small>'+htmlEscape(p.url)+'</small></td><td>'+htmlEscape(p.httpStatus??"—")+'</td><td>'+htmlEscape(m.ttfbMs??"N/A")+'</td><td>'+htmlEscape(m.domContentLoadedMs??"N/A")+'</td><td>'+htmlEscape(m.loadMs??"N/A")+'</td><td>'+htmlEscape(m.fcpMs??"N/A")+'</td><td>'+htmlEscape(m.lcpMs??"N/A")+'</td><td>'+htmlEscape(m.routeTransitionMs??"N/A")+'</td><td>'+htmlEscape(m.horizontalOverflow===true?"Yes":m.horizontalOverflow===false?"No":"N/A")+'</td></tr>';
 }).join("");
 const deviceRows=performanceMatrix.map(item=>{
  const m=item.metrics||{};
  return '<tr><td><b>'+htmlEscape(item.device)+'</b><small>'+htmlEscape(item.maker||"")+'</small></td><td>'+htmlEscape(item.group)+'</td><td>'+item.width+' × '+item.height+'</td><td>'+htmlEscape(m.viewportWidth??"N/A")+'</td><td>'+htmlEscape(m.scrollWidth??"N/A")+'</td><td><span class="pill '+(m.horizontalOverflow?"high":"passed")+'">'+(m.horizontalOverflow?"Overflow":"No overflow")+'</span></td><td>Layout only</td></tr>';
 }).join("");
 const perPageResponsive=pages.map(p=>{
  const checks=(p.responsiveChecks||[]).filter(item=>item.group==="Per-page responsive sweep");
  if(!checks.length)return "";
  return '<h3>'+htmlEscape(p.section||p.title)+'</h3><div class="table-wrap"><table><thead><tr><th>Viewport</th><th>Size</th><th>Scroll width</th><th>Overflow</th></tr></thead><tbody>'+checks.map(item=>'<tr><td>'+htmlEscape(item.device)+'</td><td>'+item.width+' × '+item.height+'</td><td>'+htmlEscape(item.metrics?.scrollWidth??"N/A")+'</td><td>'+htmlEscape(item.metrics?.horizontalOverflow===true?"Yes":item.metrics?.horizontalOverflow===false?"No":"Not measured")+'</td></tr>').join("")+'</tbody></table></div>';
 }).join("");
 const lcpRank=pages.filter(p=>Number.isFinite(p.metrics?.lcpMs)).slice().sort((a,b)=>b.metrics.lcpMs-a.metrics.lcpMs);
 const ttfbRank=pages.filter(p=>Number.isFinite(p.metrics?.ttfbMs)).slice().sort((a,b)=>b.metrics.ttfbMs-a.metrics.ttfbMs);
 const overflowEvidence=pages.flatMap(p=>(p.responsiveChecks||[]).filter(check=>check.metrics?.horizontalOverflow).map(check=>({page:p.section||p.title,device:check.device,width:check.width,height:check.height,scrollWidth:check.metrics.scrollWidth})));
 const engineeringRecommendations=[
  lcpRank[0]?"Highest observed LCP: "+String(lcpRank[0].section||lcpRank[0].title)+" · "+Math.round(lcpRank[0].metrics.lcpMs)+" ms. Inspect the largest above-the-fold image or element, image format and dimensions, font loading, render-blocking CSS and client-side JavaScript on this route.":"No reliable LCP measurement was available for the inspected pages; do not treat N/A as zero.",
  ttfbRank[0]?"Highest observed TTFB: "+String(ttfbRank[0].section||ttfbRank[0].title)+" · "+Math.round(ttfbRank[0].metrics.ttfbMs)+" ms. Review server processing, database queries, cache headers, CDN routing and upstream API latency.":"No reliable TTFB measurement was available for this run.",
  overflowEvidence.length?"Horizontal overflow was observed on "+overflowEvidence.length+" page/device combination(s). Inspect fixed-width containers, grid min-width values, tables, navigation bars and oversized media at the affected viewport.":"No horizontal overflow was recorded in the available device checks; this is not a guarantee for every physical device.",
  errors.length?"Review the "+errors.length+" recorded browser/runtime diagnostic(s) before release. Separate application errors from third-party script failures.":"No browser/runtime errors were recorded by the available diagnostics.",
  failedRequests.length?"Investigate the "+failedRequests.length+" failed network request(s), identify whether they are first-party or third-party, and retest after correction.":"No failed network requests were recorded."
 ];
 const engineeringRecommendationsHtml='<ul>'+engineeringRecommendations.map(item=>'<li>'+htmlEscape(item)+'</li>').join("")+'</ul>';
 const performanceHtml='<!doctype html><html><head><meta charset="utf-8"><style>'+
 '@page{size:A4;margin:18mm 15mm 20mm}*{box-sizing:border-box}body{font-family:Inter,Arial,sans-serif;color:#172033;font-size:10px;line-height:1.5}h1{font-size:27px;color:#111c35;margin:0 0 8px}h2{font-size:17px;color:#152544;margin:25px 0 10px}h3{font-size:12px;color:#29456d;margin:16px 0 7px}p{margin:5px 0 10px}.cover{padding:26px;background:#101a33;color:white;border-radius:14px;margin-bottom:20px}.cover h1{color:white}.cover p{color:#d7e1f2}.eyebrow{font-size:8px;letter-spacing:1.4px;color:#8bded2;text-transform:uppercase;font-weight:bold}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:14px 0}.card{padding:12px;border:1px solid #dce3ef;background:#f8faff;border-radius:10px}.card b{font-size:20px;display:block}.card span{font-size:8px;color:#667085}.callout{background:#fff7e8;border:1px solid #f2d39a;border-radius:9px;padding:11px 13px;margin:12px 0}.table-wrap{border:1px solid #dce3ef;border-radius:10px;overflow:hidden;margin:9px 0 15px}table{width:100%;border-collapse:collapse}th{background:#142341;color:#fff;text-align:left;font-size:8px;padding:8px}td{border-bottom:1px solid #e7ecf3;padding:7px;font-size:8px;vertical-align:top}tr:last-child td{border-bottom:0}td small{display:block;color:#667085;overflow-wrap:anywhere}.pill{padding:3px 6px;border-radius:20px;background:#e7f7ef;color:#087443;font-size:8px;font-weight:bold}.pill.high{background:#feeceb;color:#b42318}.foot{font-size:8px;color:#667085;border-top:1px solid #e2e8f0;padding-top:8px;margin-top:20px}'+
 '</style></head><body>'+
 '<section class="cover"><div class="eyebrow">AUTONOMIQ · Browser performance evidence</div><h1>Performance & responsive report</h1><p>'+htmlEscape(context.targetUrl)+'</p><p>Captured in the same authenticated Chromium session as the functional audit.</p></section>'+
 '<h2>Run summary</h2><div class="grid"><div class="card"><b>'+htmlEscape(pagesTested)+'</b><span>Pages successfully inspected</span></div><div class="card"><b>'+htmlEscape(performanceMatrix.length)+'</b><span>Device layout profiles</span></div><div class="card"><b>'+htmlEscape(errors.length)+'</b><span>Runtime / console errors</span></div><div class="card"><b>'+htmlEscape(failedRequests.length)+'</b><span>Failed network requests</span></div></div>'+
 '<div class="callout"><b>Measurement integrity</b><br>Navigation timings (DOMContentLoaded, full load, FCP and LCP) are recorded only for actual document navigations. SPA section transitions are reported separately. The device matrix below measures layout width and overflow; it does not copy the same page-load time into every device row.</div>'+
 '<h2>Per-page navigation and rendering metrics</h2><div class="table-wrap"><table><thead><tr><th>Page / section</th><th>HTTP</th><th>TTFB ms</th><th>DOMContentLoaded ms</th><th>Load ms</th><th>FCP ms</th><th>LCP ms</th><th>SPA transition ms</th><th>Overflow</th></tr></thead><tbody>'+performancePageRows+'</tbody></table></div>'+
 '<h2>Device compatibility matrix</h2><p>These profiles were rendered at their CSS viewport dimensions. Load/FCP/LCP values are intentionally not displayed here because the matrix uses viewport resizing rather than a fresh navigation for every device.</p><div class="table-wrap"><table><thead><tr><th>Device</th><th>Category</th><th>CSS viewport</th><th>Viewport width</th><th>Scroll width</th><th>Layout result</th><th>Timing scope</th></tr></thead><tbody>'+(deviceRows||'<tr><td colspan="7">No device-matrix rows were captured in this run. The report does not treat skipped profiles as passes.</td></tr>')+'</tbody></table></div>'+
 '<h2>Desktop, tablet and mobile results by page</h2>'+perPageResponsive+
 '<h2>Core Web Vitals and interpretation</h2><p>FCP (First Contentful Paint) records when the browser first painted content. LCP (Largest Contentful Paint) records the latest observed largest-contentful-paint entry. TTFB is available only where the browser timing entry exposed it. CLS is the cumulative layout shift observed during the page session. N/A means the browser did not provide a reliable measurement; it is not zero.</p>'+
 '<h2>Engineering interpretation and recommended actions</h2><p>Priorities below are ranked from the values and layout evidence captured in this run. They are investigation directions, not claims that a particular root cause has already been proven.</p>'+engineeringRecommendationsHtml+
 '<h2>Diagnostics</h2><p>Console/runtime errors: '+htmlEscape(errors.length)+' · Failed requests: '+htmlEscape(failedRequests.length)+' · Aborted requests: '+htmlEscape(abortedRequests.length)+'.</p><ul>'+errors.map(error=>'<li>'+htmlEscape(error)+'</li>').join("")+'</ul><ul>'+failedRequests.map(item=>'<li>'+htmlEscape(item.url+" — "+item.error)+'</li>').join("")+'</ul>'+
 '<p class="foot">AUTONOMIQ · Performance observations from this browser session. Results vary with network, cache, browser and server conditions.</p>'+
 '</body></html>';
 const performancePdf=await renderPdf(performanceHtml);const performancePdfBase64=toBase64(performancePdf);
 const normalizeLabel=value=>String(value||"").replace(/\\s+/g," ").trim().toLowerCase();
 const guideUsedScreenshots=new Set();
 const guideScreenshot=(name,caption)=>{
  const image=screenshots[name];
  if(!image||guideUsedScreenshots.has(name))return "";
  guideUsedScreenshots.add(name);
  return '<figure class="shot"><img src="'+screenshotSrc(image)+'" alt="'+htmlEscape(caption)+'"><figcaption><b>'+htmlEscape(caption)+'</b><small>'+htmlEscape(name)+'</small></figcaption></figure>';
 };
 const loginGuide=authAttempted?
  '<section class="chapter"><h2>1. Signing in to this website</h2><p><b>Website login page:</b> '+htmlEscape(authLoginUrl||"Not recorded")+'</p><ol><li>Open the website login page and confirm the address bar shows the correct website domain.</li><li>Enter the email address or username registered with this website in its Email / Username field.</li><li>Enter the password you created for this website. Keep it private; AUTONOMIQ does not print it in this guide.</li><li>Select the Sign in / Log in button once and wait for the signed-in destination page to load.</li><li>Confirm that the login form has disappeared and the website workspace or dashboard is visible.</li></ol><div class="callout"><b>Result from this audit: '+(authSucceeded?"AUTHENTICATION VERIFIED":"AUTHENTICATION NOT VERIFIED")+'</b><br>Post-login destination: '+htmlEscape(authDestinationUrl||"Not recorded")+'. Credentials are never included in this PDF.</div>'+guideScreenshot("login-page","Actual website sign-in page before credentials were entered")+'</section>'
  :'<section class="chapter"><h2>Signing in</h2><p>No login form was detected in the browser session. If this website requires an account, use the website Sign in link and the email/username and password registered with that website.</p></section>';
 const guideSections=pages.map((p,index)=>{
  const pageNo=index+1;
  const sourcePageNo=Number(p._sourceIndices?.[0]||pageNo);
  const sectionName=p.section||p.title||("Page "+pageNo);
  const controls=p.guide?.controls||[];
  const forms=p.guide?.forms||[];
  const nav=p.guide?.navigation||[];
  const headings=p.guide?.headings||[];
  const actions=p.interactions?.details||[];
  const controlRows=controls.map(control=>{
   const action=actions.find(item=>normalizeLabel(item.label)===normalizeLabel(control.label));
   const status=action?String(action.status||"unknown").replace(/_/g," "):"not tested";
   const observed=action?(action.observedResult||action.reason||"No outcome detail was recorded."):"This control was detected but not individually exercised in this run.";
   const screenshot=action?.screenshotName?guideScreenshot(action.screenshotName,"After clicking "+control.label+" · "+status):"";
   const confirmation=action?.status==="needs_confirmation"?'<p class="warning">Not clicked. This action needs explicit approval because it may change data, execute a workflow, send a message, publish content or consume credits.</p>':"";
   return '<article class="control"><div class="control-head"><b>'+htmlEscape(control.label||"Unlabelled control")+'</b><span class="status '+htmlEscape(action?.status||"not_tested")+'">'+htmlEscape(status)+'</span></div><p><b>Control type:</b> '+htmlEscape(control.role||"control")+' · <b>Input type:</b> '+htmlEscape(control.type||"—")+'</p><p><b>Observed result:</b> '+htmlEscape(observed)+'</p>'+(action?.reason?'<p><b>Verification detail:</b> '+htmlEscape(action.reason)+'</p>':"")+confirmation+screenshot+'</article>';
  }).join("");
  const formHtml=forms.map((form,formIndex)=>'<div class="form"><b>Form '+(formIndex+1)+' · '+htmlEscape(form.method||"Unknown method")+'</b><ul>'+(form.fields||[]).map(field=>{
   let instruction="Enter the value requested by the field label.";
   if(field.type==="password")instruction="Enter the password created for this website. Never share it.";
   else if(field.type==="email")instruction="Enter the email address registered with this website.";
   else if(field.type==="checkbox"||field.type==="radio")instruction="Choose this option only when it matches your intended choice.";
   else if(field.type==="file")instruction="Choose the file requested by the website and confirm it is the correct file before uploading.";
   return '<li><b>'+htmlEscape(field.label||"Unlabelled field")+'</b> · '+htmlEscape(field.type||"text")+' · '+(field.required?"Required":"Optional")+'<br>'+htmlEscape(instruction)+'</li>';
  }).join("")+'</ul><p class="muted">This audit inspected the form fields. It did not submit the form.</p></div>').join("");
  const navigationHtml=nav.length?'<ul>'+nav.map(item=>'<li><b>'+htmlEscape(item.label||"Link")+'</b> — opens '+htmlEscape(item.href||"destination not recorded")+'</li>').join("")+'</ul>':'<p>No ordinary page links were extracted. Use the section navigation shown in the screenshot.</p>';
  const headingHtml=headings.length?'<ul>'+headings.map(heading=>'<li>'+htmlEscape(heading)+'</li>').join("")+'</ul>':'<p>No semantic headings were detected on this page.</p>';
  const pageShots=["desktop","tablet","mobile"].map(device=>guideScreenshot("section-"+String(sourcePageNo).padStart(2,"0")+"-"+device,sectionName+" · "+device.toUpperCase()+" screenshot")).join("");
  const interactionShots=actions.flatMap(action=>[
    ...(action.pointerScreenshotName&&screenshots[action.pointerScreenshotName]?[guideScreenshot(action.pointerScreenshotName,"Before click · QA pointer on "+action.label)]:[]),
    ...(action.screenshotName&&screenshots[action.screenshotName]?[guideScreenshot(action.screenshotName,"After click · observed result for "+action.label)]:[])
   ]).join("");
  const interactionList=actions.map((action,index)=>{
   const status=String(action.status||"unknown").replace(/_/g," ");
   const instruction=action.status==="needs_confirmation"
    ?"This action was not executed. Obtain the website owner's approval before using it."
    :action.status==="passed"
     ?"Select or click this control to reproduce the observed action on the website."
     :"This action did not produce a verified result in this audit. Test it manually before relying on it.";
   const timing=Number.isFinite(action.durationMs)?" · Browser observation "+Math.round(action.durationMs)+" ms":"";
   return '<li><b>Step '+(index+1)+': '+htmlEscape(action.label)+'</b> — '+htmlEscape(status)+
    '<br><b>How to use:</b> '+htmlEscape(instruction)+
    '<br><b>What happened:</b> '+htmlEscape(action.observedResult||"No verified outcome was recorded.")+
    '<br><b>Verification:</b> '+htmlEscape(action.reason||"No additional verification detail was recorded.")+
    '<span class="muted">'+htmlEscape(timing)+'</span></li>';
  }).join("");
  const untested=controls.filter(control=>!actions.some(action=>normalizeLabel(action.label)===normalizeLabel(control.label))).length;
  const routeInstruction=p.section?'From the website sidebar, select <b>'+htmlEscape(p.section)+'</b>.':'Open the page URL shown below.';
  const failure=!!p.inspectionError||p.title==="Section navigation failed"||p.title==="Section content did not change"||p.title==="Authentication session expired";
  return '<section class="chapter"><div class="eyebrow">Website page '+pageNo+' of '+pages.length+'</div><h2>'+htmlEscape(sectionName)+'</h2><p class="url">'+htmlEscape(p.url)+'</p>'+
   '<div class="callout"><b>How to open this page</b><br>'+routeInstruction+'</div>'+
   (failure?'<div class="warning"><b>Not verified:</b> '+htmlEscape((actions[0]||{}).reason||"The browser could not confirm this page or section.")+'</div>':"")+
   '<h3>What this page contains</h3>'+headingHtml+
   '<h3>Navigation options</h3>'+navigationHtml+
   (formHtml?'<h3>Forms and fields</h3>'+formHtml:"")+
   '<h3>Buttons, menus and controls</h3>'+(controlRows||'<p>No visible controls were extracted from this page.</p>')+
   '<h3>Action summary</h3>'+(interactionList?'<ol class="steps">'+interactionList+'</ol>':'<p>No controls were individually clicked on this page.</p>')+
   '<p class="muted">'+untested+' detected controls were not individually exercised. A detected label is not proof that the feature works.</p>'+
   '<h3>Page screenshots · desktop → tablet → mobile</h3>'+(pageShots||'<p>No screenshot was saved for this page.</p>')+
   (interactionShots?'<h3>Individual interaction screenshots</h3>'+interactionShots:"")+
   '</section>';
 }).join("");
 const additionalGuideEvidence=Object.keys(screenshots).filter(name=>!guideUsedScreenshots.has(name)).map(name=>guideScreenshot(name,describeScreenshot(name))).join("");
 const guideContents='<section class="toc"><h2>Quick start and contents</h2><p>This manual describes only pages and controls observed during this audit. A detected control is not proof that its complete business workflow has been verified.</p><ol>'+(authAttempted?'<li>Website sign-in and session verification</li>':'<li>Opening the website</li>')+pages.map((p,index)=>'<li>'+htmlEscape(p.section||p.title||("Page "+(index+1)))+' — '+htmlEscape(p.title==="Section navigation failed"||p.title==="Section content did not change"?"not verified":"observed")+'</li>').join("")+'<li>Forms, field guidance and safe actions</li><li>Known limitations and required approvals</li></ol></section>';
 const guideHtml='<!doctype html><html><head><meta charset="utf-8"><style>'+
 '@page{size:A4;margin:18mm 16mm 20mm}*{box-sizing:border-box}body{font-family:Inter,Arial,sans-serif;color:#172033;font-size:10px;line-height:1.6}h1{font-size:28px;line-height:1.2;margin:0 0 8px;color:#fff}h2{font-size:20px;color:#152544;margin:0 0 8px}h3{font-size:13px;color:#29456d;margin:18px 0 8px}p{margin:5px 0 9px}.cover{padding:28px;background:#101a33;border-radius:15px;color:#fff;margin-bottom:22px}.cover p{color:#d7e1f2}.eyebrow{font-size:8px;text-transform:uppercase;letter-spacing:1.4px;color:#0f9d8a;font-weight:bold;margin-bottom:8px}.url{font-size:8px;color:#667085;overflow-wrap:anywhere;border-bottom:1px solid #e4e9f1;padding-bottom:10px}.chapter{break-before:page;page-break-before:always}.callout{background:#f1f5ff;border:1px solid #dce5fa;border-radius:10px;padding:12px 14px;margin:12px 0}.warning{background:#fff7e8;border:1px solid #f2d39a;border-radius:9px;padding:10px 12px;color:#8a4b00}.control,.form{border:1px solid #e0e6ef;border-radius:10px;padding:11px 13px;margin:9px 0;break-inside:avoid}.control-head{display:flex;justify-content:space-between;gap:10px;align-items:center}.status{font-size:8px;text-transform:uppercase;font-weight:bold;padding:3px 7px;border-radius:20px;background:#edf2f8;color:#475467}.status.passed{background:#e7f7ef;color:#087443}.status.needs_confirmation,.status.no_change,.status.failed,.status.not_tested{background:#fff2e0;color:#945000}.shot{margin:10px 0 15px;padding:9px;border:1px solid #dce3ef;border-radius:10px;break-inside:avoid;page-break-inside:avoid}.shot img{width:100%;height:auto;max-height:145mm;object-fit:contain;display:block;border-radius:6px;background:#f4f6fa}.shot figcaption{font-size:9px;margin-top:7px;color:#344054}.shot small{display:block;font-size:8px;color:#667085;overflow-wrap:anywhere}.muted{font-size:8px;color:#667085}li{margin:8px 0;padding-left:3px}.steps li{padding:8px 10px;border-left:3px solid #35b7a6;background:#f8fbff;border-radius:6px;break-inside:avoid}.foot{border-top:1px solid #e2e8f0;padding-top:9px;margin-top:25px;font-size:8px;color:#667085}.toc{border:1px solid #dce4f0;border-radius:12px;padding:14px 16px;margin:14px 0;background:#fbfcff}.toc h2{margin:0 0 8px}.toc ol{margin:0;padding-left:20px;columns:2;column-gap:24px}.toc li{margin:5px 0;break-inside:avoid}.chapter{break-before:page;page-break-before:always}.shot{break-inside:avoid;page-break-inside:avoid}.shot img{max-height:145mm;object-fit:contain}'+
 '</style></head><body>'+
 '<section class="cover"><div class="eyebrow">AUTONOMIQ · Website-specific operating instructions</div><h1>Website user manual</h1><p>'+htmlEscape(context.targetUrl)+'</p><p>Prepared '+htmlEscape(reportDate)+' · Run ID '+htmlEscape(context.jobId||"Not recorded")+'</p><p>Generated from actual browser observations, screenshots and safe interaction results. This manual explains the submitted website, not AUTONOMIQ.</p></section>'+
 guideContents+
 '<h2>Before you begin</h2><ul><li>Use a current version of Chrome, Edge or another supported browser.</li><li>Keep the website URL and an authorized account for the target website ready.</li><li>Use your own account or a test account supplied by the website owner. Never share passwords or one-time codes in this report.</li><li>If the website uses MFA, SSO or CAPTCHA, complete its normal verification flow yourself.</li></ul>'+
 '<h2>How to use this guide</h2><p>Each chapter corresponds to a page or application section detected during the audit. Follow the navigation instruction, review the screenshot, then use the control-by-control results. The status beside each control shows whether Chromium verified a visible result, found no change, encountered an error, or held the action for approval. A control is not considered working merely because it appears on screen.</p>'+
 loginGuide+
 '<h2>Website navigation overview</h2><p>'+htmlEscape(pages.filter(p=>p.section).map(p=>p.section).join(" · ")||"No sidebar sections were confirmed")+'</p>'+
 guideSections+
 '<section class="chapter"><h2>Additional browser screenshots and evidence</h2><p>All remaining screenshots captured during the browser session are included below. This appendix preserves images that are not tied to a single page chapter, including redirected-route captures and supplementary visual evidence.</p>'+(additionalGuideEvidence||'<p>No additional screenshots were available.</p>')+'</section>'+
 '<section class="chapter"><h2>Actions that need approval</h2><p>Buttons that can create records, execute workflows, generate paid AI output, send messages, upload private files, publish content, make payments or change account settings are not clicked automatically. Review the exact control and its expected effect before authorizing it. If a website generates images or other AI content, this audit will show the generation control and its screenshot but will not spend credits without a separate explicit approval.</p><h2>Coverage and limitations</h2><p>Pages discovered: '+htmlEscape(coverage.pagesDiscovered)+' · Pages inspected: '+htmlEscape(pagesTested)+' · Sections inspected: '+htmlEscape(coverage.navigationSectionsTested)+' / '+htmlEscape(coverage.navigationSectionsDiscovered)+'.</p><p>Unvisited pages, failed navigation, CAPTCHA, MFA, SSO, bot protection and controls that were not individually exercised are not represented as verified instructions. Forms are inspected but not submitted.</p><p class="foot">AUTONOMIQ · Website-specific user guide generated from this browser session. Credentials and sensitive form values are excluded.</p></section>'+
 '</body></html>';
 const guidePdf=await renderPdf(guideHtml);const guidePdfBase64=toBase64(guidePdf);
 await page.evaluate(()=>{document.querySelectorAll('input[type=password]').forEach(e=>e.value="");document.querySelectorAll('input[autocomplete=username],input[type=email],input[name*=user i],input[name*=email i]').forEach(e=>e.value="••••••");});
 await flushScreenshotEvidence();
 return {ok:true,title:home.title,pages,findings,score,summaryCounts,coverage,errors,failedRequests,abortedRequests,screenshotNames:Object.keys(screenshots),progressProbe,pdfBase64,performancePdfBase64,guidePdfBase64,authAttempted,authSucceeded,authLoginUrl,authDestinationUrl,elapsedMs:Date.now()-started};
};`;
Deno.serve(async(req)=>{
 if(req.method!=="POST")return json({error:"METHOD_NOT_ALLOWED"},405);
 const bearer=(req.headers.get("Authorization")??"").replace(/^Bearer\\s+/i,"").trim() || (req.headers.get("x-autonomiq-worker-token")??"").trim();
 const {data:tokenValid,error:tokenError}=await admin.rpc("verify_browserless_worker_token",{p_token:bearer});
 if(tokenError||tokenValid!==true)return json({error:"UNAUTHORIZED"},401);
 const {count:connectedCount}=await admin.from("integrations").select("id",{count:"exact",head:true}).eq("provider","browserless").eq("status","connected");
 if(!connectedCount)return json({ok:true,runner:"browserless",configured:false,processed:[]});
 const body=await req.json().catch(()=>({}));const limit=Math.max(1,Math.min(1,Number(body.limit)||1));
 await admin.from("website_audit_runner_status").upsert({id:"browserless",last_seen_at:new Date().toISOString(),runner_version:"browserless-puppeteer-v2"},{onConflict:"id"});
 const processed=[];
 for(let i=0;i<limit;i++){
  const {data:job,error:claimError}=await admin.rpc("claim_website_audit_job",{p_runner_id:"browserless"});
  if(claimError)throw claimError;
  const row=Array.isArray(job)?job[0]:job;
  if(!row)break;
  const stamp=()=>new Date().toISOString();
  const events=Array.isArray(row.events)?row.events:[];
  const addEvent=(label:string,detail:string,status:string="running")=>events.push({at:stamp(),label,detail,status});
  try{
   const {data:integration,error:integrationError}=await admin.from("integrations").select("id").eq("workspace_id",row.workspace_id).eq("provider","browserless").eq("status","connected").order("created_at",{ascending:false}).limit(1).maybeSingle();
   if(integrationError||!integration)throw Object.assign(new Error("Connect Browserless Cloud Browser in Integrations to run Website Lab without GitHub Actions."),{code:"BROWSERLESS_NOT_CONNECTED"});
   const {data:credential,error:credentialError}=await admin.from("integration_credentials").select("vault_secret_id").eq("integration_id",integration.id).is("revoked_at",null).or("owner_user_id.eq."+row.user_id+",sharing_scope.eq.workspace").order("created_at",{ascending:false}).limit(1).maybeSingle();
   if(credentialError||!credential?.vault_secret_id)throw Object.assign(new Error("Browserless credential is missing. Reconnect Browserless in Integrations."),{code:"BROWSERLESS_CREDENTIAL_MISSING"});
   const {data:secret,error:secretError}=await admin.rpc("read_vault_secret",{p_secret_id:credential.vault_secret_id});
   if(secretError||typeof secret!=="string")throw Object.assign(new Error("Browserless token could not be read from Vault."),{code:"BROWSERLESS_SECRET_UNAVAILABLE"});
   const token=JSON.parse(secret).api_key;if(typeof token!=="string"||token.length<20)throw Object.assign(new Error("Browserless token is invalid. Reconnect the integration."),{code:"BROWSERLESS_SECRET_INVALID"});
   let auth:any=null;
   if(row.auth_session_id&&row.auth_session_expires_at&&new Date(row.auth_session_expires_at).getTime()>Date.now()){
    const {data:authSecret,error:authError}=await admin.rpc("read_vault_secret",{p_secret_id:row.auth_session_id});
    if(authError||typeof authSecret!=="string")throw Object.assign(new Error("The encrypted website login session could not be read."),{code:"AUTH_SESSION_UNAVAILABLE"});
    auth=JSON.parse(authSecret);
   }
   addEvent("Launching Browser","Starting managed Chromium through Browserless Cloud.");
   if(auth)addEvent("Resuming authenticated session","Using the encrypted one-time sign-in handoff; authentication will be confirmed from the post-login browser state.");
   await admin.from("website_audit_jobs").update({
    stage:"launching_browser",
    progress:Math.max(Number(row.progress)||0,auth?14:8),
    error:null,
    events,
    live_action:auth?"Secure sign-in received; Chromium is authenticating":"Launching managed Chromium",
    live_page_url:auth?.loginUrl||row.target_url,
    live_updated_at:stamp(),
    updated_at:stamp()
   }).eq("id",row.id);
   const options=row.options&&typeof row.options==="object"?row.options:{};
   const auditStartedAt=Number(options._auditStartedAt)||Date.now();
   const resumeCursor=options._auditCursor&&typeof options._auditCursor==="object"?options._auditCursor:{};
   const browserBatchSize=resumeCursor.phase==="tablet"||resumeCursor.phase==="mobile"?10:2;
   const progressToken=crypto.randomUUID().replace(/-/g,"")+crypto.randomUUID().replace(/-/g,"");
   const progressDigest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(progressToken)));
   const progressTokenHash=Array.from(progressDigest).map(value=>value.toString(16).padStart(2,"0")).join("");
   const priorScreenshotPaths=options._progressScreenshotPaths&&typeof options._progressScreenshotPaths==="object"?options._progressScreenshotPaths:{};
   const priorScreenshotFiles=Object.entries(priorScreenshotPaths).filter((entry):entry is [string,string]=>typeof entry[0]==="string"&&typeof entry[1]==="string");
   let previousScreenshotUrls:Record<string,string>={};
   const restorableScreenshotPaths:Record<string,string>={};
   if(priorScreenshotFiles.length){
    const {data:signedScreenshots,error:signedScreenshotError}=await admin.storage.from("autonomiq-artifacts").createSignedUrls(priorScreenshotFiles.map(entry=>entry[1]),600);
    if(signedScreenshotError)console.warn("Some prior Website Lab screenshots could not be signed; continuing with the available evidence.",String(signedScreenshotError.message||signedScreenshotError).slice(0,240));
    const signedRows=Array.isArray(signedScreenshots)?signedScreenshots:[];
    const missingScreenshotNames:string[]=[];
    for(let index=0;index<priorScreenshotFiles.length;index++){
     const [fileName,storagePath]=priorScreenshotFiles[index];
     const signedUrl=signedRows[index]?.signedUrl;
     if(typeof signedUrl==="string"&&/^https:\/\//i.test(signedUrl)){
      previousScreenshotUrls[fileName.replace(/\.jpg$/i,"")]=signedUrl;
      restorableScreenshotPaths[fileName]=storagePath;
     }else missingScreenshotNames.push(fileName);
    }
    if(missingScreenshotNames.length)console.warn("Omitting missing prior Website Lab screenshots instead of aborting the audit.",missingScreenshotNames.slice(0,20));
   }
   const {error:progressTokenError}=await admin.from("website_audit_jobs").update({options:{...options,_progressTokenHash:progressTokenHash,_progressScreenshotPaths:restorableScreenshotPaths,_auditStartedAt:auditStartedAt}}).eq("id",row.id).eq("workspace_id",row.workspace_id);
   if(progressTokenError)throw new Error("Could not initialize the secure live browser progress channel.");
   const profiles=(Array.isArray(options.viewportProfiles)?options.viewportProfiles.slice(0,56):[{device:"Desktop",maker:"Generic",group:"Laptops & desktops",width:1440,height:900},{device:"Tablet",maker:"Generic",group:"Tablets",width:820,height:1180},{device:"Mobile",maker:"Generic",group:"Phones",width:390,height:844}]).sort((a:any,b:any)=>{
    const order:any={"Laptops & desktops":0,"Tablets":1,"Phones":2};
    return (order[a.group]??3)-(order[b.group]??3);
   });
   const target = new URL(row.target_url);
   if (!["http:","https:"].includes(target.protocol) || (target.port && !["80","443"].includes(target.port))) throw new Error("Website Lab only permits public HTTP/HTTPS targets on standard ports.");
   await assertPublicHostname(target.hostname);
   if (auth?.loginUrl) { const loginTarget = new URL(auth.loginUrl); if (loginTarget.origin !== target.origin) throw new Error("Website sign-in URL must stay on the audited site origin."); await assertPublicHostname(loginTarget.hostname); }
   // The AUTONOMIQ login page authenticates through this project's Supabase Auth/Functions API.
   // Permit only this exact Supabase project host for AUTONOMIQ's own audit; all other
   // targets retain the strict same-origin + Google Fonts allowlist.
   const autonomiqTarget = target.hostname.toLowerCase() === "autonomiq-nu.vercel.app";
   const authApiHost = autonomiqTarget ? new URL(url).hostname.toLowerCase() : null;
   const progressApiHost=new URL(url).hostname.toLowerCase();
   const allowedDomains = Array.from(new Set([
    target.hostname.toLowerCase(),
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    progressApiHost,
    ...(authApiHost ? [authApiHost] : []),
   ]));
   const browserlessEndpoint = new URL("https://production-sfo.browserless.io/chromium/function");
   browserlessEndpoint.searchParams.set("token", token);
   browserlessEndpoint.searchParams.set("trackingId","autonomiq-website-audit-"+row.id);
   // Keep each HTTP execution below Supabase Edge Functions' 150s request-idle ceiling.
   // The full audit can span several checkpointed Browserless batches (about 15–20 minutes
   // end-to-end) without one long request being cut off by the Supabase gateway.
   browserlessEndpoint.searchParams.set("timeout","105000");
   const response=await fetch(browserlessEndpoint.toString(),{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({code:browserCode,context:{targetUrl:row.target_url,auth,allowedDomains,maxPages:Math.min(100,Number(options.maxPages)||100),viewportProfiles:profiles,maxProfiles:56,jobId:row.id,progressToken,progressUrl:url+"/functions/v1/website-audit-browserless-progress",cursor:options._auditCursor||null,previousPages:Array.isArray(options._partialPages)?options._partialPages:[],previousErrors:Array.isArray(options._partialErrors)?options._partialErrors:[],previousFailedRequests:Array.isArray(options._partialFailedRequests)?options._partialFailedRequests:[],previousAbortedRequests:Array.isArray(options._partialAbortedRequests)?options._partialAbortedRequests:[],batchSize:browserBatchSize,auditStartedAt,previousElapsedMs:Number(options._partialElapsedMs)||0,previousScreenshotUrls}}),signal:AbortSignal.timeout(115000)});
   const responseText=await response.text();
   let result:any={};
   try{result=JSON.parse(responseText);}catch{result={message:responseText};}
   if(!response.ok||(result?.ok!==true&&result?.requiresAuthentication!==true)){
    const resultShape=typeof result==="object"&&result!==null?Object.keys(result).join(","):typeof result;
    const compactResult=JSON.stringify(result,(key,value)=>/base64|screenshot|pdf/i.test(key)?"[omitted]":value);
    const providerDetail=String(result?.error?.message||result?.error||result?.message||compactResult||"").replace(/[\r\n\t]+/g," ").slice(0,500);
    const message=response.status===401||response.status===403?"Browserless rejected the stored API token. Reconnect Browserless in Integrations.":providerDetail?("Browserless returned HTTP "+response.status+" ("+response.headers.get("content-type")+", keys: "+resultShape+"): "+providerDetail):"Browserless could not complete the browser audit (HTTP "+response.status+").";
    console.error("Browserless execution failed",JSON.stringify({status:response.status,detail:providerDetail.slice(0,180)}));
    throw Object.assign(new Error(message),{code:"BROWSERLESS_EXECUTION_FAILED"});
   }
   if(result.requiresAuthentication){
    const transientAuth=result.authTransient===true&&Boolean(row.auth_session_id);
    const attempts=Number(row.attempt_count)||1;
    const maxAttempts=Number(row.max_attempts)||3;
    if(transientAuth&&attempts<maxAttempts){
     addEvent("Authentication still processing","The login service has not returned a final response. The encrypted sign-in handoff and completed browser checkpoints are retained; retrying without requesting credentials again.","waiting");
     await admin.from("website_audit_jobs").update({
      status:"queued",stage:"authenticating",progress:Math.max(14,Number(row.progress)||0),
      lease_expires_at:null,next_attempt_at:new Date(Date.now()+20000).toISOString(),
      auth_session_id:row.auth_session_id,auth_session_expires_at:row.auth_session_expires_at,
      options:{...options,_progressTokenHash:null},
      events,live_action:"Sign-in is still processing · retrying securely without another credential prompt",
      live_page_url:String(result.url||row.target_url),live_updated_at:stamp(),error:null,updated_at:stamp()
     }).eq("id",row.id);
     processed.push({id:row.id,status:"queued",reason:"authentication_pending"});continue;
    }
    if(row.auth_session_id)await admin.rpc("delete_website_audit_auth_session",{p_job_id:row.id});
    addEvent(result.authAttempted?"Website sign-in was not confirmed":"Website sign-in required",String(result.authMessage||"Enter website credentials to continue."),"waiting");
    let liveScreenshotPath=row.live_screenshot_path||null;
    if(typeof result.screenshotBase64==="string"&&result.screenshotBase64.length<8_000_000){
     const imageBytes=Uint8Array.from(atob(result.screenshotBase64),c=>c.charCodeAt(0));
     const imagePath=row.workspace_id+"/audits/"+row.user_id+"/"+row.id+"/live/sign-in.jpg";
     const {error:imageError}=await admin.storage.from("autonomiq-artifacts").upload(imagePath,imageBytes,{contentType:"image/jpeg",upsert:true,cacheControl:"0"});
     if(!imageError)liveScreenshotPath=imagePath;
    }
    const preservedOptions={...options,_progressTokenHash:null};
    await admin.from("website_audit_jobs").update({
     status:"awaiting_credentials",stage:"awaiting_credentials",progress:20,attempt_count:0,
     lease_expires_at:null,auth_session_id:null,auth_session_expires_at:null,
     options:preservedOptions,
     error:{code:"AUTH_REQUIRED",message:String(result.authMessage||"This website requires sign-in.")},
     events,live_screenshot_path:liveScreenshotPath,live_page_url:String(result.url||row.target_url),
     live_action:result.authAttempted?"Credentials were entered, but sign-in was not confirmed. Check the account or complete CAPTCHA/MFA/SSO.":"Sign-in page detected; credentials are required.",
     live_updated_at:stamp(),updated_at:stamp()
    }).eq("id",row.id);
    processed.push({id:row.id,status:"awaiting_credentials"});continue;
   }
   const {data:latestProgressJob}=await admin.from("website_audit_jobs").select("events,options").eq("id",row.id).maybeSingle();
   if(Array.isArray(latestProgressJob?.events)){events.splice(0,events.length,...latestProgressJob.events);}
   const latestOptions=latestProgressJob?.options&&typeof latestProgressJob.options==="object"?latestProgressJob.options:{};
   const screenshotPaths:any=latestOptions._progressScreenshotPaths&&typeof latestOptions._progressScreenshotPaths==="object"?{...latestOptions._progressScreenshotPaths}:{};
   const expectedScreenshotNames=Array.isArray(result.screenshotNames)?result.screenshotNames:[];
   const missingScreenshotNames=expectedScreenshotNames.filter((name:string)=>typeof screenshotPaths[name+".jpg"]!=="string");
   if(missingScreenshotNames.length)throw new Error("Chromium captured "+missingScreenshotNames.length+" screenshots that could not be persisted to private storage. Diagnostics: "+JSON.stringify(result.progressProbe||{}).slice(0,700)+". The report was not finalized with missing evidence.");
   if(result.partial===true){
    if(auth&&result.authSucceeded===true&&result.authState&&typeof result.authState==="object"){
     const {data:storedAuthState,error:storeAuthStateError}=await admin.rpc("persist_website_audit_browser_state_internal",{
      p_job_id:row.id,p_user_id:row.user_id,p_auth_payload:{...auth,browserState:result.authState}
     });
     if(storeAuthStateError||storedAuthState?.ok!==true)throw new Error("Could not securely preserve the authenticated browser session for the next audit batch.");
     addEvent("Authenticated browser session secured","The verified browser cookies and origin storage were encrypted in Supabase Vault. The next isolated batch will restore this session without requesting the website password again.","done");
    }
    const partialPages=Array.isArray(result.pages)?result.pages:[];
    const nextOptions={...latestOptions,_auditCursor:result.cursor||null,_partialPages:partialPages,_partialElapsedMs:(Number(latestOptions._partialElapsedMs)||0)+(Number(result.elapsedMs)||0),_partialErrors:Array.isArray(result.errors)?result.errors:[],_partialFailedRequests:Array.isArray(result.failedRequests)?result.failedRequests:[],_partialAbortedRequests:Array.isArray(result.abortedRequests)?result.abortedRequests:[],_progressTokenHash:null};
    const nextProgress=Math.min(88,20+Math.round(65*partialPages.length/Math.max(1,Number(options.maxPages)||100)));
    const checkpointAt=stamp();
    addEvent("Exploration checkpoint saved","Saved "+partialPages.length+" verified page/section records and "+Object.keys(screenshotPaths).length+" private screenshots. The next isolated Chromium batch will resume from the saved section and URL cursor.","done");
    const {error:checkpointError}=await admin.from("website_audit_jobs").update({status:"queued",stage:"discovering_pages",attempt_count:0,lease_expires_at:null,next_attempt_at:new Date(Date.now()+5000).toISOString(),options:nextOptions,error:null,events,live_action:"Authenticated website exploration checkpoint saved; next batch queued",live_page_url:String(result.authDestinationUrl||row.target_url),live_updated_at:checkpointAt,updated_at:checkpointAt}).eq("id",row.id).eq("workspace_id",row.workspace_id);
    if(checkpointError)throw new Error("Could not save the resumable website exploration checkpoint.");
    processed.push({id:row.id,status:"queued",partial:true,pages:partialPages.length,screenshots:Object.keys(screenshotPaths).length});
    continue;
   }
   const storage=admin.storage.from("autonomiq-artifacts"),base=row.workspace_id+"/audits/"+row.user_id+"/"+row.id;
   if(typeof result.pdfBase64!=="string"||result.pdfBase64.length>40_000_000)throw new Error("Browser audit PDF is missing or exceeds the 40 MB evidence-report limit.");
   const pdfBytes=Uint8Array.from(atob(result.pdfBase64),c=>c.charCodeAt(0)),reportPath=base+"/report.pdf";
   const {error:pdfError}=await storage.upload(reportPath,pdfBytes,{contentType:"application/pdf",upsert:true,cacheControl:"0"});
   if(pdfError)throw new Error("Could not store the private PDF audit report.");
   const reportPaths:any={audit:reportPath};
   for(const [kind,key] of [["performance","performancePdfBase64"],["guide","guidePdfBase64"]]){
    const encoded=(result as any)[key];
    const reportLimit=kind==="performance"?12_000_000:40_000_000;
    if(typeof encoded!=="string"||encoded.length>reportLimit)throw new Error("The "+kind+" PDF report is missing or exceeds the configured evidence-report size limit.");
    const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),path=base+"/"+kind+"-report.pdf";
    const {error:uploadError}=await storage.upload(path,bytes,{contentType:"application/pdf",upsert:true,cacheControl:"0"});
    if(uploadError)throw new Error("Could not store the private "+kind+" PDF report.");
    reportPaths[kind]=path;
   }
   const pages=Array.isArray(result.pages)?result.pages:[],findings=Array.isArray(result.findings)?result.findings:[];
   let aiAnalysis:any=null,aiProvider:string|undefined,aiModel:string|undefined;
   try{
    const aiResponse=await fetch(url+"/functions/v1/model-gateway",{method:"POST",headers:{Authorization:"Bearer "+service,"Content-Type":"application/json","x-request-id":"website-audit-"+row.id+"-analysis"},body:JSON.stringify({workspaceId:row.workspace_id,userId:row.user_id,task:"json",responseFormat:"json",mode:"auto",maxTokens:1400,temperature:0.1,messages:[
     {role:"system",content:"You are AUTONOMIQ's website QA analyst. Analyze only the supplied verified browser evidence. Return ONLY valid JSON with keys executiveSummary:string, rootCauses:array of {issue,title,evidence,impact,confidence}, priorityActions:array of {priority,title,why,steps,expectedResult}, verifiedBehavior:string[], blockedOrSkipped:string[], nextSteps:string[]. Do not invent tests, metrics, page content or causes. Distinguish observed facts from likely causes. Never recommend unsafe or destructive actions."},
     {role:"user",content:JSON.stringify({targetUrl:row.target_url,score:result.score,pages,findings,summaryCounts:result.summaryCounts,coverage:result.coverage}).slice(0,18000)}
    ]}),signal:AbortSignal.timeout(22000)});
    const modelResult=await aiResponse.json().catch(()=>({}));
    if(aiResponse.ok&&modelResult?.ok&&typeof modelResult.content==="string"){
     const parsed=JSON.parse(modelResult.content);
     if(parsed&&typeof parsed.executiveSummary==="string"){aiAnalysis={status:"passed",...parsed,provider:modelResult.provider,model:modelResult.model};aiProvider=modelResult.provider;aiModel=modelResult.model;}
    }
   }catch{}
   const verifiedPages=Number(result.coverage?.pagesTested)||pages.filter((p:any)=>!p.inspectionError&&!["Navigation failed","Section navigation failed","Section content did not change","Authentication session expired"].includes(String(p.title||""))).length;
   const verifiedScore=Math.max(0,Math.min(100,Number(result.score)||0));
   const cappedScore=verifiedPages===0?0:!result.coverage?.crawlComplete?Math.min(verifiedScore,60):verifiedScore;
   const finalScore=result.authAttempted&&!result.authSucceeded?Math.min(cappedScore,40):cappedScore;
   const report={engine:"browserless-chromium-v2",score:finalScore,pagesTested:verifiedPages,pagesAttempted:pages.length,testability:verifiedPages===0?"not_testable":result.coverage?.crawlComplete&&verifiedPages===pages.length?"testable":"partial",targetUrl:row.target_url,summary:(result.authSucceeded?"Authenticated session verified. ":"")+ "Successfully inspected "+verifiedPages+" of "+pages.length+" attempted pages/sections; "+(result.coverage?.pagesDiscovered||pages.length)+" destinations were discovered. "+findings.length+" evidence-backed findings were recorded. "+(result.coverage?.crawlComplete?"All discovered destinations within the configured scope were inspected.":"Coverage is incomplete; unvisited destinations remain unverified.")+" Forms were inspected but not submitted. Consequential actions were held for explicit approval.",summaryCounts:result.summaryCounts||{passed:0,findings:findings.length,critical:0,high:0,medium:0,low:findings.length},pages,findings,screenshots:screenshotPaths,reports:reportPaths,coverage:{...(result.coverage||{}),pagesAttempted:pages.length,pagesTested:verifiedPages},viewportResults:(pages[0]?.responsiveChecks||[]).filter((item:any)=>item.group&&item.group!=="Per-page responsive sweep"),errors:result.errors||[],failedRequests:result.failedRequests||[],abortedRequests:result.abortedRequests||[],authentication:{attempted:!!result.authAttempted,verified:!!result.authSucceeded,loginUrl:result.authLoginUrl||null,destinationUrl:result.authDestinationUrl||null},aiAgent:{name:"AUTONOMIQ Browser QA",status:aiAnalysis?"active":"fallback",plannedPages:verifiedPages,fallbackPages:aiAnalysis?0:Math.max(0,pages.length-verifiedPages),provider:aiProvider||null,model:aiModel||null},aiAnalysis,browser:{provider:"Browserless",elapsedMs:result.coverage?.elapsedMs||result.elapsedMs||null,maxDurationMs:result.coverage?.executionBudgetMs||900000,timeBudgetReached:result.coverage?.executionBudgetReached===true}};
   addEvent("Generating report","Saved "+Object.keys(screenshotPaths).length+" browser screenshots and PDF evidence to private Supabase Storage.","done");
   const completed=stamp();
   await admin.from("website_audit_jobs").update({status:"completed",stage:"completed",progress:100,result:report,report_path:reportPath,report_file_name:"AUTONOMIQ-Website-Audit.pdf",live_screenshot_path:screenshotPaths["section-01-desktop.jpg"]||screenshotPaths["desktop-home.png"]||null,live_page_url:row.target_url,live_action:result.authSucceeded?"Authenticated Browserless Chromium audit completed":"Browserless Chromium audit completed",live_updated_at:completed,events,finished_at:completed,lease_expires_at:null,options:{...options,_progressTokenHash:null,_auditCursor:null,_partialPages:null,_partialElapsedMs:null,_auditStartedAt:null,_partialErrors:null,_partialFailedRequests:null,_partialAbortedRequests:null},error:null,updated_at:completed}).eq("id",row.id);
   if(row.auth_session_id)await admin.rpc("delete_website_audit_auth_session",{p_job_id:row.id});
   processed.push({id:row.id,status:"completed",pages:pages.length,findings:findings.length});
  }catch(error){
   const code=String((error as any)?.code||"BROWSERLESS_AUDIT_FAILED"),message=String(error instanceof Error?error.message:"Browser audit failed").slice(0,500);
   const attempts=Number(row.attempt_count)||1,failed=attempts>=Number(row.max_attempts||3);
   const timedOut=code==="23"||/timeout|timed out|signal timed out/i.test(message);
   const {data:latestFailedProgress}=await admin.from("website_audit_jobs").select("events,options,live_screenshot_path,live_page_url,live_updated_at").eq("id",row.id).maybeSingle();
   if(Array.isArray(latestFailedProgress?.events)){events.splice(0,events.length,...latestFailedProgress.events);}
   const latestFailedOptions=latestFailedProgress?.options&&typeof latestFailedProgress.options==="object"?latestFailedProgress.options:(row.options&&typeof row.options==="object"?row.options:{});
   addEvent(failed?"Browser audit failed":"Browser audit retry scheduled",message,"waiting");
   // Keep encrypted credentials only while a retry is possible. On terminal
   // failure, destroy the Vault handoff and require the user to enter it again.
   if(failed&&row.auth_session_id){
    try{
     const {error:cleanupError}=await admin.rpc("delete_website_audit_auth_session",{p_job_id:row.id});
     if(cleanupError)console.error("Could not remove expired Website Lab auth handoff",cleanupError.message);
    }catch(cleanupError){
     console.error("Could not remove expired Website Lab auth handoff",String(cleanupError).slice(0,180));
    }
   }
   const update={
    status:failed?"failed":"queued",
    stage:failed?"failed":(row.stage||"discovering_pages"),
    progress:failed?0:(Number(row.progress)||0),
    lease_expires_at:null,
    next_attempt_at:new Date(Date.now()+(failed?0:15000)).toISOString(),
    error:{code,message},
    events,
    live_action:row.auth_session_id
      ?(failed?"Authenticated browser resume failed; re-enter credentials to retry":timedOut?"Authenticated browser timed out; retry scheduled":"Authenticated browser request failed; retry scheduled")
      :(failed?"Browser audit failed":timedOut?"Browser audit timed out; retry scheduled":"Browser request failed; retry scheduled"),
    live_updated_at:stamp(),
    auth_session_id:failed?null:row.auth_session_id,
    auth_session_expires_at:failed?null:row.auth_session_expires_at,
    finished_at:failed?stamp():null,
    options:{...latestFailedOptions,_progressTokenHash:null,_progressScreenshotPaths:latestFailedOptions._progressScreenshotPaths&&typeof latestFailedOptions._progressScreenshotPaths==="object"?latestFailedOptions._progressScreenshotPaths:{}},
    updated_at:stamp()
   };
   await admin.from("website_audit_jobs").update(update).eq("id",row.id);
   processed.push({id:row.id,status:failed?"failed":"queued",code});
  }
 }
 return json({ok:true,runner:"browserless",processed});
});