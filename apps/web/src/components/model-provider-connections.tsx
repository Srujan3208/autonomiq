"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, ShieldCheck, CheckCircle2, AlertCircle, Loader2, Activity, CreditCard, Clock3, KeyRound, Cpu, RotateCcw } from "lucide-react";

type Provider = { id: string; provider: string; display_name: string; base_url: string; enabled: boolean; default_model?: string | null; configuration?: Record<string, unknown> };
type ProviderIssue = { model: string; code: string; status?: number; message: string; action: string; severity: "error" | "warning" | "info"; nextStep: "credential" | "billing" | "quota" | "model" | "retry" | "none"; occurredAt: string };
type ProviderDiagnostic = { provider: string; displayName: string; enabled: boolean; defaultModel: string | null; credentialConfigured: boolean; credentialValidated: boolean; status: "healthy" | "degraded" | "down" | "not_configured" | "unknown"; consecutiveFailures: number; lastCheckedAt: string | null; latencyMs: number | null; cooldownUntil: string | null; issue: ProviderIssue | null };

const catalog = [
  { id: "openrouter", name: "OpenRouter", hint: "One API for a broad model catalogue" },
  { id: "groq", name: "Groq", hint: "Fast inference for supported open models" },
  { id: "gemini", name: "Google Gemini", hint: "Gemini models and Google AI API" },
  { id: "nvidia", name: "NVIDIA NIM", hint: "NVIDIA-hosted inference endpoints" },
  { id: "coarena", name: "Coarena", hint: "Coarena model endpoint (if enabled on your account)" },
  { id: "openai", name: "OpenAI", hint: "Connect your own OpenAI API key" },
  { id: "xai", name: "xAI", hint: "Connect your own xAI API key" },
  { id: "deepseek", name: "DeepSeek", hint: "Connect your own DeepSeek API key" },
  { id: "mistral", name: "Mistral AI", hint: "Connect your own Mistral AI API key" },
  { id: "together", name: "Together AI", hint: "Connect your own Together AI API key" },
  { id: "fireworks", name: "Fireworks AI", hint: "Connect your own Fireworks AI API key" },
  { id: "cerebras", name: "Cerebras", hint: "Connect your own Cerebras API key" },
  { id: "sambanova", name: "SambaNova", hint: "Connect your own SambaNova API key" },
  { id: "cohere", name: "Cohere", hint: "Connect your own Cohere API key" },
  { id: "deepinfra", name: "DeepInfra", hint: "Connect your own DeepInfra API key" },
  { id: "qwen", name: "Qwen / DashScope", hint: "Connect your own Qwen / DashScope API key" },
  { id: "moonshot", name: "Moonshot AI", hint: "Connect your own Moonshot AI API key" },
  { id: "brave", name: "Brave Image Search", hint: "Search the web for images with source attribution" },
];

const keyGuides:Record<string,{label:string;url:string;source:string}>={
 openrouter:{label:"OpenRouter API key",url:"https://openrouter.ai/settings/keys",source:"OpenRouter dashboard"},
 groq:{label:"Groq API key",url:"https://console.groq.com/keys",source:"Groq Console"},
 gemini:{label:"Google AI Studio API key",url:"https://aistudio.google.com/app/apikey",source:"Google AI Studio"},
 nvidia:{label:"NVIDIA NIM API key",url:"https://build.nvidia.com/settings/api-keys",source:"NVIDIA Build"},
 coarena:{label:"Coarena API key",url:"https://coarena.ai/developers",source:"Coarena developer portal"},
 openai:{label:"OpenAI API key",url:"https://platform.openai.com/api-keys",source:"OpenAI Platform"},
 xai:{label:"xAI API key",url:"https://console.x.ai/",source:"xAI Console"},
 deepseek:{label:"DeepSeek API key",url:"https://platform.deepseek.com/api_keys",source:"DeepSeek Platform"},
 mistral:{label:"Mistral API key",url:"https://console.mistral.ai/api-keys/",source:"Mistral Console"},
 together:{label:"Together AI API key",url:"https://api.together.ai/settings/api-keys",source:"Together AI dashboard"},
 fireworks:{label:"Fireworks API key",url:"https://fireworks.ai/account/api-keys",source:"Fireworks dashboard"},
 cerebras:{label:"Cerebras API key",url:"https://cloud.cerebras.ai/",source:"Cerebras Cloud"},
 sambanova:{label:"SambaNova API key",url:"https://cloud.sambanova.ai/apis",source:"SambaNova Cloud"},
 cohere:{label:"Cohere API key",url:"https://dashboard.cohere.com/api-keys",source:"Cohere dashboard"},
 deepinfra:{label:"DeepInfra API key",url:"https://deepinfra.com/dash/api_keys",source:"DeepInfra dashboard"},
 qwen:{label:"Qwen / DashScope API key",url:"https://bailian.console.aliyun.com/",source:"Alibaba Cloud Model Studio"},
 moonshot:{label:"Moonshot API key",url:"https://platform.moonshot.ai/console/api-keys",source:"Moonshot platform"}
};

