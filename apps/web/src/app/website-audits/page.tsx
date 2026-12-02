"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Activity, ArrowLeft, CheckCircle2, CircleAlert, Clock3, Download, Globe2, Loader2, RefreshCw, ShieldCheck, Zap, ExternalLink } from "lucide-react";
import "./website-audits.css";

type Finding = { title: string; severity: string; category: string; description: string; evidence?: string; recommendation?: string };
type AuditResult = {
  score: number; pagesTested: number; targetUrl: string; summary: string;
  summaryCounts: { passed: number; findings: number; critical: number; high: number; medium: number; low: number };
  pages: { url: string; title: string; httpStatus?: number; metrics: Record<string, number | null> }[];
  findings: Finding[]; coverage?: { consoleErrors?: number; runtimeErrors?: number; failedRequests?: number };
};
type DevicePreset = { id: string; label: string; maker: string; group: "Phones" | "Tablets" | "Laptops & desktops"; width: number; height: number };
const devicePresets: DevicePreset[] = [
  { id:"iphone-16-pro",label:"iPhone 16 Pro",maker:"Apple",group:"Phones",width:402,height:874 },
  { id:"iphone-16-pro-max",label:"iPhone 16 Pro Max",maker:"Apple",group:"Phones",width:440,height:956 },
  { id:"iphone-se",label:"iPhone SE",maker:"Apple",group:"Phones",width:375,height:667 },
  { id:"galaxy-s25-ultra",label:"Galaxy S25 Ultra",maker:"Samsung",group:"Phones",width:412,height:915 },
  { id:"galaxy-a55",label:"Galaxy A55",maker:"Samsung",group:"Phones",width:390,height:844 },
  { id:"galaxy-z-fold-inner",label:"Galaxy Z Fold (inner)",maker:"Samsung",group:"Phones",width:884,height:1104 },
  { id:"pixel-9-pro",label:"Pixel 9 Pro",maker:"Google",group:"Phones",width:412,height:915 },
  { id:"oneplus-13",label:"OnePlus 13",maker:"OnePlus",group:"Phones",width:412,height:919 },
  { id:"xiaomi-15",label:"Xiaomi 15",maker:"Xiaomi",group:"Phones",width:393,height:873 },
  { id:"vivo-x200",label:"Vivo X200",maker:"Vivo",group:"Phones",width:393,height:873 },
  { id:"oppo-find-x8",label:"OPPO Find X8",maker:"OPPO",group:"Phones",width:393,height:873 },
  { id:"motorola-edge-50",label:"Motorola Edge 50",maker:"Motorola",group:"Phones",width:393,height:852 },
  { id:"ipad-pro-11",label:"iPad Pro 11-inch",maker:"Apple",group:"Tablets",width:834,height:1194 },
  { id:"ipad-air-11",label:"iPad Air 11-inch",maker:"Apple",group:"Tablets",width:820,height:1180 },
  { id:"galaxy-tab-s10",label:"Galaxy Tab S10",maker:"Samsung",group:"Tablets",width:800,height:1280 },
  { id:"lenovo-tab-p12",label:"Lenovo Tab P12",maker:"Lenovo",group:"Tablets",width:800,height:1280 },
  { id:"surface-pro-11",label:"Surface Pro 11",maker:"Microsoft",group:"Tablets",width:912,height:1368 },
  { id:"laptop-1366",label:"Laptop HD",maker:"Generic",group:"Laptops & desktops",width:1366,height:768 },
  { id:"laptop-1440",label:"Laptop QHD",maker:"Generic",group:"Laptops & desktops",width:1440,height:900 },
  { id:"desktop-1920",label:"Desktop Full HD",maker:"Generic",group:"Laptops & desktops",width:1920,height:1080 },
  { id:"desktop-2560",label:"Desktop QHD / wide",maker:"Generic",group:"Laptops & desktops",width:2560,height:1440 },
];

type AuditJob = {
  id: string; target_url: string; status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress: number; stage: string; result?: AuditResult; error?: { message?: string }; report_path?: string;
  created_at: string; updated_at?: string; finished_at?: string; events?: { at: string; label: string; detail?: string; status?: string; pageUrl?: string }[];
};

