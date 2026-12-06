"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Activity, ArrowLeft, BookOpen, CheckCircle2, CircleAlert, Clock3, Download, Globe2, Loader2, RefreshCw, ShieldCheck, Zap, ExternalLink, Maximize2, Minimize2, Trash2, ChevronDown, ChevronUp } from "lucide-react";
import "./website-audits.css";

type Finding = { title: string; severity: string; category: string; description: string; evidence?: string; recommendation?: string };
type AuditResult = {
  engine?: string;
  score: number | null; pagesTested: number; pagesAttempted?: number; testability?: "testable" | "partial" | "not_testable"; targetUrl: string; summary: string;
  aiAgent?: { name?: string; status?: string; plannedPages?: number; fallbackPages?: number; provider?: string | null; model?: string | null; errorCode?: string | null };
  aiAnalysis?: { status?: string; executiveSummary?: string; rootCauses?: { issue?: string; title?: string; evidence?: string; impact?: string; confidence?: string }[]; priorityActions?: { priority?: string; title?: string; why?: string; steps?: string[]; expectedResult?: string }[]; verifiedBehavior?: string[]; blockedOrSkipped?: string[]; nextSteps?: string[]; provider?: string; model?: string };
  summaryCounts: { passed: number; findings: number; critical: number; high: number; medium: number; low: number };
  pages: { url: string; title: string; httpStatus?: number; metrics: Record<string, number | null>; guide?: { headings?: string[]; navigation?: { label: string; href: string }[]; controls?: { label: string; role?: string; type?: string }[]; forms?: { method?: string; fields?: { label: string; required?: boolean; type?: string }[] }[] }; responsiveChecks?: { device: string; width: number; height: number; metrics?: Record<string, number | boolean | null>; error?: string }[]; interactions?: { tested: number; skipped: number; failures: number; details?: { label: string; status: string; clickMs?: number; settleMs?: number; durationMs?: number; reason?: string; viewport?: string }[] } }[];
  findings: Finding[];
  screenshotUrls?: Record<string, string>;
  reports?: { audit?: string; performance?: string; guide?: string };
  viewportResults?: { device: string; maker: string; group: string; width: number; height: number; metrics?: Record<string, number | boolean | null>; error?: string }[];
  coverage?: { consoleErrors?: number; runtimeErrors?: number; failedRequests?: number; pagesDiscovered?: number; sitemapPagesDiscovered?: number; pagesTested?: number; controlsFound?: number; controlsTested?: number; dropdownOptionsTested?: number; controlsSkipped?: number; controlsNeedConfirmation?: number; interactionFailures?: number; formsChecked?: number; crawlComplete?: boolean; viewportProfilesTested?: number; navigationSectionsDiscovered?: number; navigationSectionsTested?: number };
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
  { id:"realme-gt-7-pro",label:"realme GT 7 Pro",maker:"realme",group:"Phones",width:393,height:873 },
  { id:"nothing-phone-3",label:"Nothing Phone (3)",maker:"Nothing",group:"Phones",width:412,height:915 },
  { id:"honor-magic-7-pro",label:"HONOR Magic7 Pro",maker:"HONOR",group:"Phones",width:440,height:960 },
  { id:"huawei-pura-70",label:"Huawei Pura 70",maker:"Huawei",group:"Phones",width:400,height:888 },
  { id:"asus-zenfone-11",label:"ASUS Zenfone 11 Ultra",maker:"ASUS",group:"Phones",width:412,height:915 },
  { id:"redmi-note-14-pro",label:"Redmi Note 14 Pro",maker:"Redmi",group:"Phones",width:393,height:873 },
  { id:"poco-f7-ultra",label:"POCO F7 Ultra",maker:"POCO",group:"Phones",width:393,height:873 },
  { id:"sony-xperia-1",label:"Sony Xperia 1 VI",maker:"Sony",group:"Phones",width:402,height:874 },
  { id:"nokia-x30",label:"Nokia X30",maker:"Nokia",group:"Phones",width:393,height:873 },
  { id:"tecno-phantom-v-fold2",label:"TECNO Phantom V Fold2",maker:"TECNO",group:"Phones",width:768,height:1912 },
  { id:"infinix-zero-40",label:"Infinix ZERO 40",maker:"Infinix",group:"Phones",width:393,height:873 },
  { id:"itel-s25-ultra",label:"itel S25 Ultra",maker:"itel",group:"Phones",width:393,height:873 },
  { id:"zte-nubia-z70",label:"ZTE nubia Z70 Ultra",maker:"ZTE",group:"Phones",width:400,height:900 },
  { id:"fairphone-5",label:"Fairphone 5",maker:"Fairphone",group:"Phones",width:412,height:915 },
  { id:"tcl-50-pro",label:"TCL 50 Pro",maker:"TCL",group:"Phones",width:393,height:873 },
  { id:"iphone-17-pro",label:"iPhone 17 Pro",maker:"Apple",group:"Phones",width:402,height:874 },
  { id:"iphone-17-pro-max",label:"iPhone 17 Pro Max",maker:"Apple",group:"Phones",width:440,height:956 },
  { id:"iphone-16",label:"iPhone 16",maker:"Apple",group:"Phones",width:393,height:852 },
  { id:"iphone-16-plus",label:"iPhone 16 Plus",maker:"Apple",group:"Phones",width:430,height:932 },
  { id:"galaxy-s25",label:"Galaxy S25",maker:"Samsung",group:"Phones",width:384,height:854 },
  { id:"galaxy-s25-plus",label:"Galaxy S25+",maker:"Samsung",group:"Phones",width:412,height:915 },
  { id:"galaxy-z-flip6",label:"Galaxy Z Flip6 (cover)",maker:"Samsung",group:"Phones",width:402,height:874 },
  { id:"pixel-9a",label:"Pixel 9a",maker:"Google",group:"Phones",width:393,height:852 },
  { id:"pixel-9-pro-xl",label:"Pixel 9 Pro XL",maker:"Google",group:"Phones",width:448,height:998 },
  { id:"oneplus-13r",label:"OnePlus 13R",maker:"OnePlus",group:"Phones",width:412,height:919 },
  { id:"xiaomi-15-ultra",label:"Xiaomi 15 Ultra",maker:"Xiaomi",group:"Phones",width: 420,height: 940 },
  { id:"redmi-note-14",label:"Redmi Note 14",maker:"Redmi",group:"Phones",width:393,height:873 },
  { id:"vivo-v50",label:"Vivo V50",maker:"Vivo",group:"Phones",width:393,height:873 },
  { id:"oppo-reno13-pro",label:"OPPO Reno13 Pro",maker:"OPPO",group:"Phones",width:393,height:873 },
  { id:"moto-razr-60-ultra",label:"Motorola razr 60 Ultra",maker:"Motorola",group:"Phones",width:412,height:915 },
  { id:"realme-14-pro-plus",label:"realme 14 Pro+",maker:"realme",group:"Phones",width:393,height:873 },
  { id:"infinix-note-50-pro",label:"Infinix NOTE 50 Pro",maker:"Infinix",group:"Phones",width:393,height:873 },
  { id:"ipad-pro-11",label:"iPad Pro 11-inch",maker:"Apple",group:"Tablets",width:834,height:1194 },
  { id:"ipad-air-11",label:"iPad Air 11-inch",maker:"Apple",group:"Tablets",width:820,height:1180 },
  { id:"galaxy-tab-s10",label:"Galaxy Tab S10",maker:"Samsung",group:"Tablets",width:800,height:1280 },
  { id:"lenovo-tab-p12",label:"Lenovo Tab P12",maker:"Lenovo",group:"Tablets",width:800,height:1280 },
  { id:"surface-pro-11",label:"Surface Pro 11",maker:"Microsoft",group:"Tablets",width:912,height:1368 },
  { id:"xiaomi-pad-7",label:"Xiaomi Pad 7",maker:"Xiaomi",group:"Tablets",width:800,height:1280 },
  { id:"huawei-matepad-11",label:"Huawei MatePad 11",maker:"Huawei",group:"Tablets",width:800,height:1280 },
  { id:"oneplus-pad-2",label:"OnePlus Pad 2",maker:"OnePlus",group:"Tablets",width:900,height:1440 },
  { id:"laptop-1366",label:"Laptop HD",maker:"Generic",group:"Laptops & desktops",width:1366,height:768 },
  { id:"laptop-1440",label:"Laptop QHD",maker:"Generic",group:"Laptops & desktops",width:1440,height:900 },
  { id:"desktop-1920",label:"Desktop Full HD",maker:"Generic",group:"Laptops & desktops",width:1920,height:1080 },
  { id:"desktop-2560",label:"Desktop QHD / wide",maker:"Generic",group:"Laptops & desktops",width:2560,height:1440 },
];