const providerMarks:Record<string,{label:string;color:string;background:string}>={
 openrouter:{label:"OR",color:"#fff",background:"#5146d8"},groq:{label:"G",color:"#fff",background:"#ef5b35"},gemini:{label:"✦",color:"#fff",background:"#4285f4"},nvidia:{label:"N",color:"#101820",background:"#76b900"},coarena:{label:"C",color:"#fff",background:"#b7791f"},openai:{label:"AI",color:"#fff",background:"#147d64"},xai:{label:"𝕏",color:"#fff",background:"#171717"},deepseek:{label:"DS",color:"#fff",background:"#2468d8"},mistral:{label:"M",color:"#1b1b1b",background:"#f59e0b"},together:{label:"T",color:"#fff",background:"#d97706"},fireworks:{label:"FW",color:"#fff",background:"#ea580c"},cerebras:{label:"C",color:"#fff",background:"#2563eb"},sambanova:{label:"SN",color:"#fff",background:"#6d28d9"},cohere:{label:"co",color:"#fff",background:"#315a4a"},deepinfra:{label:"DI",color:"#fff",background:"#4f46e5"},qwen:{label:"Q",color:"#fff",background:"#7c3aed"},moonshot:{label:"K",color:"#fff",background:"#1d4ed8"},brave:{label:"B",color:"#fff",background:"#fb542b"}
};
export default function ModelProviderConnections() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [diagnostics, setDiagnostics] = useState<ProviderDiagnostic[]>([]);
  const [missingIntegrations, setMissingIntegrations] = useState<{ provider: string; displayName: string; requiredCredential: string; status: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState("openrouter");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [coarenaConsent, setCoarenaConsent] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/providers", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load model providers");
      setProviders(Array.isArray(data.providers) ? data.providers : []);
      setDiagnostics(Array.isArray(data.diagnostics) ? data.diagnostics : []);
      setMissingIntegrations(Array.isArray(data.missingIntegrations) ? data.missingIntegrations : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load model providers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function connect() {
    if (!apiKey.trim()) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: selected, apiKey: apiKey.trim(), coarenaConsent: selected === "coarena" && coarenaConsent }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Provider verification failed");
      setApiKey("");
      setCoarenaConsent(false);
      setMessage(data.validated
        ? `${catalog.find(p => p.id === selected)?.name || selected} key verified and stored in Supabase Vault. Model catalogue discovery started.`
        : "Provider credential saved.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Provider connection failed");
    } finally {
      setSaving(false);
    }
  }


  const statusLabel: Record<ProviderDiagnostic["status"], string> = {
    healthy: "Healthy", degraded: "Needs attention", down: "Unavailable",
    not_configured: "Not configured", unknown: "Awaiting first test",
  };
  const issueIcon = (step: ProviderIssue["nextStep"]) => {
    if (step === "credential") return <KeyRound size={15}/>;
    if (step === "billing") return <CreditCard size={15}/>;
    if (step === "quota") return <Clock3 size={15}/>;
    if (step === "model") return <Cpu size={15}/>;
    if (step === "retry") return <RotateCcw size={15}/>;
    return <Activity size={15}/>;
  };
  const issueTitle = (issue: ProviderIssue) => ({
    CREDENTIAL_MISSING: "Credential missing",
    INVALID_CREDENTIAL: "API key rejected",
    CREDITS_REQUIRED: "Insufficient provider credits",
    QUOTA_EXCEEDED: "Provider quota exceeded",
    RATE_LIMITED: "Rate limit reached",
    MODEL_UNAVAILABLE: "Model unavailable",
    PROVIDER_MAINTENANCE: "Provider maintenance",
    PROVIDER_TIMEOUT: "Provider timeout",
  } as Record<string, string>)[issue.code] || issue.code.replaceAll("_", " ");

  return <section className="workspace-connections" style={{ marginTop: 24 }}>
    <div className="workspace-connections-head">
      <div><span className="integrations-kicker">AI MODEL ACCESS</span><h3>Connect your own AI API keys</h3></div>
      <span className="connection-count">{providers.filter(p => p.enabled).length} configured</span>
    </div>
    <p style={{ color: "var(--text-muted, #9aa4b2)", margin: "8px 0 16px", fontSize: 13 }}>
      Bring your own provider keys. AUTONOMIQ validates the key, discovers available models and stores the secret in Supabase Vault. Keys are never sent back to this page.
    </p>
    {message && <p role="status" className="integrations-alert success"><CheckCircle2 size={16}/>{message}</p>}
    {error && <p role="alert" className="integrations-alert error"><AlertCircle size={16}/>{error}</p>}
    <div style={{ border: "1px solid var(--border, rgba(255,255,255,.12))", borderRadius: 14, padding: 16, marginBottom: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div><span className="integrations-kicker">LIVE PROVIDER DIAGNOSTICS</span><h3 style={{ margin: "6px 0 0" }}>What needs fixing?</h3><p style={{ fontSize: 12, margin: "5px 0 0", color: "var(--text-muted, #9aa4b2)" }}>Separates API-key problems from credits, quotas, model availability and provider outages.</p></div>
        <button type="button" className="integration-connect" onClick={() => void load()} disabled={loading}>{loading ? <Loader2 size={14} className="spin"/> : <RefreshCw size={14}/>} Run diagnostics</button>
      </div>
      {loading && <p style={{ fontSize: 12, marginTop: 12 }}>Checking provider configuration and recent routing failures…</p>}
      {!loading && diagnostics.length === 0 && missingIntegrations.length === 0 && <p style={{ fontSize: 12, marginTop: 12 }}>No AI provider is connected yet. Select a provider below to see the exact API key name and setup page.</p>}
      {!loading && missingIntegrations.map(item => <div key={item.provider} style={{ marginTop: 12, border: "1px solid rgba(245,158,11,.35)", borderRadius: 10, padding: 12 }}>
        <b>{item.displayName} · Not configured</b><p style={{ margin: "5px 0", fontSize: 12 }}>Required credential: <b>{item.requiredCredential}</b>. Select {item.displayName} below to enter its API key.</p>
        <button type="button" className="integration-connect" onClick={() => { setSelected(item.provider); setError(""); setMessage(""); document.getElementById("model-provider-key")?.focus(); }}>Configure {item.displayName}</button>
      </div>)}
      {diagnostics.map(item => <div key={item.provider} style={{ marginTop: 12, border: "1px solid var(--border, rgba(255,255,255,.12))", borderRadius: 10, padding: 13 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 9 }}><span className="model-provider-mark" style={{ background: providerMarks[item.provider]?.background || "#475569", color: providerMarks[item.provider]?.color || "#fff" }}>{providerMarks[item.provider]?.label || item.displayName.slice(0,2)}</span><div><b>{item.displayName}</b><div style={{ fontSize: 11, color: "var(--text-muted, #9aa4b2)" }}>{item.defaultModel ? "Default model: " + item.defaultModel : "Model selected automatically from catalogue"}</div></div></div>
          <span className={"integration-status " + (item.status === "healthy" ? "connected" : "")}><i/>{statusLabel[item.status]}</span>
        </div>
        <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap", fontSize: 11, color: "var(--text-muted, #9aa4b2)" }}><span>{item.credentialConfigured ? "Credential saved in Vault" : "No saved API credential"}</span><span>·</span><span>{item.credentialValidated ? "Key passed initial validation" : "Key not validated"}</span>{item.latencyMs !== null && <><span>·</span><span>Last latency: {item.latencyMs} ms</span></>}</div>
        {item.issue && <div style={{ marginTop: 12, border: "1px solid " + (item.issue.severity === "error" ? "rgba(248,113,113,.38)" : "rgba(245,158,11,.35)"), background: item.issue.severity === "error" ? "rgba(248,113,113,.06)" : "rgba(245,158,11,.06)", borderRadius: 9, padding: 11 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, fontWeight: 700 }}>{issueIcon(item.issue.nextStep)}{issueTitle(item.issue)}{item.issue.status && <span style={{ opacity: .7 }}>· HTTP {item.issue.status}</span>}</div>
          <p style={{ fontSize: 12, margin: "7px 0" }}><b>Required model:</b> {item.issue.model}</p>
          <p style={{ fontSize: 12, margin: "5px 0" }}>{item.issue.message}</p>
          <p style={{ fontSize: 12, margin: "5px 0" }}><b>Action:</b> {item.issue.action}</p>
          {item.issue.nextStep === "credential" && <button type="button" className="integration-connect" onClick={() => { setSelected(item.provider); setError(""); document.getElementById("model-provider-key")?.focus(); }}>Replace {item.displayName} API key</button>}
          {item.issue.nextStep === "billing" && <a href={keyGuides[item.provider]?.url || "#"} target="_blank" rel="noreferrer" style={{ fontSize: 12, textDecoration: "underline" }}>Open {item.displayName} dashboard to manage credits</a>}
        </div>}
      </div>)}
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10, marginBottom: 16 }}>
      {catalog.map(item => {
        const active = providers.find(p => p.provider === item.id && p.enabled);
        return <div key={item.id} style={{ border: "1px solid var(--border, rgba(255,255,255,.12))", borderRadius: 12, padding: 13, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span className="model-provider-title"><span className="model-provider-mark" style={{background:providerMarks[item.id]?.background||"#475569",color:providerMarks[item.id]?.color||"#fff"}} aria-hidden="true">{providerMarks[item.id]?.label||item.name.slice(0,2)}</span><b>{item.name}</b></span><span className={"integration-status " + (active ? "connected" : "")}><i/>{active ? "Configured" : "Not configured"}</span>
          </div>
          <p style={{ fontSize: 12, color: "var(--text-muted, #9aa4b2)", margin: "7px 0" }}>{item.hint}</p>
          {active?.default_model && <small>Default model: {active.default_model}</small>}
          {typeof active?.configuration?.catalogue_count === "number" && <small style={{ display: "block" }}>{String(active.configuration.catalogue_count)} models discovered</small>}
        </div>;
      })}
    </div>
    {selected === "coarena" && <div style={{ margin: "0 0 14px", padding: 12, border: "1px solid rgba(245,158,11,.35)", borderRadius: 10, background: "rgba(245,158,11,.07)", fontSize: 12 }}><b>Coarena data-use notice</b><p style={{ margin: "6px 0" }}>Coarena states that every prompt, reply, reasoning trace and tool call is stored and may be used in datasets licensed to third parties. It says this data cannot be withdrawn later. Never send sensitive personal data, passwords, API keys, government identifiers or another person&apos;s information without their consent. You must be 18 or older, and must accept Coarena&apos;s current terms in your Coarena account before connecting.</p><a href="https://coarena.ai/developers" target="_blank" rel="noreferrer">Review Coarena API terms and documentation</a><label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 10 }}><input type="checkbox" checked={coarenaConsent} onChange={e => setCoarenaConsent(e.target.checked)} /><span>I have reviewed the provider terms and want to connect this key.</span></label></div>}
    <div style={{ display: "grid", gridTemplateColumns: "minmax(130px, .7fr) minmax(180px, 1fr) auto", gap: 9, alignItems: "end" }}>
    {keyGuides[selected] && <p style={{ gridColumn: "1 / -1", margin: "0 0 8px", fontSize: 11, color: "var(--text-muted, #9aa4b2)" }}>Required credential: <b>{keyGuides[selected].label}</b>. Get it from <a href={keyGuides[selected].url} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>{keyGuides[selected].source}</a>. The key is stored in Supabase Vault and never returned to this page.</p>}
      <label style={{ display: "grid", gap: 6, fontSize: 12 }}>Provider
        <select value={selected} onChange={e => { setSelected(e.target.value); setCoarenaConsent(false); }} style={{ minHeight: 42, borderRadius: 9, padding: "8px 10px", background: "var(--surface, #171923)", color: "inherit", border: "1px solid var(--border, #343746)" }}>
          {catalog.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label style={{ display: "grid", gap: 6, fontSize: 12 }}>{keyGuides[selected]?.label || "API key"}
        <input id="model-provider-key" type="password" autoComplete="new-password" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder={"Paste " + (keyGuides[selected]?.label || "provider API key")} style={{ minHeight: 42, minWidth: 0, borderRadius: 9, padding: "8px 10px", background: "var(--surface, #171923)", color: "inherit", border: "1px solid var(--border, #343746)" }}/>
      </label>
      <button type="button" className="integration-connect" disabled={saving || apiKey.trim().length < 12 || (selected === "coarena" && !coarenaConsent)} onClick={() => void connect()}>{saving ? <Loader2 size={15} className="spin"/> : <Plus size={15}/>} Verify & save</button>
    </div>
    <div className="integration-security-note" style={{ marginTop: 14 }}><ShieldCheck size={18}/><div><b>Bring-your-own-key security</b><p>Provider keys are validated server-side and held in Supabase Vault. Only the provider/model metadata is returned to the browser.</p></div></div>
    {loading && <p style={{ fontSize: 12, marginTop: 10 }}><RefreshCw size={13} style={{ display: "inline" }}/> Refreshing provider status…</p>}
  </section>;
}
