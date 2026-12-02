import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization,apikey,content-type", "Access-Control-Allow-Methods": "POST,OPTIONS", "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const stamp = () => new Date().toISOString();
const MAX_BODY = 2 * 1024 * 1024;

function publicIp(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (v.includes(":")) return !(v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb"));
  const p = v.split(".").map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a,b] = p;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168)) || (a === 198 && (b === 18 || b === 19)) || (a === 203 && b === 0));
}
async function safeUrl(raw: string): Promise<URL> {
  const u = new URL(raw);
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || (u.port && !["80","443"].includes(u.port))) throw new Error("Only public HTTP/HTTPS websites on standard ports can be audited.");
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || ["localhost","metadata.google.internal"].includes(h) || /\.(localhost|local|internal|test|invalid)$/.test(h)) throw new Error("Private and local network targets are not allowed.");
  if (/^[0-9.]+$/.test(h) || h.includes(":")) {
    if (!publicIp(h)) throw new Error("Private or reserved IP targets are not allowed.");
  } else {
    let ips: string[] = [];
    try { ips = await Deno.resolveDns(h, "A"); } catch { /* try IPv6 */ }
    try { ips = [...ips, ...await Deno.resolveDns(h, "AAAA")]; } catch { /* no IPv6 records */ }
    if (!ips.length || ips.some(ip => !publicIp(ip))) throw new Error("The website hostname could not be verified as a public address.");
  }
  u.hash = "";
  return u;
}
async function readLimited(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) { await reader.cancel(); break; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(Math.min(size, MAX_BODY));
  let offset = 0;
  for (const c of chunks) { const part = c.subarray(0, Math.min(c.length, bytes.length - offset)); bytes.set(part, offset); offset += part.length; }
  return new TextDecoder().decode(bytes);
}
async function safeFetch(start: URL): Promise<{ response: Response; body: string; finalUrl: string; elapsed: number }> {
  let current = start;
  for (let redirects = 0; redirects <= 4; redirects++) {
    await safeUrl(current.toString());
    const begin = performance.now();
    const response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(18000), headers: { "User-Agent": "AUTONOMIQ-Site-Audit/1.0", "Accept": "text/html,application/xhtml+xml,*/*;q=0.8" } });
    const elapsed = Math.round(performance.now() - begin);
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || redirects === 4) throw new Error("Website redirected too many times.");
      current = new URL(location, current);
      continue;
    }
    const type = response.headers.get("content-type") || "";
    const body = /text\/html|application\/xhtml\+xml/i.test(type) ? await readLimited(response) : "";
    return { response, body, finalUrl: current.toString(), elapsed };
  }
  throw new Error("Redirect limit exceeded.");
}
function decodeEntities(s: string): string { return s.replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))); }
function analyse(url: string, status: number, headers: Headers, html: string, elapsed: number) {
  const findings: any[] = [];
  const add = (title: string, severity: string, category: string, evidence: string, recommendation: string) => findings.push({ title, severity, category, evidence, recommendation, url });
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim()).slice(0,200);
  const description = decodeEntities(html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i)?.[1] || html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i)?.[1] || "").slice(0,300);
  if (status >= 400) add("Page returned an HTTP error", status >= 500 ? "high" : "medium", "Availability", String(status), "Fix the route, server response or access configuration.");
  if (!title) add("Page title is missing", "low", "SEO and accessibility", "No non-empty title element was found.", "Add a unique descriptive title element.");
  if (!description) add("Meta description is missing", "low", "SEO", "No description meta tag was found.", "Add a concise page description.");
  const images = [...html.matchAll(/<img\b([^>]*)>/gi)];
  const missingAlt = images.filter(m => !/\balt\s*=/.test(m[1])).length;
  if (missingAlt) add("Images missing alternative text", "medium", "Accessibility", missingAlt + " image(s) have no alt attribute.", "Add meaningful alt text or alt=\"\" for decorative images.");
  const forms = [...html.matchAll(/<form\b[\s\S]*?<\/form>/gi)];
  const unlabeled = forms.reduce((n, m) => n + [...m[0].matchAll(/<(input|select|textarea)\b([^>]*)>/gi)].filter(x => !/\baria-label\s*=|\bid\s*=/.test(x[2]) && !/\btype\s*=\s*["']hidden/i.test(x[2])).length, 0);
  if (unlabeled) add("Form controls may lack accessible labels", "medium", "Accessibility", unlabeled + " form control(s) lack an explicit id or aria-label.", "Associate every input with a label or aria-label; verify with a screen reader.");
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)];
  const unnamed = buttons.filter(m => !m[1].match(/aria-label\s*=/i) && !m[2].replace(/<[^>]+>/g,"").trim()).length;
  if (unnamed) add("Buttons may have no accessible name", "medium", "Accessibility", unnamed + " button(s) have no text or aria-label.", "Give each button a clear accessible name.");
  const security = ["content-security-policy","strict-transport-security","x-content-type-options","referrer-policy","x-frame-options"];
  const lower = new Set([...headers.keys()].map(x=>x.toLowerCase()));
  for (const key of security) if (!lower.has(key)) add("Security header missing: " + key, key === "content-security-policy" ? "medium" : "low", "Security", "The response did not include " + key + ".", "Configure an appropriate " + key + " response header.");
  if (new URL(url).protocol !== "https:") add("Website does not use HTTPS", "critical", "Security", "The tested URL uses unencrypted HTTP.", "Enable HTTPS and redirect HTTP traffic to HTTPS.");
  const links = [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>/gi)].map(m=>m[1]);
  const metrics = { responseMs: elapsed, contentLengthBytes: Number(headers.get("content-length") || 0) || null, htmlBytes: new TextEncoder().encode(html).length };
  return { url, httpStatus: status, title, description, metrics, forms: forms.length, images: images.length, links, findings };
}
function safeText(value: unknown): string { return String(value ?? "").replace(/[^\x20-\x7E]/g," ").replace(/\s+/g," ").trim(); }
async function makePdf(report: any): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595,842]);
  let y = 800;
  const add = (value: string, size = 10, isBold = false) => {
    const lines = value.match(/.{1,92}(?:\s|$)/g) || [value];
    for (const line of lines) {
      if (y < 55) { page = pdf.addPage([595,842]); y = 800; }
      page.drawText(line.trim(), { x: 42, y, size, font: isBold ? bold : font, color: rgb(0.16,0.18,0.30), maxWidth: 510 });
      y -= size + 6;
    }
  };
  add("AUTONOMIQ WEBSITE HEALTH AUDIT", 18, true); y -= 5;
  add(report.targetUrl, 9); add("Generated: " + report.generatedAt, 9); y -= 12;
  add("Health score: " + report.score + "/100    Pages checked: " + report.pagesTested, 12, true);
  add(report.summary, 10); y -= 12;
  add("IMPORTANT: This report uses server-side HTTP and HTML inspection. It does not run a real browser, execute JavaScript, render CSS, emulate mobile devices, click controls, or capture screenshots.", 9, true); y -= 10;
  add("PAGE RESULTS", 13, true);
  for (const p of report.pages) {
    add(p.httpStatus + "  " + p.url, 10, true);
    add("Title: " + (p.title || "Missing") + " | Response: " + p.metrics.responseMs + " ms | Forms: " + p.forms + " | Images: " + p.images, 9);
    for (const f of p.findings) add("[" + f.severity.toUpperCase() + "] " + f.title + " — " + f.evidence + " Fix: " + f.recommendation, 8);
    y -= 5;
  }
  add("LIMITATIONS", 12, true);
  add("HTTP checks cannot verify client-side behavior, interactive functionality, layout breakpoints, JavaScript console errors, Core Web Vitals, authenticated routes, or actual browser security behavior. Do not treat untested checks as passing.", 9);
  return await pdf.save();
}
async function updateJob(id: string, values: Record<string, unknown>) {
  const { error } = await admin.from("website_audit_jobs").update({ ...values, updated_at: stamp() }).eq("id", id);
  if (error) throw error;
}
async function processJob(job: any) {
  const id = String(job.id);
  try {
    await updateJob(id, { status:"running", stage:"checking_public_site", progress:5, started_at:stamp(), error:null,
      events:[...(job.events || []), { at:stamp(), label:"Supabase audit worker started", detail:"Checking the public website over HTTPS/HTTP.", status:"running" }] });
    const start = await safeUrl(String(job.target_url));
    const origin = start.origin;
    const queue = [start.toString()];
    const seen = new Set<string>();
    const pages: any[] = [];
    const maxPages = Math.max(1, Math.min(8, Number(job.options?.maxPages || 4)));
    while (queue.length && pages.length < maxPages && Date.now() - new Date(job.started_at || Date.now()).getTime() < 90000) {
      const next = queue.shift()!;
      if (seen.has(next)) continue;
      seen.add(next);
      const result = await safeFetch(new URL(next));
      const data = analyse(result.finalUrl, result.response.status, result.response.headers, result.body, result.elapsed);
      pages.push(data);
      for (const href of data.links) {
        try {
          const u = new URL(decodeEntities(href), result.finalUrl);
          u.hash = "";
          if (u.origin === origin && ["http:","https:"].includes(u.protocol) && !seen.has(u.toString()) && queue.length < 40) queue.push(u.toString());
        } catch { /* ignore malformed links */ }
      }
      await updateJob(id, { progress: Math.min(80, 10 + Math.floor(70 * pages.length / maxPages)), stage:"inspecting_pages",
        events:[...(job.events || []), { at:stamp(), label:"Page inspected", detail:result.finalUrl+" returned HTTP "+result.response.status, status:"done" }] });
    }
    const findings = pages.flatMap(p=>p.findings);
    const weights: Record<string,number> = { critical:25, high:15, medium:7, low:3 };
    const deductions = findings.reduce((n,f)=>n+(weights[f.severity]||1),0);
    const score = Math.max(0,100-deductions);
    const counts = { findings:findings.length, critical:findings.filter(f=>f.severity==="critical").length, high:findings.filter(f=>f.severity==="high").length, medium:findings.filter(f=>f.severity==="medium").length, low:findings.filter(f=>f.severity==="low").length };
    const report = { targetUrl:start.toString(), generatedAt:stamp(), pagesTested:pages.length, score, summaryCounts:counts,
      summary: pages.length+" public page(s) were inspected using HTTP response and HTML checks. "+findings.length+" finding(s) were recorded. Browser-only checks were not run.",
      pages:pages.map(({links,...p})=>p), findings, auditMode:"http_html_only", limitations:["No Chromium/Playwright browser runtime in Supabase Edge Functions","No JavaScript execution or CSS rendering","No screenshots or interaction testing"] };
    const pdf = await makePdf(report);
    const path = job.workspace_id+"/audits/"+job.user_id+"/"+id+"/website-audit-report.pdf";
    const { error:uploadError } = await admin.storage.from("autonomiq-artifacts").upload(path,pdf,{contentType:"application/pdf",upsert:true});
    if (uploadError) throw uploadError;
    await updateJob(id,{status:"completed",stage:"completed",progress:100,result:report,report_path:path,report_file_name:"autonomiq-website-audit.pdf",finished_at:stamp(),lease_expires_at:null,
      events:[...(job.events||[]),{at:stamp(),label:"PDF report generated",detail:"HTTP/HTML findings and limitations saved to private Supabase Storage.",status:"done"}]});
    return { id, status:"completed", pagesTested:pages.length, score, reportPath:path };
  } catch (e) {
    const message = String(e instanceof Error ? e.message : e).slice(0,500);
    await updateJob(id,{status:"failed",stage:"failed",progress:100,error:{code:"WEBSITE_AUDIT_FAILED",message},finished_at:stamp(),lease_expires_at:null,
      events:[...(job.events||[]),{at:stamp(),label:"Audit failed",detail:message,status:"failed"}]});
    throw e;
  }
}
async function run(jobId?: string, userId?: string) {
  let job:any = null;
  if (jobId) {
    const q = admin.from("website_audit_jobs").select("*").eq("id",jobId).eq("status","queued");
    const {data,error}=userId ? await q.eq("user_id",userId).maybeSingle() : await q.maybeSingle();
    if(error||!data) return {status:"not_claimed"};
    const {data:claimed,error:claimError}=await admin.from("website_audit_jobs").update({status:"running",stage:"starting",started_at:stamp(),updated_at:stamp()}).eq("id",jobId).eq("status","queued").select("*").maybeSingle();
    if(claimError||!claimed)return {status:"not_claimed"};
    job=claimed;
  } else {
    const {data:rows,error}=await admin.rpc("claim_website_audit_job");
    if(error)throw error;
    job=rows?.[0]??null;
    if(!job)return {status:"idle"};
  }
  return await processJob(job);
}
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
  if(req.method!=="POST")return json({error:{code:"METHOD_NOT_ALLOWED"}},405);
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return json({error:{code:"UNAUTHORIZED"}},401);
  let isService=token===SERVICE;
  if(!isService){
    const {data:dispatchAuthorized,error:dispatchError}=await admin.rpc("verify_autonomiq_dispatch_token",{p_token:token});
    isService=!dispatchError && dispatchAuthorized===true;
  }
  let userId:string|undefined;
  if(!isService){
    const {data,error}=await admin.auth.getUser(token);
    if(error||!data.user)return json({error:{code:"UNAUTHORIZED"}},401);
    userId=data.user.id;
  }
  const body=await req.json().catch(()=>({}));
  if(body.action==="signedUrl"){
    if(!isService)return json({error:{code:"SERVICE_ONLY"}},403);
    const path=typeof body.path==="string"?body.path:"";
    if(!path.startsWith("2f7cad5e-14ec-425e-8454-e75cb7998f57/audits/"))return json({error:{code:"INVALID_PATH"}},400);
    const {data,error}=await admin.storage.from("autonomiq-artifacts").createSignedUrl(path,300,{download:"autonomiq-website-audit.pdf"});
    if(error||!data?.signedUrl)return json({error:{code:"SIGNED_URL_FAILED"}},500);
    return json({signedUrl:data.signedUrl});
  }
  const jobId=typeof body.jobId==="string"?body.jobId:undefined;
  if(jobId&&!isService&&!userId)return json({error:{code:"UNAUTHORIZED"}},401);
  if(!jobId&&!isService)return json({error:{code:"SERVICE_ONLY"}},403);
  const task=run(jobId,userId);
  const runtime=(globalThis as any).EdgeRuntime;
  if(runtime?.waitUntil){runtime.waitUntil(task.then(v=>console.log("website audit task",v)).catch(e=>console.error("website audit task failed",String(e))));return json({accepted:true,jobId:jobId??null},202);}
  try{return json(await task);}catch(e){return json({error:{code:"WEBSITE_AUDIT_FAILED",message:String(e).slice(0,300)}},500);}
});