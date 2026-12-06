"use client";

import Link from "next/link";
import { ArrowLeft, Download, ExternalLink, ShieldCheck } from "lucide-react";

const steps = [
  ["1. Open Website Lab", "From the AUTONOMIQ workspace, open Website Lab. Use the live test card; old audit history is not automatically started again."],
  ["2. Enter the website URL", "Enter the full public HTTP/HTTPS URL of a website you own or are explicitly authorized to test. Use the page you want the crawl to begin from. The current run is configured for up to 100 same-origin pages. If the browser reaches its time or page limit before the discovered queue is empty, the report must say that coverage is incomplete and identify unvisited destinations."],
  ["3. Start live browser test", "Press Start live browser test once. A new audit ID is created and queued. The progress percentage and stage describe the worker's reported progress; they are not a guarantee that every feature has been tested."],
  ["4. Wait for the browser", "The activity timeline records browser launch, navigation, discovered pages, responsive checks, safe control checks, performance measurements and report generation. The audit has up to 15 minutes (900 seconds) of cumulative browser work and a 20-minute maximum wall-clock window across resumable batches. Individual Edge Function requests remain shorter; the worker saves checkpoints and resumes from the last completed stage. A run may pause and resume while preserving completed evidence. If the runner is offline or Browserless is not connected, open Integrations and connect the Browserless provider before retrying."],
  ["5. Complete the secure sign-in handoff", "If a login form is detected, Website Lab pauses and asks for the login URL, username/email and password. Use a dedicated test account with limited permissions. Credentials are sent to the secure handoff, encrypted in Supabase Vault, used by the isolated browser and erased after the attempt. Do not enter your personal or production administrator password."],
  ["6. Understand a sign-in failure", "A website may reject automation, show CAPTCHA/MFA/SSO, rate-limit the session, or have a real application error. The tool must not mark login as successful unless it observes the route change and the login form disappears without a visible error. Complete any challenge manually in the target website and restart/resume only if the site permits it."],
  ["7. Read the live browser evidence", "The browser panel streams fresh screenshots and a timestamped action feed from the isolated Chromium session. The page itself is operated by the remote Playwright runner; the screenshot is visual evidence, not a direct mouse/keyboard control surface. Use the external-link icon to open the target site separately. Use the Manual Preview section below for a live iframe preview where the target site allows framing."],
  ["8. Use Manual Preview", "Select a device profile (phone, tablet, laptop or desktop), or choose Custom and enter width/height. Use the orientation control to rotate the viewport, reload to refresh it, and Fullscreen to enlarge the preview. Some websites block iframe embedding; use Open website in new tab in that case. A viewport simulation is not a physical-device test."],
  ["9. Review the completed audit", "When status is Completed, inspect the score, findings by severity, crawl coverage, discovered pages, controls found/tested/skipped, navigation sections, forms, responsive viewport checks, performance timings, JavaScript errors and failed network requests. A page or feature is not verified merely because it was discovered. Partial coverage means unvisited sections are unverified."],
  ["10. Download the three audit PDFs", "Select the completed audit in Recent audits. Download Functional audit + screenshots for findings and browser evidence, Performance report for page timings and responsive measurements, and Website user guide for instructions on using the actual website you submitted. These are separate PDFs and appear only after each file has been generated and stored."],
  ["11. Read the target website user guide", "The Website user guide is not this AUTONOMIQ manual. It is generated from the submitted website and describes the pages, navigation, forms, controls, observed outcomes and available desktop/tablet/mobile screenshots. It must not invent workflows. Any page or feature that could not be verified is labelled as unverified, and the guide explains how to use only what Chromium actually observed."],
  ["12. Manage Recent audits", "Select an audit row to reopen its saved evidence. Use View all to expand history. Use Refresh to reload job status. Use the trash/delete control only when you intend to permanently remove that audit, its PDFs and its screenshots."],
  ["13. Know what the test does not do", "The current browser checks are intentionally non-destructive. Forms are inspected but not submitted. Purchases, messages, account changes, data deletion, payment actions and other irreversible operations are not performed. A safe control may be skipped when its effect is uncertain or requires confirmation."],
];

