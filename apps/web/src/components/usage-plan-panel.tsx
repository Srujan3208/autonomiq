"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Gauge, Coins, Zap, Activity } from "lucide-react";

type Usage = {
  plan: string;
  period: { start: string; end: string };
  limits: { requests: number; tokens: number; costUsd: number; concurrentRuns: number };
  usage: { requests: number; inputTokens: number; outputTokens: number; totalTokens: number; costUsd: number };
  percentages: { requests: number; tokens: number; cost: number };
  withinLimits: boolean;
};

const number = (value: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value);
const money = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(value);

export default function UsagePlanPanel() {
  const [data, setData] = useState<Usage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/usage", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load usage");
      setData(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load usage");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const meter = (label: string, used: number, limit: number, pct: number, display: (v: number) => string) => (
    <div className="usage-meter" key={label}>
      <div className="usage-meter-heading"><span>{label}</span><b>{display(used)} <small>/ {display(limit)}</small></b></div>
      <div className="usage-meter-track"><span style={{ width: `${Math.min(100, pct)}%` }} /></div>
      <small className="usage-meter-foot">{pct}% of monthly allowance used</small>
    </div>
  );

  return <section className="usage-plan-panel">
    <div className="usage-plan-top">
      <div><span className="usage-plan-eyebrow">CURRENT SUBSCRIPTION</span><h3>{data?.plan ?? "Workspace plan"} plan</h3><p>Usage resets at the start of each calendar month.</p></div>
      <button className="button-quiet" onClick={() => void load()} disabled={loading}><RefreshCw size={14} className={loading ? "usage-spin" : ""}/> Refresh</button>
    </div>
    {error && <p className="usage-error" role="alert">{error}</p>}
    {loading && !data ? <p className="usage-loading">Loading your live workspace usage…</p> : data && <>
      <div className={`usage-status ${data.withinLimits ? "usage-status-ok" : "usage-status-warning"}`}><Gauge size={16}/>{data.withinLimits ? "Within plan limits" : "A monthly limit has been reached"}<span>{data.period.start} – {data.period.end}</span></div>
      <div className="usage-summary-grid">
        <div><span><Activity size={15}/> Requests</span><strong>{number(data.usage.requests)}</strong><small>Monthly requests</small></div>
        <div><span><Zap size={15}/> Tokens</span><strong>{number(data.usage.totalTokens)}</strong><small>{number(data.usage.inputTokens)} input · {number(data.usage.outputTokens)} output</small></div>
        <div><span><Coins size={15}/> Estimated cost</span><strong>{money(data.usage.costUsd)}</strong><small>Recorded provider cost</small></div>
      </div>
      <div className="usage-meters">
        {meter("Model requests", data.usage.requests, data.limits.requests, data.percentages.requests, number)}
        {meter("Token consumption", data.usage.totalTokens, data.limits.tokens, data.percentages.tokens, number)}
        {meter("Provider cost", data.usage.costUsd, data.limits.costUsd, data.percentages.cost, money)}
      </div>
      <div className="usage-plan-footer"><span>Concurrent workflow runs</span><b>{data.limits.concurrentRuns} maximum</b></div>
      <p className="usage-disclaimer">Usage is based on metered events received by AUTONOMIQ. Provider charges may differ from estimates.</p>
    </>}
  </section>;
}