const stageLabels: Record<string, string> = {
  queued: "Waiting for the Supabase audit worker",
  launching_browser: "Starting the Supabase audit worker",
  discovering_pages: "Discovering public pages",
  testing_functionality: "Inspecting HTML and metadata",
  measuring_performance: "Measuring HTTP response time",
  checking_responsive: "Not included in HTTP-only mode",
  checking_security: "Reviewing passive security indicators",
  generating_report: "Generating the detailed PDF report",
  completed: "Audit completed",
  failed: "Audit failed",
};

function formatDate(value: string) {
  try { return new Date(value).toLocaleString(); } catch { return value; }
}
function shortUrl(value: string) {
  try { const u = new URL(value); return u.hostname + u.pathname; } catch { return value; }
}

export default function WebsiteAuditsPage() {
  const [targetUrl, setTargetUrl] = useState("");
  const [maxPages, setMaxPages] = useState("8");
  const [jobs, setJobs] = useState<AuditJob[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [selectedDevice, setSelectedDevice] = useState("iphone-16-pro");
  const [previewScale, setPreviewScale] = useState(1);
  const previewStageRef = useRef<HTMLDivElement>(null);
  const currentDevice = devicePresets.find(device => device.id === selectedDevice) || devicePresets[0];
  const active = jobs.find(job => job.id === activeId) || null;
  useEffect(() => {
    const stage = previewStageRef.current;
    if (!stage) return;
    const device = devicePresets.find(item => item.id === selectedDevice) || devicePresets[0];
    const updateScale = () => {
      const availableWidth = Math.max(240, stage.clientWidth - 28);
      setPreviewScale(Math.min(1, availableWidth / device.width, 620 / device.height));
    };
    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [selectedDevice]);

  const result = active?.result;

  const refresh = useCallback(async () => {
    const response = await fetch("/api/website-audits", { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not load website audit history.");
    setJobs(Array.isArray(data.jobs) ? data.jobs : []);
  }, []);

  useEffect(() => {
    const prompt = new URLSearchParams(window.location.search).get("prompt") || "";
    const found = prompt.match(/https?:\/\/[^\s"'<>]+/i);
    if (found) setTargetUrl(found[0].replace(/[),.;]+$/, ""));
    let alive = true;
    fetch("/api/website-audits", { cache: "no-store" }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not load website audit history.");
      if (alive) {
        const items = Array.isArray(data.jobs) ? data.jobs : [];
        setJobs(items);
        if (items[0]) { setActiveId(items[0].id); setPreviewUrl(items[0].target_url); }
      }
    }).catch(err => { if (alive) setError(err instanceof Error ? err.message : "Could not load audit history."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!activeId) return;
    const current = jobs.find(job => job.id === activeId);
    if (!current || !["queued", "running"].includes(current.status)) return;
    let alive = true;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/website-audits?id=" + encodeURIComponent(activeId), { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not retrieve audit progress.");
        if (alive && data.job) setJobs(old => old.map(job => job.id === activeId ? data.job : job));
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Audit status could not be refreshed.");
      }
    }, 2200);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [activeId, jobs]);

  async function startAudit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setStarting(true);
    try {
      const response = await fetch("/api/website-audits", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUrl, options: { maxPages: Number(maxPages) } }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.job?.id) throw new Error(data.error || "Could not start the website audit.");
      setPreviewUrl(targetUrl.trim());
      setJobs(old => [data.job, ...old]);
      setActiveId(data.job.id);
      setTargetUrl("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the audit.");
    } finally {
      setStarting(false);
    }
  }

  async function downloadReport() {
    if (!active) return;
    setDownloading(true);
    setError("");
    try {
      const response = await fetch("/api/website-audits/" + encodeURIComponent(active.id) + "/report");
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "The PDF report is not ready.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "autonomiq-website-audit.pdf";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download the PDF.");
    } finally {
      setDownloading(false);
    }
  }

  const counts = result?.summaryCounts;
  const activeStage = active ? stageLabels[active.stage] || active.stage.replaceAll("_", " ") : "";
  const timeline: NonNullable<AuditJob["events"]> = active?.events?.length ? active.events : (active ? [{at:active.created_at,label:"Audit request accepted",detail:"Job stored in the workspace queue",status:"done"},{at:active.updated_at || active.created_at,label:activeStage,detail:active.status==="queued"?"Waiting for a browser runner to claim this job":"Audit progress is being reported by the worker",status:active.status}] : []);
  const isRunning = !!active && ["queued","running"].includes(active.status);
  const sortedFindings = useMemo(() => [...(result?.findings || [])].sort((a, b) => {
    const rank: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
    return (rank[a.severity] ?? 5) - (rank[b.severity] ?? 5);
  }), [result]);

  return (
    <main className="audit-page">
      <div className="audit-shell">
        <div className="audit-top">
          <div className="audit-brand"><span className="audit-brand-mark"><Activity size={19}/></span>AUTONOMIQ <span style={{fontWeight:500,color:"#8a8795"}}>· Website Lab</span></div>
          <Link className="audit-back" href="/ai-builder"><ArrowLeft size={14}/> Back to AI Builder</Link>
        </div>

        <section className="audit-hero">
          <div>
            <div className="audit-kicker">Automated quality assurance</div>
            <h1>Know what breaks<br/>before your users do.</h1>
            <p>Give AUTONOMIQ a public website URL to inspect public pages, HTTP responses, metadata, accessibility signals and security headers. Use the live preview below to manually interact with different screen sizes; automated browser clicks and JavaScript testing require a separate browser runner.</p>
          </div>
          <div className="audit-hero-stat"><strong>12 pages</strong><span>Maximum crawl depth per audit · read-only checks</span></div>
        </section>

        <section className="audit-preview-card">
          <div className="audit-preview-heading">
            <div>
              <div className="audit-kicker">Manual live preview</div>
              <h2>See your website on real device-sized screens.</h2>
              <p>Choose a phone brand, tablet or desktop size, then interact with the page directly in the preview.</p>
            </div>
            <div className="audit-preview-controls">
              <label htmlFor="audit-device">Device profile</label>
              <select id="audit-device" className="audit-select" value={selectedDevice} onChange={event => setSelectedDevice(event.target.value)}>
                {(["Phones","Tablets","Laptops & desktops"] as const).map(group => (
                  <optgroup key={group} label={group}>
                    {devicePresets.filter(device => device.group === group).map(device => (
                      <option key={device.id} value={device.id}>{device.maker} · {device.label} ({device.width} × {device.height})</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <span>{currentDevice.width} × {currentDevice.height} CSS pixels</span>
            </div>
          </div>
          {previewUrl ? (
            <>
              <div className="audit-preview-stage" ref={previewStageRef} style={{height: Math.ceil(currentDevice.height * previewScale) + 52}}>
                <div className="audit-device-frame" style={{width: currentDevice.width, height: currentDevice.height + 42, transform: "translateX(-50%) scale(" + previewScale + ")"}}>
                  <div className="audit-device-frame-bar"><span/><span/><span/><strong>{shortUrl(previewUrl)}</strong></div>
                  <iframe title={"Manual preview at " + currentDevice.label} src={previewUrl} width={currentDevice.width} height={currentDevice.height} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-forms allow-scripts allow-popups"/>
                </div>
              </div>
              <div className="audit-preview-foot">
                <span>Preview: {currentDevice.maker} {currentDevice.label}</span>
                <a href={previewUrl} target="_blank" rel="noreferrer"><ExternalLink size={13}/> Open in new tab</a>
              </div>
              <p className="audit-preview-note">This is a real, manually interactive iframe preview. Some websites block embedding and must be opened in a new tab. The automated Supabase audit below still performs HTTP/HTML checks only; it does not automatically click buttons, submit forms or execute browser tests.</p>
            </>
          ) : (
            <div className="audit-preview-empty">
              <Globe2 size={24}/>
              <strong>Start an audit to load your website preview</strong>
              <span>After entering a public URL, the page will appear here. You can switch between Apple, Samsung, Google, OnePlus, Xiaomi, Vivo, OPPO, Motorola, tablet and desktop profiles.</span>
            </div>
          )}
        </section>

        <div className="audit-layout">
          <section className="audit-card">
            <h2><Globe2 size={17} style={{verticalAlign:"-3px",marginRight:8}}/>Start a website audit</h2>
            <div className="audit-muted">Only test websites you own or are authorized to assess. Forms are inspected but never submitted; no purchases, account changes or exploit payloads are performed.</div>
            <form onSubmit={startAudit}>
              <label className="audit-label" htmlFor="audit-url">Website URL</label>
              <input id="audit-url" className="audit-input" type="url" required value={targetUrl} onChange={event => setTargetUrl(event.target.value)} placeholder="https://yourwebsite.com"/>
              <div className="audit-options">
                <label className="audit-check">Maximum pages
                  <select className="audit-select" style={{width:86,height:34,padding:"0 8px"}} value={maxPages} onChange={event => setMaxPages(event.target.value)}>
                    <option value="3">3</option><option value="5">5</option><option value="8">8</option><option value="12">12</option>
                  </select>
                </label>
              </div>
              <button className="audit-button" type="submit" disabled={starting || !targetUrl.trim()}>
                {starting ? <Loader2 size={15} className="audit-spin"/> : <Zap size={15}/>} {starting ? "Queueing audit…" : "Start automated test"}
              </button>
            </form>
            {error && <div className="audit-alert"><CircleAlert size={14} style={{verticalAlign:"-3px",marginRight:6}}/>{error}</div>}

            {active && (
              <div className="audit-live">
                <div className="audit-live-head">
                  <div><span className={"audit-live-dot "+active.status}/><strong>{active.status==="completed"?"Test session finished":active.status==="failed"?"Test session failed": "Live website audit"}</strong><small>{activeStage}</small></div>
                  <span className="audit-live-percent">{active.progress}%</span>
                </div>
                <div className="audit-track"><span style={{width: Math.max(active.status==="completed"?100:3, active.progress) + "%"}}/></div>
                <div className="audit-live-layout">
                  <div className="audit-browser">
                    <div className="audit-browser-bar"><span className="audit-browser-lights"><i/><i/><i/></span><span className="audit-browser-url">{shortUrl(active.target_url)}</span><a href={active.target_url} target="_blank" rel="noreferrer" aria-label="Open target website in a separate tab"><ExternalLink size={13}/></a></div>
                    <div className="audit-browser-stage">
                      {active.status==="completed" ? <><div className="audit-browser-complete"><CheckCircle2 size={25}/><strong>HTTP/HTML audit completed</strong><span>{result?.pagesTested ?? 0} pages inspected · {result?.summaryCounts?.findings ?? 0} findings recorded</span></div></> : active.status==="failed" ? <div className="audit-browser-complete error"><CircleAlert size={25}/><strong>Website audit stopped</strong><span>{active.error?.message || "Review the error details below."}</span></div> : <><div className="audit-browser-loader"><span/><span/><span/></div><strong>Supabase is inspecting your site</strong><p>Public HTTP and HTML checks</p><small>Browser rendering and JavaScript checks are not part of this audit mode.</small></>}
                    </div>
                    <div className="audit-browser-foot"><span><i className="audit-dot running"/> Audit activity</span><span>{active.status.toUpperCase()}</span></div>
                  </div>
                  <div className="audit-action-feed">
                    <div className="audit-feed-title"><Activity size={14}/> Audit activity timeline</div>
                    {timeline.slice(-8).map((event,index)=><div className="audit-feed-item" key={`${event.at ?? active?.updated_at ?? "event"}-${index}`}><i className={"audit-feed-marker "+(event.status||"")}/><div><strong>{event.label}</strong><small>{event.detail || event.pageUrl || formatDate(event.at)}</small><time>{formatDate(event.at)}</time></div></div>)}
                    {isRunning && <div className="audit-worker-wait">The Supabase Edge worker processes this job and records its findings here.</div>}
                  </div>
                </div>
              </div>
            )}

            {active?.status === "failed" && <div className="audit-alert">{active.error?.message || "The browser worker could not complete this audit."}</div>}

            {result && active?.status === "completed" && (
              <div className="audit-results">
                <div className="audit-progress-row"><h2>Audit results</h2><span className="audit-status"><i className="audit-dot completed"/>Completed</span></div>
                <div className="audit-score-row">
                  <div className="audit-metric"><strong>{result.score}<small style={{fontSize:11}}>/100</small></strong><span>Heuristic score</span></div>
                  <div className="audit-metric"><strong>{result.pagesTested}</strong><span>Pages tested</span></div>
                  <div className="audit-metric"><strong>{result.score}/100</strong><span>Heuristic score</span></div>
                  <div className="audit-metric"><strong>{counts?.findings ?? 0}</strong><span>Findings</span></div>
                </div>
                <p className="audit-muted">{result.summary}</p>
                <button className="audit-button audit-download" onClick={downloadReport} disabled={downloading}>
                  {downloading ? <Loader2 size={15}/> : <Download size={15}/>} Download detailed PDF report
                </button>
                <h2 style={{marginTop:24}}>Issues to review</h2>
                {sortedFindings.length ? sortedFindings.map((finding,index) => (
                  <article className="audit-finding" key={finding.title + index}>
                    <div className="audit-finding-top"><strong>{finding.title}</strong><span className={"audit-severity " + finding.severity}>{finding.severity}</span></div>
                    <p>{finding.description}</p>
                    {finding.evidence && <p><b>Evidence:</b> {finding.evidence}</p>}
                    {finding.recommendation && <small>Suggested correction: {finding.recommendation}</small>}
                  </article>
                )) : <div className="audit-empty"><CheckCircle2 size={22}/><br/>No issues were detected in the checks that ran.</div>}
                <h2 style={{marginTop:24}}>Pages and performance</h2>
                {result.pages.map(page => (
                  <article className="audit-finding" key={page.url}>
                    <div className="audit-finding-top"><strong>{page.title || shortUrl(page.url)}</strong><span className="audit-status">HTTP {page.httpStatus ?? "—"}</span></div>
                    <p>{shortUrl(page.url)}</p>
                    <small>HTTP response time {page.metrics.responseMs ?? "N/A"} ms · HTML size {page.metrics.htmlBytes ?? "N/A"} bytes</small>
                  </article>
                ))}
                <div className="audit-footer">*Passed checks are a lightweight coverage estimate, not a formal test count. The score is heuristic, not a security certification. Authenticated flows, payment flows, API contracts and destructive actions are not tested by this read-only audit.</div>
              </div>
            )}
          </section>

          <aside className="audit-card">
            <div className="audit-progress-row"><h2><Clock3 size={16} style={{verticalAlign:"-3px",marginRight:7}}/>Recent audits</h2><button className="audit-button secondary" onClick={() => refresh().catch(err => setError(err.message))} title="Refresh history"><RefreshCw size={14}/></button></div>
            <div className="audit-history">
              {loading ? <div className="audit-empty"><Loader2 size={17}/> Loading audit history…</div> :
                jobs.length ? jobs.map(job => (
                  <button key={job.id} className={"audit-history-item " + (job.id === activeId ? "active" : "")} onClick={() => setActiveId(job.id)}>
                    <strong>{shortUrl(job.target_url)}</strong>
                    <small>{formatDate(job.created_at)} · <span className="audit-status"><i className={"audit-dot " + job.status}/>{job.status}</span>{job.result ? " · Score " + job.result.score : ""}</small>
                  </button>
                )) : <div className="audit-empty">No audits yet. Enter a URL to run your first test.</div>}
            </div>
            <div style={{marginTop:24}}>
              <h2><ShieldCheck size={16} style={{verticalAlign:"-3px",marginRight:7}}/>What gets checked</h2>
              <div className="audit-history">
                {[
                  ["HTTP availability","Response status, redirects and reachable public pages."],
                  ["Page metadata","HTML title and meta description presence."],
                  ["Accessibility signals","Missing image alt attributes, unlabeled form controls and unnamed buttons."],
                  ["Security headers","HTTPS and selected response-header presence."],
                  ["Response timing","Server response duration and downloaded HTML size."],
                  ["PDF evidence","Findings, recommendations and explicit test limitations."],
                ].map(([title,description]) => <div className="audit-finding" key={title}><strong>{title}</strong><p>{description}</p></div>)}
              </div>
            </div>
            <div className="audit-footer">Tests are bounded and non-destructive. Results depend on public pages reachable by the Supabase HTTP audit worker at the time of execution. This mode does not render a browser or execute JavaScript.</div>
          </aside>
        </div>
      </div>
    </main>
  );
}