type RunnerStatus = { is_online: boolean; last_seen_at: string | null; runner_version: string | null };
type AuditJob = {
  id: string; target_url: string; status: "queued" | "running" | "awaiting_credentials" | "completed" | "failed" | "cancelled";
  progress: number; stage: string; result?: AuditResult; error?: { message?: string }; report_path?: string;
  created_at: string; updated_at?: string; finished_at?: string;
  liveScreenshotUrl?: string | null; liveAction?: string | null; livePageUrl?: string | null; liveUpdatedAt?: string | null;
  events?: { at: string; label: string; detail?: string; status?: string; pageUrl?: string }[];
};

const stageLabels: Record<string, string> = {
  queued: "Queued for the secure Chromium runner",
  awaiting_credentials: "Website sign-in is required to continue",
  authenticating: "Signing in through the isolated browser session",
  authenticated_session: "Authenticated browser session established",
  analyzing_results: "AI QA Agent is analyzing verified browser evidence",
  launching_browser: "Launching the secure Playwright Chromium browser",
  discovering_pages: "Crawling all discovered same-origin pages",
  testing_functionality: "Clicking safe controls and checking form validation",
  measuring_performance: "Recording per-page browser and rendering timings",
  checking_responsive: "Testing the complete device viewport matrix",
  checking_security: "Reviewing passive security indicators",
  generating_report: "Saving screenshots and the full PDF evidence report",
  completed: "Audit completed",
  failed: "Audit failed",
};

function formatDate(value: string) {
  try { return new Date(value).toLocaleString(); } catch { return value; }
}
function shortUrl(value: string) {
  try { const u = new URL(value); return u.hostname + u.pathname; } catch { return value; }
}
function frameMetrics(device: DevicePreset) {
  if (device.width <= 600) return { kind: "phone", width: device.width + 20, height: device.height + 20 };
  if (device.width <= 1100) return { kind: "tablet", width: device.width + 28, height: device.height + 28 };
  if (device.id.startsWith("desktop")) return { kind: "desktop", width: device.width + 32, height: device.height + 78 };
  return { kind: "laptop", width: device.width + 24, height: device.height + 42 };
}

