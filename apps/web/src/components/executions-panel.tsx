"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, RefreshCw, ChevronRight, RotateCcw, Loader2, X, Clock3, CheckCircle2, AlertCircle } from "lucide-react";

type Run = {
  id: string;
  workflow_id: string;
  status: string;
  workflow_version: number;
  created_at: string;
  started_at?: string | null;
  finished_at?: string | null;
  error?: unknown;
  progress?: {
    percent?: number;
    completedSteps?: number;
    totalSteps?: number;
    currentStep?: string | null;
    currentStepStatus?: string | null;
    deliveryVerified?: boolean;
    deliveryState?: string;
  };
  workflows?: { name?: string | null } | null;
};
type RunDetail = { id?: string; run?: { id?: string }; [key: string]: unknown };

const filters = ["all", "succeeded", "failed", "queued", "running", "cancelled"];
const labels: Record<string, string> = {
  all: "All",
  succeeded: "Completed",
  failed: "Failed",
  queued: "Queued",
  running: "Running",
  cancelled: "Cancelled",
};

function prettyStatus(status: string) {
  return labels[status] || status.replaceAll("_", " ").replace(/\b\w/g, value => value.toUpperCase());
}
function duration(run: Run) {
  if (!run.started_at || !run.finished_at) return "—";
  const ms = Math.max(0, new Date(run.finished_at).getTime() - new Date(run.started_at).getTime());
  if (!Number.isFinite(ms)) return "—";
  if (ms < 1000) return ms + " ms";
  if (ms < 60000) return (ms / 1000).toFixed(1) + " s";
  return Math.floor(ms / 60000) + "m " + Math.round((ms % 60000) / 1000) + "s";
}