export default function WebsiteLabGuidePage() {
  return <main style={{minHeight:"100vh",background:"#070a14",color:"#edf2ff",padding:"24px 16px 56px"}}>
    <div style={{maxWidth:900,margin:"0 auto"}}>
      <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:24}}>
        <Link href="/website-audits" style={{color:"#9eadd0",display:"inline-flex",gap:8,alignItems:"center",textDecoration:"none"}}><ArrowLeft size={16}/> Back to Website Lab</Link>
        <button onClick={()=>window.print()} style={{display:"inline-flex",gap:8,alignItems:"center",border:0,borderRadius:9,padding:"11px 15px",background:"linear-gradient(135deg,#3448ff,#24cdbb)",color:"white",fontWeight:700,cursor:"pointer"}}><Download size={16}/> Print / Save as PDF</button>
      </div>
      <div style={{border:"1px solid #263354",borderRadius:18,padding:24,background:"linear-gradient(145deg,#121a31,#0a1020)"}}>
        <div style={{color:"#39e5d1",fontSize:11,fontWeight:800,letterSpacing:2}}>AUTONOMIQ · USER MANUAL</div>
        <h1 style={{fontSize:"clamp(28px,5vw,42px)",margin:"10px 0"}}>Website Lab — Complete User Guide</h1>
        <p style={{color:"#aab7d3",lineHeight:1.7}}>A practical walkthrough for starting an authorized browser audit, securely handling sign-in, reading live evidence, checking responsive layouts, and downloading all three PDFs. The separate Website user guide PDF explains the target website entered for each audit — not AUTONOMIQ.</p>
        <div style={{display:"flex",gap:12,flexWrap:"wrap",marginTop:18,color:"#9fb0d1",fontSize:12}}><span>13 steps</span><span>•</span><span>Security-first workflow</span><span>•</span><span>3 audit PDFs</span><span>•</span><span>7-minute browser-work budget</span></div>
      </div>
      <section style={{marginTop:22,padding:18,border:"1px solid #36514f",borderRadius:14,background:"#0c1c20"}}>
        <h2 style={{display:"flex",alignItems:"center",gap:9,fontSize:18,margin:"0 0 8px"}}><ShieldCheck size={18}/> Before you start</h2>
        <p style={{color:"#b4c8c7",lineHeight:1.7,margin:0}}>Only test websites you own or have permission to assess. Prefer a staging environment and a dedicated low-privilege test account. Never provide a production administrator password. Ensure Browserless is connected in Integrations and the runner is online. CAPTCHA, MFA, SSO and other anti-bot controls may require manual handling and can prevent automated completion.</p>
      </section>
      <h2 style={{fontSize:22,margin:"28px 0 12px"}}>End-to-end procedure</h2>
      <div style={{display:"grid",gap:10}}>{steps.map(([title,body])=><article key={title} style={{padding:17,border:"1px solid #263354",borderRadius:12,background:"#0d1426",breakInside:"avoid"}}>
        <h3 style={{fontSize:15,color:"#f0f4ff",margin:"0 0 7px"}}>{title}</h3><p style={{fontSize:13,color:"#aab6d0",lineHeight:1.75,margin:0}}>{body}</p>
      </article>)}</div>
      <h2 style={{fontSize:22,margin:"28px 0 12px"}}>Three PDFs for every completed website audit</h2>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:12}}>
        <article style={{padding:17,border:"1px solid #34436a",borderRadius:12,background:"#10182c"}}><h3 style={{margin:"0 0 7px",fontSize:15}}>1. Functional audit + screenshots</h3><p style={{color:"#aab6d0",fontSize:13,lineHeight:1.7,margin:0}}>The technical study: executive summary, score, scope and coverage, page inventory, tested/skipped controls, findings by severity, observed evidence, recommended fixes, browser errors and real screenshots.</p></article>
        <article style={{padding:17,border:"1px solid #34436a",borderRadius:12,background:"#10182c"}}><h3 style={{margin:"0 0 7px",fontSize:15}}>2. Performance report</h3><p style={{color:"#aab6d0",fontSize:13,lineHeight:1.7,margin:0}}>Page-level navigation and rendering timings, responsive measurements, viewport sizes, horizontal overflow checks, and the limits of each measurement.</p></article>
        <article style={{padding:17,border:"1px solid #34436a",borderRadius:12,background:"#10182c"}}><h3 style={{margin:"0 0 7px",fontSize:15}}>3. Website user guide</h3><p style={{color:"#aab6d0",fontSize:13,lineHeight:1.7,margin:0}}>A manual for the actual website URL you entered: how to open its observed pages, use its navigation, understand forms and controls, follow verified steps, and view real desktop/tablet/mobile screenshots. Unverified features are clearly marked.</p></article>
      </div>
      <section style={{marginTop:14,padding:17,border:"1px solid #36514f",borderRadius:12,background:"#0c1c20"}}>
        <h3 style={{margin:"0 0 7px",fontSize:15,color:"#d9fff7"}}>Important distinction</h3>
        <p style={{color:"#b4c8c7",fontSize:13,lineHeight:1.7,margin:0}}>This page is the AUTONOMIQ Website Lab manual. The separate Website user guide PDF is generated from each audit and describes the target website being tested — its real pages, controls and observed workflows. It is not a guide to AUTONOMIQ. Download it from the completed audit using the <b>Website user guide</b> button.</p>
      </section>
      <div style={{marginTop:24,display:"flex",gap:10,flexWrap:"wrap"}}>
        <Link href="/website-audits" style={{display:"inline-flex",alignItems:"center",gap:8,padding:"11px 14px",borderRadius:9,background:"#273bff",color:"#fff",textDecoration:"none",fontWeight:700}}>Open Website Lab <ExternalLink size={15}/></Link>
        <Link href="/integrations" style={{display:"inline-flex",alignItems:"center",gap:8,padding:"11px 14px",borderRadius:9,border:"1px solid #33415f",color:"#c7d2eb",textDecoration:"none"}}>Open Integrations</Link>
      </div>
      <p style={{color:"#71809e",fontSize:11,lineHeight:1.6,marginTop:26}}>AUTONOMIQ Website Lab · This guide describes the current supported workflow. Test results depend on the target website, permissions, network conditions, provider availability and authentication requirements.</p>
    </div>
    <style jsx global>{`
      @media print {
        body,main{background:#fff!important;color:#172033!important}
        main{padding:0!important}
        article,section,div{break-inside:avoid}
        button{display:none!important}
        a{color:#1d4ed8!important}
      }
    `}</style>
  </main>;
}