export default function WebsiteAuditsPage() {
  const [targetUrl, setTargetUrl] = useState("");
  const [authLoginUrl, setAuthLoginUrl] = useState("");
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [jobs, setJobs] = useState<AuditJob[]>([]);
  const [runnerStatus, setRunnerStatus] = useState<RunnerStatus | null>(null);
  const [browserlessConfigured, setBrowserlessConfigured] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewInput, setPreviewInput] = useState("");
  const [showAllAudits, setShowAllAudits] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState("iphone-16-pro");
  const [previewScale, setPreviewScale] = useState(1);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [previewReloadKey, setPreviewReloadKey] = useState(0);
  const [previewLandscape, setPreviewLandscape] = useState(false);
  const [previewFrameError, setPreviewFrameError] = useState(false);
  const [customWidth, setCustomWidth] = useState(390);
  const [customHeight, setCustomHeight] = useState(844);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const previewStageRef = useRef<HTMLDivElement>(null);
  const activityFeedRef = useRef<HTMLDivElement>(null);
  const currentDevice: DevicePreset = selectedDevice === "custom"
    ? { id: customWidth >= 1800 ? "desktop-custom" : customWidth > 1100 ? "laptop-custom" : customWidth > 600 ? "tablet-custom" : "phone-custom", label: "Custom viewport", maker: "Custom", group: customWidth <= 600 ? "Phones" : customWidth <= 1100 ? "Tablets" : "Laptops & desktops", width: customWidth, height: customHeight }
    : devicePresets.find(device => device.id === selectedDevice) || devicePresets[0];
  const previewDevice: DevicePreset = previewLandscape ? { ...currentDevice, width: currentDevice.height, height: currentDevice.width } : currentDevice;
  const safePreviewUrl = useMemo(() => {
    if (!previewUrl) return "";
    try {
      const parsed = new URL(previewUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
      parsed.username = "";
      parsed.password = "";
      return parsed.toString();
    } catch {
      return "";
    }
  }, [previewUrl]);
  const active = jobs.find(job => job.id === activeId) || null;
  useEffect(() => {
    setAuthUsername("");
    setAuthPassword("");
    setAuthLoginUrl("");
  }, [activeId]);
  const visibleAudits = showAllAudits ? jobs : jobs.slice(0, 5);
  const normalizedPreviewInput = useMemo(() => {
    try {
      const parsed = new URL(previewInput.trim());
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) return "";
      return parsed.toString();
    } catch { return ""; }
  }, [previewInput]);
  useEffect(() => {
    const stage = previewStageRef.current;
    if (!stage) return;
    const baseDevice: DevicePreset = selectedDevice === "custom"
      ? { id: customWidth >= 1800 ? "desktop-custom" : customWidth > 1100 ? "laptop-custom" : customWidth > 600 ? "tablet-custom" : "phone-custom", label: "Custom viewport", maker: "Custom", group: customWidth <= 600 ? "Phones" : customWidth <= 1100 ? "Tablets" : "Laptops & desktops", width: customWidth, height: customHeight }
      : devicePresets.find(item => item.id === selectedDevice) || devicePresets[0];
    const device = previewLandscape ? { ...baseDevice, width: baseDevice.height, height: baseDevice.width } : baseDevice;
    const updateScale = () => {
      const availableWidth = Math.max(220, stage.clientWidth - 28);
      const frame = frameMetrics(device);
      const availableHeight = previewFullscreen ? Math.max(320, window.innerHeight - 40) : 760;
      setPreviewScale(Math.min(1, availableWidth / frame.width, availableHeight / frame.height));
    };
    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [selectedDevice, previewFullscreen, previewLandscape, customWidth, customHeight]);

  useEffect(() => {
    const syncFullscreen = () => setPreviewFullscreen(document.fullscreenElement === previewStageRef.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  const result = active?.result;
  const latestAuthEvent = [...(active?.events || [])].reverse().find(event =>
    ["Secure sign-in received", "Website sign-in required", "Website sign-in was not confirmed"].includes(event.label)
  );
  const credentialsReceived = latestAuthEvent?.label === "Secure sign-in received";
  const activeError = active?.error as { code?: string; message?: string } | undefined;
  const browserTimedOut = activeError?.code === "23" || /signal timed out|browser.*timed out|HTTP 408|request has timed out/i.test(activeError?.message || "");
  const browserRequestRejected = activeError?.code === "BROWSERLESS_EXECUTION_FAILED" && /HTTP 400|HTTP 401|HTTP 403/i.test(activeError?.message || "");
  const isFullBrowserAudit = result?.engine === "playwright-chromium-v2" || result?.engine === "browserless-chromium-v1" || result?.engine === "browserless-chromium-v2";
  const finalScreenshotUrl = active?.status === "completed"
    ? result?.screenshotUrls?.["desktop-home.png"] ||
      Object.entries(result?.screenshotUrls || {}).find(([name]) => /(?:page|section)-0?1-desktop/i.test(name))?.[1] ||
      active.liveScreenshotUrl || null
    : active?.liveScreenshotUrl ||
      result?.screenshotUrls?.["desktop-home.png"] ||
      Object.values(result?.screenshotUrls || {})[0] || null;


  const refresh = useCallback(async () => {
    const response = await fetch("/api/website-audits", { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not load website audit history.");
    setJobs(Array.isArray(data.jobs) ? data.jobs : []);
    setRunnerStatus(data.runnerStatus ?? null);
    setBrowserlessConfigured(data.browserlessConfigured === true);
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
        setRunnerStatus(data.runnerStatus ?? null);
        setBrowserlessConfigured(data.browserlessConfigured === true);
        setJobs(items);
        // Keep previous sign-in handoffs in history. Opening Website Lab must not
        // hijack the current session with credential prompts from older audits.
        // Users can explicitly resume a pending audit by selecting it in history.
        // If the current URL contains an explicit audit id, restore only that run.
        const selectedAuditId = new URLSearchParams(window.location.search).get("audit");
        if (selectedAuditId) {
          const selectedAudit = items.find((job: AuditJob) => job.id === selectedAuditId);
          if (selectedAudit) {
            setActiveId(selectedAudit.id);
            setPreviewUrl(selectedAudit.target_url);
            setPreviewInput(selectedAudit.target_url);
          }
        }
      }
    }).catch(err => { if (alive) setError(err instanceof Error ? err.message : "Could not load audit history."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    const refreshRunnerStatus = async () => {
      try {
        const response = await fetch("/api/website-audits?runner=1", { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (alive && response.ok) { setRunnerStatus(data.runnerStatus ?? null); setBrowserlessConfigured(data.browserlessConfigured === true); }
      } catch {
        if (alive) setRunnerStatus(null);
      }
    };
    void refreshRunnerStatus();
    const timer = window.setInterval(refreshRunnerStatus, 15000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!activeId) return;
    let alive = true;
    fetch("/api/website-audits?id=" + encodeURIComponent(activeId), { cache: "no-store" })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not load audit evidence.");
        if (alive && data.job) setJobs(old => old.map(job => job.id === activeId ? { ...job, ...data.job } : job));
      })
      .catch(err => {
        if (alive) setError(err instanceof Error ? err.message : "Could not load saved browser evidence.");
      });
    return () => { alive = false; };
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return;
    const current = jobs.find(job => job.id === activeId);
    if (!current || !["queued", "running", "awaiting_credentials"].includes(current.status)) return;

    let stopped = false;
    let timer: number | undefined;
    let inFlight = false;

    const poll = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        const response = await fetch("/api/website-audits?id=" + encodeURIComponent(activeId), {
          cache: "no-store",
          headers: { "Cache-Control": "no-cache" },
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not retrieve audit progress.");
        if (!stopped && data.job) {
          setJobs(old => old.map(job => {
            if (job.id !== activeId) return job;
            const next = data.job as AuditJob;
            return next.liveUpdatedAt === job.liveUpdatedAt && job.liveScreenshotUrl
              ? { ...next, liveScreenshotUrl: job.liveScreenshotUrl }
              : next;
          }));
        }
      } catch (err) {
        if (!stopped) setError(err instanceof Error ? err.message : "Audit status could not be refreshed.");
      } finally {
        inFlight = false;
        if (!stopped) {
          const latest = jobs.find(job => job.id === activeId);
          const delay = latest?.status === "awaiting_credentials" ? 2500 : latest?.status === "queued" ? 1800 : 1100;
          timer = window.setTimeout(poll, delay);
        }
      }
    };

    void poll();
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [activeId, jobs]);

  async function togglePreviewFullscreen() {
    const stage = previewStageRef.current;
    if (!stage) return;
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else if (stage.requestFullscreen) await stage.requestFullscreen();
      else setError("Full-screen preview is not supported by this browser.");
    } catch {
      setError("Could not enter full-screen preview. Try opening the website in a new tab.");
    }
  }

  async function deleteAudit(job: AuditJob) {
    if (!window.confirm("Delete this audit history, its PDF report and screenshots? This cannot be undone.")) return;
    setDeletingId(job.id);
    setError("");
    try {
      const response = await fetch("/api/website-audits?id=" + encodeURIComponent(job.id), { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not delete this audit.");
      const remaining = jobs.filter(item => item.id !== job.id);
      setJobs(remaining);
      if (activeId === job.id) {
        setActiveId(remaining[0]?.id ?? null);
        setPreviewUrl(remaining[0]?.target_url ?? "");
        setPreviewInput(remaining[0]?.target_url ?? "");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete this audit.");
    } finally {
      setDeletingId(null);
    }
  }

  async function reloadPreview() {
    setPreviewReloadKey(value => value + 1);
    if (!active) return;
    try {
      const response = await fetch("/api/website-audits?id=" + encodeURIComponent(active.id), {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not refresh browser evidence.");
      if (data.job) setJobs(old => old.map(job => job.id === active.id ? { ...job, ...data.job } : job));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh browser evidence.");
    }
  }

  async function submitAuditCredentials(event: React.FormEvent) {
    event.preventDefault();
    if (!active) return;
    setAuthSubmitting(true);
    setError("");
    try {
      const response = await fetch(`/api/website-audits/${encodeURIComponent(active.id)}/credentials`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loginUrl: authLoginUrl.trim() || active.livePageUrl || active.target_url,
          username: authUsername.trim(),
          password: authPassword,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.accepted !== true) throw new Error(data.error || "Could not save the secure website sign-in details.");
      setAuthPassword("");
      setAuthUsername("");
      setAuthLoginUrl("");
      const acceptedAt = new Date().toISOString();
      setJobs(old => old.map(job => job.id === active.id ? {
        ...job,
        status: "queued",
        stage: "queued",
        progress: 0,
        error: undefined,
        liveAction: "Secure sign-in received — Chromium is resuming authentication",
        events: [
          ...(job.events || []).filter(item => item.label !== "Secure sign-in received"),
          { at: acceptedAt, label: "Secure sign-in received", detail: "Encrypted sign-in details were accepted. Waiting for fresh authenticated browser evidence.", status: "done" },
        ],
        updated_at: acceptedAt,
      } : job));
      // Re-read the persisted job state; the UI must not invent a successful login
      // merely because the encrypted credential handoff endpoint accepted the input.
      await refresh().catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not continue the authenticated browser test.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function startAudit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setStarting(true);
    try {
      const response = await fetch("/api/website-audits", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl,
          options: {
            maxPages: 100,
            mobile: true,
            viewportProfiles: devicePresets.map(device => ({
              device: device.label, maker: device.maker, group: device.group,
              width: device.width, height: device.height
            }))
          }
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.job?.id) throw new Error(data.error || "Could not start the website audit.");
      setAuthUsername("");
      setAuthPassword("");
      setAuthLoginUrl("");
      setPreviewUrl(targetUrl.trim());
      setPreviewInput(targetUrl.trim());
      setJobs(old => [data.job, ...old]);
      setActiveId(data.job.id);
      setTargetUrl("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the audit.");
    } finally {
      setStarting(false);
    }
  }

  async function downloadReport(kind: "audit" | "performance" | "guide" = "audit") {
    if (!active) return;
    setDownloading(true);
    setError("");
    try {
      const response = await fetch("/api/website-audits/" + encodeURIComponent(active.id) + "/report?kind=" + kind);
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "The PDF report is not ready.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = kind === "performance" ? "autonomiq-performance-report.pdf" : kind === "guide" ? "autonomiq-website-user-guide.pdf" : "autonomiq-website-audit.pdf";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      // Keep the object URL alive long enough for mobile browsers to start the download.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download the PDF.");
    } finally {
      setDownloading(false);
    }
  }

  const counts = result?.summaryCounts;
  const activeStage = active ? stageLabels[active.stage] || active.stage.replaceAll("_", " ") : "";
  const timeline: NonNullable<AuditJob["events"]> = useMemo(() => active?.events?.length ? active.events : (active ? [{at:active.created_at,label:"Audit request accepted",detail:"Job stored in the workspace queue",status:"done"},{at:active.updated_at || active.created_at,label:activeStage,detail:active.status==="queued"?"Waiting for a browser runner to claim this job":"Audit progress is being reported by the worker",status:active.status}] : []), [active, activeStage]);
  const isRunning = !!active && ["queued","running"].includes(active.status);
  const latestEvent = timeline[timeline.length - 1];
  const navigationBlocked = !!latestEvent?.detail && /navigation failed|not testable|could not be verified|could not render/i.test(latestEvent.detail);
  const liveStats = useMemo(() => {
    const details = timeline.map(event => event.detail || "");
    const labels = timeline.map(event => event.label || "");
    const noChange = details.filter(detail => /no visible page or control state change|no observable state change/i.test(detail)).length;
    const clicked = labels.filter(label => /^Clicked /i.test(label)).length;
    const selected = labels.filter(label => /^Selected /i.test(label)).length;
    const pages = labels.filter(label => /desktop screenshot captured|inspected /i.test(label)).length;
    const confirmations = labels.filter(label => /^Needs your confirmation/i.test(label)).length;
    const failures = timeline.filter(event => event.status === "failed" || /navigation failed|could not be verified/i.test(event.detail || "")).length;
    return { clicked, selected, pages, confirmations, failures, noChange, actions: clicked + selected };
  }, [timeline]);
  const livePhase = latestEvent?.detail || activeStage || "Waiting for the secure browser runner";
  useEffect(() => {
    const feed = activityFeedRef.current;
    if (feed) feed.scrollTop = feed.scrollHeight;
  }, [activeId, timeline.length]);
  const sortedFindings = useMemo(() => [...(result?.findings || [])].sort((a, b) => {
    const rank: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
    return (rank[a.severity] ?? 5) - (rank[b.severity] ?? 5);
  }), [result]);

  return (
    <main className="audit-page">
      <div className="audit-shell">
        <div className="audit-top">
          <div className="audit-brand"><span className="audit-brand-mark"><Image src="/autonomiq-mark.svg" alt="" width={22} height={22} priority/></span>AUTONOMIQ <span style={{fontWeight:500,color:"#8a8795"}}>· Website Lab</span></div>
          <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}><Link className="audit-back" href="/website-audits/guide"><BookOpen size={14}/> How to use</Link><Link className="audit-back" href="/ai-builder"><ArrowLeft size={14}/> Back to AI Builder</Link></div>
        </div>

        <section className="audit-hero">
          <div>
            <div className="audit-kicker">Automated quality assurance</div>
            <h1>Know what breaks<br/>before your users do.</h1>
            <p>Run a real Chromium audit across every discoverable same-origin page. AUTONOMIQ records navigation and rendering timings, JavaScript and network errors, responsive layouts, accessible controls, and safe interactive behavior—with screenshots and a detailed report.</p>
          </div>
          <div className="audit-hero-stat"><strong>Full-site crawl</strong><span>All discoverable pages · {devicePresets.length} device profiles · browser-level checks</span></div>
        </section>

        <div className="audit-layout">
          <section className="audit-card">
            <h2><Globe2 size={17} style={{verticalAlign:"-3px",marginRight:8}}/>Start a live website test</h2>
            <div className="audit-muted">Only test websites you own or are authorized to assess. The isolated Chromium runner checks responsive layouts, visible controls, navigation, errors and performance, and records real browser screenshots and a PDF report. It never purchases, sends messages, changes accounts or deletes data. If a login page is encountered, the test pauses and asks you to enter website credentials securely; they are encrypted in Supabase Vault and never sent to the AI agent.</div>
            <form onSubmit={startAudit}>
              <label className="audit-label" htmlFor="audit-url">Website URL</label>
              <input id="audit-url" className="audit-input" type="url" required value={targetUrl} onChange={event => setTargetUrl(event.target.value)} placeholder="https://yourwebsite.com"/>
              <div className="audit-options">
                <div className="audit-scope-badge"><Globe2 size={14}/> Up to 100 same-origin pages · desktop → tablet → mobile screenshots on every page · 56-device homepage matrix</div>
              </div>
              <button className="audit-button" type="submit" disabled={starting || !targetUrl.trim()}>
                {starting ? <Loader2 size={15} className="audit-spin"/> : <Zap size={15}/>} {starting ? "Queueing live test…" : "Start live browser test"}
              </button>
            </form>
            {error && <div className="audit-alert"><CircleAlert size={14} style={{verticalAlign:"-3px",marginRight:6}}/>{error}</div>}

            {active && (
              <div className="audit-live">
                <div className="audit-live-head">
                  <div><span className={"audit-live-dot "+active.status}/><strong>{active.status==="completed"?"Test session finished":active.status==="failed"?"Test session failed":active.status==="awaiting_credentials"?"Website sign-in required":"Live website audit"}</strong><small>{activeStage}</small></div>
                  <span className="audit-live-percent">{active.progress}%</span>
                </div>
                <div className="audit-track"><span style={{width: Math.max(active.status==="completed"?100:3, active.progress) + "%"}}/></div>
                <div className="audit-live-layout">
                  <div className="audit-browser">
                    <div className="audit-browser-bar"><span className="audit-browser-lights"><i/><i/><i/></span><span className="audit-browser-url">{shortUrl(active.target_url)}</span><a href={active.target_url} target="_blank" rel="noreferrer" aria-label="Open target website in a separate tab"><ExternalLink size={13}/></a></div>
                    <div className="audit-browser-stage">
                      {active.status==="completed" && result?.testability!=="not_testable" && finalScreenshotUrl ? <div className="audit-live-screenshot final"><a href={finalScreenshotUrl} target="_blank" rel="noreferrer" title="Open full-size browser screenshot"><img key={active.liveUpdatedAt || finalScreenshotUrl} src={finalScreenshotUrl} alt="Final real Chromium browser screenshot captured during the website audit"/></a><div><strong>{active.liveAction || "Final browser view captured by Chromium"}</strong><small>{active.livePageUrl ? shortUrl(active.livePageUrl) : "Saved browser evidence from the completed test session"}</small></div><div className="audit-browser-complete"><CheckCircle2 size={20}/><strong>{isFullBrowserAudit ? "Real browser session completed" : "Legacy HTTP/HTML audit"}</strong><span>{result?.pagesTested ?? 0} pages inspected · {isFullBrowserAudit ? (result?.coverage?.controlsTested ?? 0) + " safe controls clicked" : "browser interactions not recorded"} · {result?.summaryCounts?.findings ?? 0} findings</span></div></div> : active.status==="completed" && result?.testability==="not_testable" && finalScreenshotUrl ? <div className="audit-live-screenshot final"><a href={finalScreenshotUrl} target="_blank" rel="noreferrer" title="Open full-size browser screenshot"><img key={active.liveUpdatedAt || finalScreenshotUrl} src={finalScreenshotUrl} alt="Chromium screenshot of the page that blocked browser testing"/></a><div><strong>Page rendered, but interaction testing was blocked</strong><small>{active.livePageUrl ? shortUrl(active.livePageUrl) : "Navigation or HTTP status prevented safe testing"}</small></div><div className="audit-browser-complete error"><CircleAlert size={20}/><strong>Not testable</strong><span>{result.summary}</span></div></div> : active.status==="completed" && result?.testability==="not_testable" ? <div className="audit-browser-complete error"><CircleAlert size={25}/><strong>Website could not be tested</strong><span>{result.summary}</span></div> : active.status==="completed" ? <div className="audit-browser-complete"><CheckCircle2 size={25}/><strong>{isFullBrowserAudit ? "Full browser audit completed" : "Legacy HTTP/HTML audit"}</strong><span>{result?.pagesTested ?? 0} pages inspected · {isFullBrowserAudit ? (result?.coverage?.controlsTested ?? 0) + " safe controls tested" : "browser interactions not recorded"} · {result?.summaryCounts?.findings ?? 0} findings</span></div> : active.status==="failed" ? <div className="audit-browser-complete error"><CircleAlert size={25}/><strong>Website audit stopped</strong><span>{active.error?.message || "Review the error details below."}</span></div> : active.status==="awaiting_credentials" ? <div className="audit-auth-handoff" role="dialog" aria-modal="true" aria-labelledby="audit-auth-title">
                        {active.liveScreenshotUrl && <img className="audit-auth-screenshot" src={active.liveScreenshotUrl} alt="Masked screenshot of the website sign-in page detected by Chromium"/>}
                        <div className="audit-auth-copy" style={{position:"relative"}}><button type="button" onClick={() => setActiveId(null)} aria-label="Close sign-in request" style={{position:"absolute",right:0,top:0,width:32,height:32,borderRadius:9,border:"1px solid rgba(255,255,255,.22)",background:"rgba(255,255,255,.08)",color:"inherit",fontSize:22,cursor:"pointer"}}>×</button><span className="audit-browser-wait-kicker">SECURE SIGN-IN HANDOFF</span><strong>The website requires a login</strong><p>{active.error?.message || "Chromium reached a protected page. Enter your authorized test account details to continue the same-site audit."}</p></div>
                        <form className="audit-auth-form" onSubmit={submitAuditCredentials}>
                          <label className="audit-label" htmlFor="audit-auth-url">Website login URL</label>
                          <input id="audit-auth-url" className="audit-input" type="url" required value={authLoginUrl || active.livePageUrl || active.target_url} onChange={event => setAuthLoginUrl(event.target.value)} autoComplete="url"/>
                          <label className="audit-label" htmlFor="audit-auth-username">Username or email</label>
                          <input id="audit-auth-username" className="audit-input" type="text" required maxLength={320} value={authUsername} onChange={event => setAuthUsername(event.target.value)} autoComplete="username" placeholder="Enter website username or email"/>
                          <label className="audit-label" htmlFor="audit-auth-password">Website password</label>
                          <input id="audit-auth-password" className="audit-input" type="password" required maxLength={256} value={authPassword} onChange={event => setAuthPassword(event.target.value)} autoComplete="current-password" placeholder="Enter website password"/>
                          <p className="audit-auth-security"><ShieldCheck size={14}/> Encrypted in Supabase Vault · one-time use · excluded from AI prompts, screenshots and logs.</p>
                          <button className="audit-button" type="submit" disabled={authSubmitting || !authUsername.trim() || !authPassword}>{authSubmitting ? <Loader2 size={15} className="audit-spin"/> : <ShieldCheck size={15}/>} {authSubmitting ? "Securing credentials…" : "Continue authenticated browser test"}</button>
                        </form>
                      </div> : active.status==="queued" ? !browserlessConfigured ? <div className="audit-browser-wait audit-runner-offline"><CircleAlert size={25}/><strong>Connect Browserless Cloud Browser</strong><p>The Supabase queue and scheduler are ready, but this workspace has not connected a managed Chromium provider yet. Connect it once to run Website Lab without GitHub Actions.</p><a className="audit-button" href="/integrations">Open Integrations</a><small>No GitHub repository access is needed. Open Integrations and connect Browserless with your API token; Website Lab will become ready after the token is verified and securely linked to this workspace.</small></div> : runnerStatus && !runnerStatus.is_online ? <div className="audit-browser-wait audit-runner-offline"><CircleAlert size={25}/><strong>Browser worker is reconnecting</strong><p>Your audit is safely queued. The Supabase scheduler will retry the managed Chromium worker; no GitHub Actions run is required.</p><small>Last worker heartbeat: {runnerStatus.last_seen_at ? formatDate(runnerStatus.last_seen_at) : "not received yet"}</small></div> : <div className="audit-browser-wait"><div className="audit-browser-loader waiting"><span/><span/><span/></div><strong>{browserTimedOut ? "Browser timed out — retry scheduled" : browserRequestRejected ? "Browser request rejected — retry scheduled" : credentialsReceived ? "Credentials received — resuming authenticated browser" : "Waiting for secure Chromium"}</strong><p>{browserTimedOut ? "The managed browser exceeded its execution window. AUTONOMIQ will retry the saved audit while the encrypted sign-in handoff remains valid." : browserRequestRejected ? "Browserless rejected the browser execution request before login verification. This is not evidence of an incorrect password; the worker request is being corrected and retried." : credentialsReceived ? "The encrypted sign-in handoff was accepted. Chromium is reopening the sign-in page and verifying the authenticated session before continuing the audit." : "The job is saved in your Supabase workspace queue. The Supabase-scheduled Chromium worker will claim it automatically."}</p><small>{browserTimedOut || browserRequestRejected ? "No successful login is reported without fresh browser evidence. The old sign-in screenshot is not counted as a current result." : credentialsReceived ? "The previous sign-in screenshot is not treated as fresh evidence. A new browser screenshot will appear only after Chromium produces it." : "No click or screenshot is counted before the browser produces evidence."}</small></div> : credentialsReceived ? <div className="audit-browser-wait"><div className="audit-browser-loader waiting"><span/><span/><span/></div><span className="audit-browser-wait-kicker">SECURE SESSION RESUME</span><strong>Credentials accepted — waiting for fresh browser evidence</strong><p>Chromium is verifying the sign-in and restoring the authenticated page. The previous login screenshot is hidden so it cannot be mistaken for the current browser state.</p><small>Authentication is not marked successful until the browser confirms the post-login page.</small></div> : active.liveScreenshotUrl ? <div className="audit-live-screenshot"><img key={active.liveUpdatedAt || active.liveScreenshotUrl} src={active.liveScreenshotUrl} alt="Latest real browser screenshot captured by the Chromium audit runner"/><div><strong>{active.liveAction || livePhase}</strong><small>{active.livePageUrl ? shortUrl(active.livePageUrl) : "Latest screenshot from the isolated Chromium session"}</small></div></div> : navigationBlocked ? <div className="audit-browser-complete error"><CircleAlert size={25}/><strong>Chromium could not render this page</strong><span>{latestEvent?.detail}</span><small>Interaction and responsive checks are paused. No control is counted as passed without browser evidence.</small></div> : <div className="audit-browser-wait"><div className="audit-browser-loader"><span/><span/><span/></div><span className="audit-browser-wait-kicker">LIVE EXECUTION · ISOLATED CHROMIUM</span><strong>{active.stage==="launching_browser" ? "Launching the real browser" : active.stage==="discovering_pages" ? "Opening and discovering website pages" : active.stage==="testing_functionality" ? "AI agent is inspecting safe controls" : active.stage==="checking_responsive" ? "Checking responsive device profiles" : active.stage==="analyzing_results" ? "AI agent is evaluating browser evidence" : active.stage==="generating_report" ? "Building the screenshot-backed PDF report" : "Chromium is preparing the website"}</strong><p>{livePhase}</p><small>The live screen appears as soon as the runner captures its first rendered page. Click counts increase only after an actual Playwright interaction.</small></div>}
                    </div>
                    <div className="audit-browser-foot"><span><i className="audit-dot running"/> Audit activity</span><span>{active.status.toUpperCase()}</span></div>
                  </div>
                  <div className="audit-action-feed" ref={activityFeedRef}>
                    <div className="audit-feed-title"><Activity size={14}/> AI QA Agent · live browser activity ({timeline.length})</div>
                    {isRunning && <div className="audit-live-stats">
                      <div><strong>{liveStats.pages}</strong><small>Pages opened</small></div>
                      <div><strong>{liveStats.actions}</strong><small>Actions completed</small></div>
                      <div><strong>{liveStats.confirmations}</strong><small>Need approval</small></div>
                      <div><strong>{liveStats.noChange}</strong><small>Unverified actions</small></div>
                      <div><strong>{liveStats.failures}</strong><small>Action errors</small></div>
                    </div>}
                    {timeline.map((event,index)=>{const unverifiedAction=/no observable state change/i.test(event.detail || "");const completedAction=!unverifiedAction&&(event.status==="done"||Boolean(event.detail?.startsWith("Clicked '")||event.detail?.startsWith("Selected '")||event.detail?.startsWith("Loaded page ")||event.detail?.startsWith("Browser opened ")));return <div className="audit-feed-item" key={`${event.at ?? active?.updated_at ?? "event"}-${index}`}><i className={"audit-feed-marker "+(unverifiedAction?"warning":completedAction?"done":event.status||"")}/><div><strong>{event.label}</strong><small>{event.detail || event.pageUrl || formatDate(event.at)}</small><time>{formatDate(event.at)}</time></div></div>})}
                    {isRunning && <div className="audit-worker-wait"><strong>AUTONOMIQ Website QA Agent · execution status</strong><br/>The agent reviews controls found by Chromium, asks the AI planner to prioritize only pre-screened reversible actions, and verifies browser state after each click. Actual provider and model details are attached to the completed audit. Payments, messages, submissions, account changes and destructive actions remain blocked or require manual confirmation.</div>}
                  </div>
                </div>
              </div>
            )}

            {active?.status === "failed" && <div className="audit-alert">{active.error?.message || "The browser worker could not complete this audit."}</div>}

            {result && active?.status === "completed" && (
              <div className="audit-results">
                <div className="audit-progress-row audit-results-header"><h2>Audit results</h2><div className="audit-results-actions"><span className="audit-status"><i className={"audit-dot " + (result.testability === "not_testable" ? "failed" : "completed")}/>{result.testability === "not_testable" ? "Not testable" : result.testability === "partial" ? "Partial test" : "Completed"}</span><button className="audit-button audit-download" onClick={()=>void downloadReport("audit")} disabled={downloading}>{downloading ? <Loader2 size={15}/> : <Download size={15}/>} Functional audit + screenshots</button><button className="audit-button audit-download" onClick={()=>void downloadReport("performance")} disabled={downloading || !result.reports?.performance}><Download size={15}/> Performance report</button><button className="audit-button audit-download" onClick={()=>void downloadReport("guide")} disabled={downloading || !result.reports?.guide}><BookOpen size={15}/> Website user guide</button></div></div>
                {(!result.reports?.performance || !result.reports?.guide) && <div className="audit-alert" style={{marginTop:14}}>
                  This saved audit predates the three-document report format. Its old screenshots cannot be converted into missing per-page tablet/mobile evidence. Run a fresh audit to generate the redesigned audit report, performance report and user guide for the submitted website.
                </div>}
                <div className="audit-score-row">
                  <div className="audit-metric"><strong>{result.score === null || result.score === undefined ? "—" : result.score}<small style={{fontSize:11}}>{result.score === null || result.score === undefined ? "" : "/100"}</small></strong><span>{result.testability === "not_testable" ? "Not testable" : "Health score"}</span></div>
                  <div className="audit-metric"><strong>{result.pagesTested}</strong><span>Pages tested</span></div>
                  <div className="audit-metric"><strong>{result.coverage?.controlsTested ?? 0}</strong><span>Controls interacted</span></div>
                  <div className="audit-metric"><strong>{counts?.findings ?? 0}</strong><span>Findings</span></div><div className="audit-metric"><strong>{Object.keys(result.screenshotUrls || {}).length}</strong><span>Evidence screenshots</span></div>
                </div>
                {isFullBrowserAudit ? <>
                  <div className="audit-coverage-grid">
                    <div><strong>{result.coverage?.pagesDiscovered ?? result.pagesTested}</strong><span>Pages discovered</span></div>
                    <div><strong>{result.coverage?.navigationSectionsDiscovered ?? 0}</strong><span>SPA sections found</span></div>
                    <div><strong>{result.coverage?.navigationSectionsTested ?? 0}</strong><span>SPA sections inspected</span></div>
                    <div><strong>{result.coverage?.sitemapPagesDiscovered ?? 0}</strong><span>URLs from sitemap</span></div>
                    <div><strong>{result.coverage?.formsChecked ?? 0}</strong><span>Forms detected (not submitted)</span></div>
                    <div><strong>{result.coverage?.controlsFound ?? 0}</strong><span>Controls found</span></div>
                    <div><strong>{result.coverage?.dropdownOptionsTested ?? 0}</strong><span>Dropdown options tested</span></div>
                    <div><strong>{result.coverage?.controlsSkipped ?? 0}</strong><span>Skipped for safety</span></div>
                    <div><strong>{result.coverage?.controlsNeedConfirmation ?? 0}</strong><span>Needs your confirmation</span></div>
                    <div><strong>{result.coverage?.interactionFailures ?? 0}</strong><span>Interaction failures</span></div>
                    <div><strong>{result.coverage?.consoleErrors ?? 0}</strong><span>Console errors</span></div>
                    <div><strong>{result.coverage?.runtimeErrors ?? 0}</strong><span>JavaScript errors</span></div>
                  </div>
                  {Object.entries(result.screenshotUrls || {}).length > 0 && (
                    <section style={{marginTop:22}}>
                      <h2>Captured browser evidence ({Object.entries(result.screenshotUrls || {}).length} screenshots)</h2>
                      <p className="audit-muted">Open any image to inspect the actual Chromium capture for that page and viewport.</p>
                      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(190px,1fr))",gap:12}}>
                        {Object.entries(result.screenshotUrls || {}).map(([name,url]) => (
                          <a key={name} href={url} target="_blank" rel="noreferrer" style={{display:"block",minWidth:0,padding:8,border:"1px solid var(--audit-border,rgba(148,163,184,.22))",borderRadius:12,background:"rgba(15,23,42,.32)",color:"inherit",textDecoration:"none"}}>
                            <Image src={url} alt={"Browser evidence "+name} width={480} height={300} unoptimized style={{width:"100%",height:125,objectFit:"cover",borderRadius:7,display:"block"}}/>
                            <span style={{display:"block",fontSize:11,marginTop:7,overflowWrap:"anywhere"}}>{name.replaceAll("-"," ").replace(/\.jpg$/i,"")}</span>
                          </a>
                        ))}
                      </div>
                    </section>
                  )}
                  <div className={"audit-crawl-status " + (result.coverage?.crawlComplete ? "complete" : "partial")}>
                    {result.testability === "not_testable" ? "The crawl finished, but Chromium could not verify a usable page. No passing score or successful interactions are claimed." : result.coverage?.crawlComplete ? "All discovered same-origin pages were crawled." : "The crawl did not reach every discovered page. Review the coverage findings."}
                  </div>
                </> : <div className="audit-legacy-note">This saved report was generated by the previous HTTP/HTML-only engine. It does not contain browser clicks, complete sitemap crawling, device-matrix results or per-tab rendering timings. Re-run the audit after the secure Chromium runner is online.</div>}
                {isFullBrowserAudit && result.viewportResults?.length ? <>
                  <h2 style={{marginTop:22}}>Device compatibility matrix</h2>
                  <p className="audit-muted">Responsive checks on {result.viewportResults.length} real CSS viewport profiles. These are browser viewport dimensions, not scaled preview dimensions.</p>
                  <div className="audit-device-results">
                    {result.viewportResults.map((device,index) => (
                      <article className="audit-device-result" key={device.device + "-" + index}>
                        <div className="audit-device-result-head"><strong>{device.device}</strong><span>{device.maker}</span></div>
                        <small>{device.group} · {device.width} × {device.height} CSS px</small>
                        <div className="audit-device-result-metrics">
                          <span><b>{device.metrics?.loadMs ?? "—"} ms</b><small>Load</small></span>
                          <span><b>{device.metrics?.fcpMs ?? "—"} ms</b><small>FCP</small></span>
                          <span><b>{device.metrics?.lcpMs ?? "—"} ms</b><small>LCP</small></span>
                        </div>
                        <div className={device.error || device.metrics?.horizontalOverflow ? "audit-device-overflow warn" : "audit-device-overflow"}>{device.error ? "Not tested: " + device.error : device.metrics?.horizontalOverflow ? "Horizontal overflow detected" : "No horizontal overflow"}</div>
                      </article>
                    ))}
                  </div>
                </> : null}
                <p className="audit-muted">{result.summary}</p>
                {result.aiAgent && (
                  <section className="audit-ai-report">
                    <div className="audit-ai-report-head">
                      <div><span className="audit-kicker">Assigned AI agent</span><h2>{result.aiAgent.name || "AUTONOMIQ Website QA Agent"}</h2></div>
                      <div className="audit-ai-status-group"><span className={"audit-ai-status " + (result.aiAgent.status === "active" ? "active" : "fallback")}>Agent {result.aiAgent.status || "fallback"}</span>{result.aiAnalysis?.status ? <span className={"audit-ai-status " + (result.aiAnalysis.status === "passed" ? "active" : "fallback")}>{result.aiAnalysis.status.replaceAll("_"," ")}</span> : null}</div>
                    </div>
                    <p className="audit-ai-model">{result.aiAgent.provider && result.aiAgent.model ? "Model: " + result.aiAgent.provider + " / " + result.aiAgent.model : "Deterministic browser safety checks remain active when an AI provider is unavailable."}</p>
                    {result.aiAnalysis ? (
                      <>
                        <p className="audit-ai-summary">{result.aiAnalysis.executiveSummary}</p>
                        {!!result.aiAnalysis.rootCauses?.length && <div className="audit-ai-section"><h3>What caused the problems</h3>{result.aiAnalysis.rootCauses.map((item,index) => <article key={"root-"+index}><strong>{String(item.issue || item.title || "Observed issue")}</strong><p>{String(item.evidence || item.impact || "")}</p></article>)}</div>}
                        {!!result.aiAnalysis.priorityActions?.length && <div className="audit-ai-section"><h3>Recommended repair plan</h3>{result.aiAnalysis.priorityActions.map((item,index) => <article key={"fix-"+index}><strong>{String(item.priority || "NEXT")} · {String(item.title || "Recommended action")}</strong><p>{String(item.why || "")}</p>{Array.isArray(item.steps) && <ol>{item.steps.map((step,stepIndex) => <li key={stepIndex}>{String(step)}</li>)}</ol>}{item.expectedResult ? <small>Expected result: {String(item.expectedResult)}</small> : null}</article>)}</div>}
                        {!!result.aiAnalysis.verifiedBehavior?.length && <div className="audit-ai-section"><h3>Verified behavior</h3><ul>{result.aiAnalysis.verifiedBehavior.map((item,index) => <li key={index}>{item}</li>)}</ul></div>}
                        {!!result.aiAnalysis.blockedOrSkipped?.length && <div className="audit-ai-section"><h3>Not tested / requires confirmation</h3><ul>{result.aiAnalysis.blockedOrSkipped.map((item,index) => <li key={index}>{item}</li>)}</ul></div>}
                        {!!result.aiAnalysis.nextSteps?.length && <div className="audit-ai-section"><h3>Next steps</h3><ol>{result.aiAnalysis.nextSteps.map((item,index) => <li key={index}>{item}</li>)}</ol></div>}
                      </>
                    ) : <p className="audit-muted">The AI model was unavailable for this run. Browser actions and deterministic findings are still reported, but no AI conclusion is claimed.</p>}
                  </section>
                )}
                <p className="audit-muted">The PDFs include every captured per-page desktop, tablet and mobile screenshot, desktop interaction evidence, the target website user guide, device results, timings, the AI agent explanation and prioritized fixes.</p>
                {Object.entries(result.screenshotUrls || {}).length > 0 && (
                  <section className="audit-evidence-gallery">
                    <div className="audit-evidence-heading"><h2>Captured website images</h2><span>{Object.entries(result.screenshotUrls || {}).length} screenshots</span></div>
                    <p className="audit-muted">Real Chromium screenshots from each discovered page, visible section and device profile. Open any image to inspect it at full size.</p>
                    <div className="audit-evidence-grid">
                      {Object.entries(result.screenshotUrls || {}).sort(([a],[b]) => {
                        const rank = (name: string) => name.startsWith("interaction-") ? 3 : /mobile|phone/i.test(name) ? 2 : /tablet/i.test(name) ? 1 : /desktop|^section-|^page-/i.test(name) ? 0 : 4;
                        return rank(a) - rank(b) || a.localeCompare(b);
                      }).map(([name,url]) => (
                        <a className="audit-evidence-item" key={name} href={url} target="_blank" rel="noreferrer">
                          <img src={url} alt={"Website audit screenshot: " + name.replace(/[-_]/g," ")} loading="lazy"/>
                          <span>{name.replace(/[-_]/g," ").replace(/\.png$/i,"")}</span>
                        </a>
                      ))}
                    </div>
                  </section>
                )}
                {isFullBrowserAudit && result.pages.some(page => page.guide?.headings?.length || page.guide?.navigation?.length || page.guide?.controls?.length || page.guide?.forms?.length) && (
                  <section className="audit-usage-guide">
                    <h2 style={{marginTop:24}}>How to use each website section</h2>
                    <p className="audit-muted">This guide is generated from headings, navigation, visible controls and form labels actually observed by Chromium. It describes the site structure without inventing actions or submitting forms.</p>
                    {result.pages.map(page => {
                      const guide = page.guide;
                      if (!guide || !(guide.headings?.length || guide.navigation?.length || guide.controls?.length || guide.forms?.length)) return null;
                      return <article className="audit-finding" key={"guide-" + page.url}>
                        <div className="audit-finding-top"><strong>{page.title || shortUrl(page.url)}</strong><span className="audit-status">{shortUrl(page.url)}</span></div>
                        {guide.headings?.length ? <p><b>Sections:</b> {guide.headings.join(" · ")}</p> : null}
                        {guide.navigation?.length ? <div className="audit-guide-list"><b>Navigation</b>{guide.navigation.slice(0,16).map((item,index)=><a key={index} href={item.href} target="_blank" rel="noreferrer">{item.label || "Open page"} <small>{shortUrl(item.href)}</small></a>)}</div> : null}
                        {guide.controls?.length ? <div className="audit-guide-list"><b>Visible controls</b><p>{guide.controls.slice(0,24).map(item => item.label).filter(Boolean).join(" · ")}</p></div> : null}
                        {guide.forms?.length ? <div className="audit-guide-list"><b>Forms (not submitted)</b>{guide.forms.slice(0,8).map((form,index)=><p key={index}>Form {index+1} · {form.method || "GET"} · {(form.fields || []).map(field => field.label + (field.required ? " (required)" : "")).join(" · ")}</p>)}</div> : null}
                      </article>;
                    })}
                  </section>
                )}
                <h2 style={{marginTop:24}}>Issues to review</h2>
                {sortedFindings.length ? sortedFindings.map((finding,index) => (
                  <article className="audit-finding" key={finding.title + index}>
                    <div className="audit-finding-top"><strong>{finding.title}</strong><span className={"audit-severity " + finding.severity}>{finding.severity}</span></div>
                    <p>{finding.description}</p>
                    {finding.evidence && <p><b>Evidence:</b> {finding.evidence}</p>}
                    {finding.recommendation && <small>Suggested correction: {finding.recommendation}</small>}
                  </article>
                )) : <div className="audit-empty"><CheckCircle2 size={22}/><br/>No issues were detected in the checks that ran.</div>}
                <h2 style={{marginTop:24}}>Page-by-page navigation and rendering timings</h2>
                {result.pages.map(page => (
                  <article className="audit-finding audit-page-result" key={page.url}>
                    <div className="audit-finding-top"><strong>{page.title || shortUrl(page.url)}</strong><span className="audit-status">HTTP {page.httpStatus ?? "—"}</span></div>
                    <p>{shortUrl(page.url)}</p>
                    {isFullBrowserAudit ? <>
                      <div className="audit-timing-grid">
                        <span><b>{page.metrics.ttfbMs ?? "—"} ms</b><small>Server response (TTFB)</small></span>
                        <span><b>{page.metrics.domContentLoadedMs ?? "—"} ms</b><small>DOM ready</small></span>
                        <span><b>{page.metrics.fcpMs ?? "—"} ms</b><small>First contentful paint</small></span>
                        <span><b>{page.metrics.lcpMs ?? "—"} ms</b><small>Largest contentful paint</small></span>
                        <span><b>{page.metrics.loadMs ?? "—"} ms</b><small>Full page load</small></span>
                        <span><b>{page.metrics.elapsedMs ?? "—"} ms</b><small>Browser navigation</small></span>
                      </div>
                      <small>{page.interactions?.tested ?? 0} safe controls tested · {page.interactions?.skipped ?? 0} protected controls skipped · {page.interactions?.failures ?? 0} interaction failures · {page.metrics.resourceCount ?? 0} resources</small>
                      {page.responsiveChecks?.length ? <div className="audit-page-responsive">{page.responsiveChecks.map((check,index)=><span key={index}><b>{check.device} {check.width}px</b><small>{check.error ? "Check failed" : check.metrics?.horizontalOverflow ? "Overflow" : "Fits"} · {check.metrics?.loadMs ?? "—"} ms load</small></span>)}</div> : null}
                      {page.interactions?.details?.length ? <details className="audit-interaction-details"><summary>View interaction evidence ({page.interactions.details.length})</summary>{page.interactions.details.map((item,index)=><div key={index}><span>{item.label || "Unnamed control"}</span><b className={"audit-action-" + item.status}>{item.status}</b><small>Click {item.clickMs ?? 0} ms · settle {item.settleMs ?? 0} ms · total {item.durationMs ?? 0} ms · {item.viewport || "default viewport"} {item.reason ? "· "+item.reason : ""}</small></div>)}</details> : null}
                    </> : <small>Legacy HTTP response time {page.metrics.responseMs ?? "—"} ms · HTML size {page.metrics.htmlBytes ?? "—"} bytes</small>}
                  </article>
                ))}
                <div className="audit-footer">The crawler visits every discovered same-origin page. Safe tabs, accordions, menus and non-destructive controls are clicked. Form validation is inspected without sending messages, placing orders, changing accounts or deleting data. Protected actions are explicitly reported as skipped, not passed.</div>
              </div>
            )}
          </section>

          <aside className="audit-card">
            <div className="audit-progress-row"><h2><Clock3 size={16} style={{verticalAlign:"-3px",marginRight:7}}/>Recent audits</h2><div className="audit-history-actions"><button className="audit-button secondary" onClick={() => refresh().catch(err => setError(err.message))} title="Refresh history"><RefreshCw size={14}/></button>{jobs.length > 5 && <button type="button" className="audit-button secondary audit-history-toggle" onClick={() => setShowAllAudits(value => !value)}>{showAllAudits ? <><ChevronUp size={13}/> Latest 5</> : <><ChevronDown size={13}/> View all ({jobs.length})</>}</button>}</div></div>
            <div className="audit-history">
              {loading ? <div className="audit-empty"><Loader2 size={17}/> Loading audit history…</div> :
                jobs.length ? visibleAudits.map(job => (
                  <div key={job.id} className="audit-history-row">
                    <button className={"audit-history-item " + (job.id === activeId ? "active" : "")} onClick={() => { setActiveId(job.id); setPreviewUrl(job.target_url); setPreviewInput(job.target_url); }}>
                      <strong>{shortUrl(job.target_url)}</strong>
                      <small>{formatDate(job.created_at)} · <span className="audit-status"><i className={"audit-dot " + job.status}/>{job.status}</span>{job.result ? " · Score " + job.result.score : ""}</small>
                    </button>
                    <button type="button" className="audit-history-delete" disabled={deletingId === job.id} onClick={() => void deleteAudit(job)} aria-label={"Delete audit for " + shortUrl(job.target_url)} title="Delete audit history">
                      {deletingId === job.id ? <Loader2 size={14} className="audit-spin"/> : <Trash2 size={14}/>}
                    </button>
                  </div>
                )) : <div className="audit-empty">No audits yet. Enter a URL to run your first test.</div>}
            </div>
            <div className="audit-footer">Tests run in an isolated Playwright Chromium browser. AUTONOMIQ captures actual page screenshots, safe click results, JavaScript and network diagnostics, responsive viewport measurements and a PDF evidence report. Form submissions, purchases, messages, account changes and destructive actions are never triggered.</div>
          </aside>
        </div>

        <section className="audit-preview-card">
          <div className="audit-preview-heading">
            <div>
              <div className="audit-kicker">Manual website preview</div>
              <h2>Inspect the website on realistic phone, tablet and desktop frames.</h2>
              <p>This embedded preview is for manual inspection. The separate AI-controlled Chromium session, live clicks and browser screenshots appear in the Live website audit panel below. Switch across {devicePresets.length} profiles from Apple, Samsung, Google, OnePlus, Xiaomi, Vivo, OPPO, Motorola, realme, Nothing, HONOR, Huawei, ASUS, Redmi, POCO, Sony, Nokia, Lenovo and Microsoft.</p>
            </div>
            <div className="audit-preview-controls">
              <form className="audit-preview-url-row" onSubmit={event => { event.preventDefault(); if (!normalizedPreviewInput) return; setPreviewUrl(normalizedPreviewInput); setPreviewInput(normalizedPreviewInput); setPreviewFrameError(false); setPreviewReloadKey(value => value + 1); }}>
                <label htmlFor="audit-preview-url">Website URL</label>
                <div><input id="audit-preview-url" className="audit-input" type="url" inputMode="url" autoComplete="url" placeholder="https://yourwebsite.com" value={previewInput} onChange={event => setPreviewInput(event.target.value)} />
                <button type="submit" className="audit-button" disabled={!normalizedPreviewInput}><Globe2 size={13}/> Load website</button></div>
              </form>
              <label htmlFor="audit-device">Device profile</label>
              <select id="audit-device" className="audit-select" value={selectedDevice} onChange={event => setSelectedDevice(event.target.value)}>
                <option value="custom">Custom · Enter your own screen size</option>
                {(["Phones","Tablets","Laptops & desktops"] as const).map(group => (
                  <optgroup key={group} label={group}>
                    {devicePresets.filter(device => device.group === group).map(device => (
                      <option key={device.id} value={device.id}>{device.maker} · {device.label} ({device.width} × {device.height})</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <span>{previewDevice.width} × {previewDevice.height} CSS pixels · true browser viewport</span>
              <div className="audit-custom-device" aria-label="Custom viewport dimensions">
                <label htmlFor="audit-custom-width">Width</label><input id="audit-custom-width" type="number" min="320" max="2560" value={customWidth} onChange={event => { setCustomWidth(Math.max(320, Math.min(2560, Number(event.target.value) || 320))); setSelectedDevice("custom"); }} />
                <label htmlFor="audit-custom-height">Height</label><input id="audit-custom-height" type="number" min="568" max="3000" value={customHeight} onChange={event => { setCustomHeight(Math.max(568, Math.min(3000, Number(event.target.value) || 568))); setSelectedDevice("custom"); }} />
              </div>
              {previewUrl && <div className="audit-preview-actions">
                <button type="button" className="audit-button secondary" onClick={() => { setPreviewFrameError(false); void reloadPreview(); }}><RefreshCw size={13}/> Reload website</button>
                <button type="button" className="audit-button secondary" onClick={() => setPreviewLandscape(value => !value)}><Activity size={13}/> {previewLandscape ? "Portrait" : "Landscape"}</button>
                <button type="button" className="audit-button secondary" onClick={togglePreviewFullscreen}>{previewFullscreen ? <Minimize2 size={13}/> : <Maximize2 size={13}/>} {previewFullscreen ? "Exit full screen" : "Full screen"}</button>
              </div>}
            </div>
          </div>
          {previewUrl ? (
            <>
              <div className="audit-preview-stage" ref={previewStageRef} style={{height: Math.ceil(frameMetrics(previewDevice).height * previewScale) + 32}}>
                <button type="button" className="audit-preview-fullscreen-toggle" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else if (previewStageRef.current?.requestFullscreen) void previewStageRef.current.requestFullscreen(); }} aria-label={previewFullscreen ? "Exit full screen preview" : "Enter full screen preview"} title={previewFullscreen ? "Exit full screen" : "Full screen"}>
                  {previewFullscreen ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}
                </button>
                <div className={"audit-device-frame audit-device-" + frameMetrics(previewDevice).kind + (previewDevice.maker === "Apple" ? " apple" : " android")} style={{width: frameMetrics(previewDevice).width, height: frameMetrics(previewDevice).height, transform: (previewFullscreen ? "scale(" : "translateX(-50%) scale(") + previewScale + ")"}}>
                  {frameMetrics(previewDevice).kind === "phone" && <><div className="audit-device-status"><span>9:41</span><span>● ︱ Wi-Fi ▰</span></div><div className="audit-device-camera"/></>}
                  {frameMetrics(previewDevice).kind === "tablet" && <div className="audit-tablet-camera"/>}
                  <div className="audit-device-screen" style={{width: previewDevice.width, height: previewDevice.height}}>
                    <iframe key={String(previewReloadKey) + ":" + safePreviewUrl} src={safePreviewUrl || "about:blank"}
                      title={"Live manual website preview — " + previewDevice.label}
                      className="audit-live-preview-frame"
                      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals allow-top-navigation-by-user-activation allow-storage-access-by-user-activation"
                      referrerPolicy="strict-origin-when-cross-origin"
                      allow="fullscreen"
                      onLoad={() => setPreviewFrameError(false)} onError={() => setPreviewFrameError(true)}/>
                    {previewFrameError && <div className="audit-preview-blocked"><Activity size={22}/><strong>This website does not allow embedded previews</strong><span>Open it in a separate tab to interact. This is controlled by the website frame-security policy.</span></div>}
                  </div>
                  {frameMetrics(previewDevice).kind === "desktop" && <div className="audit-device-stand"/>}
                </div>
              </div>
              <div className="audit-preview-foot">
                <span>Live preview: {previewDevice.maker} {previewDevice.label} · {previewDevice.width} × {previewDevice.height}</span>
                <a href={previewUrl} target="_blank" rel="noreferrer"><ExternalLink size={13}/> Open in new tab</a>
              </div>
              <p className="audit-preview-note">This is a live, interactive website—not a screenshot. The selected width and height are the actual CSS viewport. Cross-origin previews now support normal site origin behavior, forms, popups and user-initiated login redirects. Browser privacy settings may still block third-party cookies; sign in through <b>Open in new tab</b> when a session does not persist. If a site refuses embedding through its own X-Frame-Options or CSP policy, AUTONOMIQ cannot override that security rule. For best authentication compatibility, same-origin previews retain their normal storage/session context; cross-origin targets may still be subject to third-party-cookie restrictions. Never paste client passwords into AI prompts or audit notes.</p>
            </>
          ) : (
            <div className="audit-preview-empty">
              <Globe2 size={24}/>
              <strong>Start an audit to load your website preview</strong>
              <span>After entering a public URL, the page will appear here. You can switch between Apple, Samsung, Google, OnePlus, Xiaomi, Vivo, OPPO, Motorola, tablet and desktop profiles.</span>
            </div>
          )}
        </section>

        <section className="audit-what-checked">
          <div className="audit-kicker">Audit coverage</div>
          <h2><ShieldCheck size={17} style={{verticalAlign:"-3px",marginRight:8}}/>What gets checked</h2>
          <div className="audit-check-grid">
            {[
              ["HTTP availability","Response status, redirects and reachable public pages."],
              ["Page metadata","HTML title and meta description presence."],
              ["Accessibility signals","Missing image alt attributes, unlabeled form controls and unnamed buttons."],
              ["Security headers","HTTPS and selected response-header presence."],
              ["Response timing","Server response duration and downloaded HTML size."],
              ["PDF evidence","Findings, recommendations and explicit test limitations."],
            ].map(([title,description]) => <article className="audit-finding" key={title}><strong>{title}</strong><p>{description}</p></article>)}
          </div>
        </section>

      </div>
    </main>
  );
}