export default function ExecutionsPanel() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<RunDetail | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/runs?limit=100", { cache: "no-store", signal: AbortSignal.timeout(15000) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not load executions.");
      setRuns(Array.isArray(data.runs) ? data.runs : []);
    } catch (cause) {
      setError(cause instanceof DOMException && cause.name === "TimeoutError" ? "Execution history timed out after 15 seconds. Check your connection and retry." : cause instanceof Error ? cause.message : "Could not load executions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Refresh active runs while the Activity panel is mounted. Percentages are calculated
  // by the workspace-scoped run-detail RPC from actual graph nodes and persisted step states.
  useEffect(() => {
    const hasActiveRuns = runs.some(run => run.status === "queued" || run.status === "running");
    if (!hasActiveRuns) return;
    const timer = window.setInterval(() => { void load(); }, 2000);
    return () => window.clearInterval(timer);
  }, [runs, load]);

  const [runProgress, setRunProgress] = useState<Record<string, Run["progress"]>>({});
  useEffect(() => {
    let cancelled = false;
    const active = runs.filter(run => run.status === "queued" || run.status === "running");
    if (!active.length) return;
    const refreshProgress = async () => {
      const entries = await Promise.all(active.map(async run => {
        try {
          const response = await fetch("/api/runs/" + encodeURIComponent(run.id), {
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok) return null;
          const data = await response.json().catch(() => ({}));
          const detail = data?.detail;
          const progress = detail?.progress || {};
          const steps = Array.isArray(detail?.steps) ? detail.steps as {node_id?:string;status?:string;started_at?:string|null}[] : [];
          const completedFromSteps = steps.filter(step=>step.status==="succeeded"||step.status==="skipped").length;
          const failedStep = steps.find(step=>step.status==="failed");
          const runningStep = steps.filter(step=>step.status==="running").sort((a,b)=>String(b.started_at||"").localeCompare(String(a.started_at||"")))[0];
          const completedSteps = Math.max(Number(progress.completedSteps)||0,completedFromSteps);
          const totalSteps = Math.max(Number(progress.totalSteps)||0,steps.length);
          const calculatedPercent = totalSteps>0 ? Math.round(completedSteps/totalSteps*100) : Number(progress.percent)||0;
          return [run.id, {
            ...progress,
            percent:Math.max(0,Math.min(99,calculatedPercent)),
            completedSteps,totalSteps,
            currentStep:String(runningStep?.node_id||failedStep?.node_id||progress.currentStep||"Processing"),
            deliveryState:failedStep ? "failed" : String(progress.deliveryState||run.status)
          }] as const;
        } catch {
          return null;
        }
      }));
      if (cancelled) return;
      setRunProgress(previous => {
        const next = { ...previous };
        for (const entry of entries) if (entry) next[entry[0]] = entry[1];
        return next;
      });
    };
    void refreshProgress();
    const timer = window.setInterval(() => { void refreshProgress(); }, 2000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [runs]);

  const visible = useMemo(
    () => runs.filter(run => filter === "all" || run.status.toLowerCase() === filter),
    [runs, filter]
  );

  async function inspect(id: string) {
    setBusy(id);
    setError("");
    try {
      const response = await fetch("/api/runs/" + encodeURIComponent(id), { cache: "no-store", signal: AbortSignal.timeout(15000) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not load execution details.");
      setSelected(data.detail);
    } catch (cause) {
      setError(cause instanceof DOMException && cause.name === "TimeoutError" ? "Execution details timed out after 15 seconds. Retry the request." : cause instanceof Error ? cause.message : "Could not inspect execution.");
    } finally {
      setBusy("");
    }
  }

  async function retry(id: string) {
    if (!window.confirm("Queue this workflow run again? External actions may run again.")) return;
    setBusy(id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/runs/" + encodeURIComponent(id), { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Retry was rejected.");
      setNotice("Retry queued. The new execution will appear in the history shortly.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Retry failed.");
    } finally {
      setBusy("");
    }
  }

  const counts = useMemo(() => ({
    total: runs.length,
    completed: runs.filter(run => run.status === "succeeded" || run.status === "completed").length,
    failed: runs.filter(run => run.status === "failed").length,
    active: runs.filter(run => run.status === "queued" || run.status === "running").length,
  }), [runs]);

  return (
    <section className="executions-panel">
      <div className="executions-heading">
        <div>
          <span className="executions-kicker"><Activity size={13}/> WORKSPACE ACTIVITY</span>
          <h2>Recent executions</h2>
          <p>Live workflow runs, step logs, checkpoints and safe retry controls.</p>
        </div>
        <button type="button" className="executions-refresh" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 size={14} className="executions-spin"/> : <RefreshCw size={14}/>}
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      <div className="executions-stats">
        <div><small>Total runs</small><b>{counts.total}</b></div>
        <div><small>Completed</small><b className="is-success">{counts.completed}</b></div>
        <div><small>Failed</small><b className="is-failed">{counts.failed}</b></div>
        <div><small>Queued / running</small><b>{counts.active}</b></div>
      </div>

      {error && <div className="executions-alert is-error" role="alert"><AlertCircle size={15}/><span>{error}</span><button type="button" onClick={() => void load()}>Try again</button></div>}
      {notice && <div className="executions-alert is-success" role="status"><CheckCircle2 size={15}/>{notice}</div>}

      <div className="executions-toolbar">
        <div className="executions-filters" role="group" aria-label="Filter executions">
          {filters.map(value => (
            <button type="button" key={value} aria-pressed={filter === value}
              className={filter === value ? "is-active" : ""}
              onClick={() => setFilter(value)}>{labels[value]}</button>
          ))}
        </div>
        <span className="executions-result-count">{visible.length} shown</span>
      </div>

      <div className="executions-list">
        {loading ? (
          <div className="executions-state"><Loader2 size={22} className="executions-spin"/><b>Loading execution history…</b><span>Retrieving runs from your workspace.</span></div>
        ) : visible.length === 0 ? (
          <div className="executions-state"><Activity size={25}/><b>{runs.length ? "No runs in this filter" : "No executions yet"}</b><span>{runs.length ? "Choose another status to see more runs." : "Run a saved workflow to see its execution history here."}</span></div>
        ) : visible.map(run => {
          const progress = run.progress || runProgress[run.id];
          const percent = run.status === "succeeded" ? 100 : Math.max(0, Math.min(100, Number(progress?.percent || 0)));
          const stepLabel = progress?.currentStep ? String(progress.currentStep).replaceAll("_", " ") : "";
          const deliveryLabel = progress?.deliveryVerified
            ? "Email sent and verified"
            : progress?.deliveryState === "sending"
              ? "Sending email…"
              : progress?.deliveryState === "failed" || run.status === "failed"
                ? "Email not sent"
                : run.status === "queued"
                  ? "Waiting for worker"
                  : stepLabel ? "Working: " + stepLabel : "Processing";
          return (
          <article className="execution-row" key={run.id}>
            <div className="execution-main">
              <span className={"execution-status-dot status-" + run.status}/>
              <div className="execution-copy">
                <b>{run.workflows?.name || "Workflow run"}</b>
                <small>{run.id}</small>
                <span><Clock3 size={12}/>{new Date(run.created_at).toLocaleString()} · Version {run.workflow_version}</span>
                {(run.status === "queued" || run.status === "running") && (
                  <div className="execution-progress">
                    <div className="execution-progress-label"><b>{percent}% complete</b><span>{progress?.completedSteps ?? 0}/{progress?.totalSteps ?? "—"} steps</span></div>
                    <div className="execution-progress-track" role="progressbar" aria-label="Workflow progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                      <i style={{ width: percent + "%" }}/>
                    </div>
                    <small className="execution-progress-stage">{deliveryLabel}</small>
                  </div>
                )}
                {run.status === "succeeded" && <small className="execution-delivery-ok">✓ {progress?.deliveryVerified ? "Email sent and verified" : "Workflow completed"}</small>}
                {run.status === "failed" && <small className="execution-delivery-failed">✕ {deliveryLabel}</small>}
              </div>
            </div>
            <div className="execution-meta">
              <span className={"execution-status status-" + run.status}>{prettyStatus(run.status)}</span>
              <small>{duration(run)}</small>
            </div>
            <div className="execution-actions">
              <button type="button" className="execution-details" disabled={!!busy} onClick={() => void inspect(run.id)}>
                {busy === run.id ? <Loader2 size={13} className="executions-spin"/> : <ChevronRight size={14}/>} Details
              </button>
              {run.status === "failed" && <button type="button" className="execution-retry" disabled={!!busy} onClick={() => void retry(run.id)}><RotateCcw size={13}/> Retry</button>}
            </div>
          </article>
          );
        })}
      </div>

      {selected && <div className="execution-modal-backdrop" role="presentation" onClick={() => setSelected(null)}>
        <section className="execution-modal" role="dialog" aria-modal="true" aria-label="Execution details" onClick={event => event.stopPropagation()}>
          <div className="execution-modal-head">
            <div><span>EXECUTION INSPECTOR</span><h3>Run details</h3><small>{String(selected.run?.id || selected.id || "Workflow run")}</small></div>
            <button type="button" aria-label="Close details" onClick={() => setSelected(null)}><X size={18}/></button>
          </div>
          <pre>{JSON.stringify(selected, null, 2)}</pre>
        </section>
      </div>}
    </section>
  );
}
