"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Bot, CheckCircle2, CircleAlert, Clock3, Code2, Database, FileText, GitBranch, KeyRound, Loader2, MessageSquare, Plus, Send, ShieldCheck, Sparkles, Workflow, Zap } from "lucide-react";

type PlanStep = { id: string; title: string; description: string; kind: string; status?: string };
type PlanResult = { title?: string; summary?: string; steps?: PlanStep[]; integrations?: { name: string; reason?: string; connected?: boolean }[]; questions?: string[]; workflow?: { nodes?: unknown[]; edges?: unknown[] }; status?: string };

const examples = [
  "When a customer submits my website form, add them to Google Sheets, send a WhatsApp welcome message and notify my sales team.",
  "Every weekday at 9 AM, collect new support tickets, classify them with AI and email me a priority summary.",
  "When a GitHub pull request is opened, run checks, summarize the changes with AI and notify our Slack channel."
];

export default function AIBuilderPage() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PlanResult | null>(null);
  const [error, setError] = useState("");
  const [conversation, setConversation] = useState<{role:"user"|"assistant";text:string}[]>([]);
  const [model, setModel] = useState("auto");
  const [phase, setPhase] = useState("Describe your automation");
  const [missing, setMissing] = useState<string[]>([]);

  const phases = useMemo(() => ["Understanding request","Planning workflow","Checking integrations","Generating workflow","Validating plan"], []);
  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const text = prompt.trim();
    if (!text || busy) return;
    setError(""); setBusy(true); setResult(null); setMissing([]);
    setConversation(old => [...old, {role:"user",text}]);
    setPrompt("");
    setPhase(phases[0]);
    try {
      const response = await fetch("/api/ai/plan", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({prompt:text, model, mode:"workflow_plan", responseFormat:"workflow_spec"})
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 404 || response.status === 405) {
          throw new Error("The AI workflow-planning endpoint is not available yet. The existing model/provider setup is preserved; this screen will connect when the planner API is implemented.");
        }
        throw new Error(data.error || data.message || "The AI planner could not complete this request.");
      }
      const plan: PlanResult = data.plan || data;
      setResult(plan);
      const absent = (plan.integrations || []).filter(x => !x.connected).map(x => x.name);
      setMissing(absent);
      setPhase("Plan ready for review");
      setConversation(old => [...old, {role:"assistant",text:plan.summary || "I created a workflow plan. Review the steps and required connections below."}]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to reach the AI planner.";
      setError(message); setPhase("Waiting for planner connection");
      setConversation(old => [...old, {role:"assistant",text:message}]);
    } finally { setBusy(false); }
  }

  return <main className="min-h-screen bg-[#05060F] text-[#F4F6FF]">
    <style jsx global>{`
      .ai-shell{max-width:1440px;margin:auto;padding:28px 34px 60px}
      .ai-card{background:linear-gradient(145deg,#101426,#0b0e1b);border:1px solid #242b43;border-radius:16px}
      .ai-muted{color:#929bb4}.ai-button{border:1px solid #3945a3;background:#283BFF;color:white;border-radius:9px;padding:10px 15px;font-size:13px;font-weight:600;display:inline-flex;align-items:center;gap:8px}
      .ai-input{width:100%;background:#080b17;border:1px solid #303a58;border-radius:12px;color:#fff;padding:16px;outline:none;resize:vertical;min-height:130px}
      .ai-input:focus{border-color:#6473ff;box-shadow:0 0 0 3px #283bff22}
      .ai-chip{border:1px solid #29324c;border-radius:999px;padding:8px 12px;color:#aeb8d1;font-size:12px;background:#0b1020;text-align:left}
      .ai-step{display:flex;gap:13px;padding:15px;border-bottom:1px solid #222a40}
      .ai-step:last-child{border-bottom:0}
      @media(max-width:700px){.ai-shell{padding:18px 14px 40px}.ai-header{align-items:flex-start;flex-direction:column}.ai-grid{grid-template-columns:1fr!important}}
    `}</style>
    <div className="ai-shell">
      <button onClick={()=>router.push("/")} className="mb-8 flex items-center gap-2 text-sm text-[#9ca7c2] hover:text-white"><ArrowLeft size={16}/> Back to workspace</button>
      <div className="ai-header mb-8 flex items-center justify-between gap-5">
        <div><div className="mb-2 flex items-center gap-2 text-xs font-bold tracking-[.18em] text-[#35FEE4]"><Sparkles size={15}/> AUTONOMIQ INTELLIGENCE</div><h1 className="text-3xl font-semibold tracking-tight">AI Automation Builder</h1><p className="ai-muted mt-2 text-sm">Describe the outcome. AI plans the workflow, identifies connections and prepares it for testing.</p></div>
        <div className="flex items-center gap-2 rounded-full border border-[#24443f] bg-[#10201f] px-3 py-2 text-xs text-[#8ce9d9]"><span className="h-2 w-2 rounded-full bg-[#35FEE4]"/> Existing workspace APIs</div>
      </div>

      <div className="ai-grid grid gap-5" style={{gridTemplateColumns:"minmax(0,1.5fr) minmax(280px,.8fr)"}}>
        <section className="ai-card p-5 md:p-6">
          <div className="mb-4 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-[#202b62] text-[#aeb8ff]"><Bot size={21}/></div><div><h2 className="font-semibold">Tell AI what you want to automate</h2><p className="ai-muted mt-1 text-xs">Use plain language. Include triggers, actions and desired outcomes.</p></div></div>
          <form onSubmit={submit}>
            <textarea className="ai-input" value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Example: When a new order is paid, update my database, send a WhatsApp confirmation, create a CRM record and notify my team..." />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-[#9ca7c2]">Model
                <select value={model} onChange={e=>setModel(e.target.value)} className="rounded-lg border border-[#303a58] bg-[#0b1020] px-3 py-2 text-xs text-white"><option value="auto">Automatic (recommended)</option><option value="reasoning">Best reasoning available</option><option value="fast">Fastest available</option></select>
              </label>
              <button className="ai-button" disabled={busy || !prompt.trim()}>{busy?<><Loader2 size={15} className="animate-spin"/> Planning…</>:<>Create workflow plan <Send size={15}/></>}</button>
            </div>
          </form>
          <div className="mt-6"><div className="mb-3 text-xs font-semibold tracking-wider text-[#7e89a6]">TRY AN EXAMPLE</div><div className="grid gap-2">{examples.map(x=><button key={x} className="ai-chip" onClick={()=>setPrompt(x)}>{x}</button>)}</div></div>
          {busy && <div className="mt-6 rounded-xl border border-[#293451] bg-[#0a1020] p-4"><div className="mb-3 flex items-center gap-2 text-sm"><Loader2 size={15} className="animate-spin text-[#35FEE4]"/> {phase}</div><div className="h-1.5 overflow-hidden rounded-full bg-[#202943]"><div className="h-full w-2/3 animate-pulse rounded-full bg-[#35FEE4]"/></div><p className="ai-muted mt-3 text-xs">AUTONOMIQ will continue through the available planning steps. It will ask for missing access only when the connected planner identifies it.</p></div>}
          {error && <div className="mt-5 flex gap-3 rounded-xl border border-[#63423a] bg-[#241714] p-4 text-sm text-[#f2c1a8]"><CircleAlert size={18} className="shrink-0"/><div><b>Planner unavailable</b><p className="mt-1 text-xs leading-5">{error}</p></div></div>}
          {result && <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-[#24534c] bg-[#0d211f] p-4"><div className="mb-1 flex items-center gap-2 text-xs font-semibold text-[#75e3d3]"><CheckCircle2 size={15}/> PLAN GENERATED</div><h3 className="font-semibold">{result.title || "Your automation plan"}</h3><p className="ai-muted mt-2 text-sm">{result.summary}</p></div>
            <div className="ai-card overflow-hidden"><div className="border-b border-[#242b43] p-4 font-semibold">Workflow steps</div>{(result.steps || []).map((s,i)=><div className="ai-step" key={s.id || i}><div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#202b62] text-xs text-[#c0c9ff]">{i+1}</div><div className="min-w-0 flex-1"><b className="text-sm">{s.title}</b><p className="ai-muted mt-1 text-xs">{s.description}</p></div><span className="text-[10px] text-[#7f8aa6]">{s.kind}</span></div>)}</div>
            {result.integrations?.length ? <div className="ai-card p-4"><h3 className="mb-3 font-semibold">Required connections</h3>{result.integrations.map(x=><div key={x.name} className="flex items-center justify-between gap-3 border-b border-[#222a40] py-3 last:border-0"><div><b className="text-sm">{x.name}</b><p className="ai-muted mt-1 text-xs">{x.reason}</p></div><span className={x.connected?"text-xs text-[#75e3d3]":"text-xs text-[#f0c27b]"}>{x.connected?"Connected":"Connection needed"}</span></div>)}</div>:null}
            {result.questions?.length ? <div className="rounded-xl border border-[#5b4a2d] bg-[#211b10] p-4"><b className="text-sm">A few details are needed</b>{result.questions.map((q,i)=><p key={i} className="mt-2 text-xs text-[#e7d3a9]">{i+1}. {q}</p>)}</div>:null}
            <div className="rounded-xl border border-[#293451] p-4 text-xs text-[#aeb8d1]"><ShieldCheck size={16} className="mb-2 text-[#35FEE4]"/> Generated plans remain drafts. Workflow persistence, credential authorization and activation require their respective backend operations and user approval.</div>
          </div>}
        </section>

        <aside className="space-y-4">
          <div className="ai-card p-5"><div className="mb-3 flex items-center gap-2"><Workflow size={18} className="text-[#35FEE4]"/><h3 className="font-semibold">AI execution process</h3></div>{["Understand request","Plan workflow","Check integrations","Generate nodes","Validate configuration","Prepare test","Request activation approval"].map((x,i)=><div className="flex items-center gap-3 py-2 text-xs text-[#aab4ce]" key={x}><span className="grid h-6 w-6 place-items-center rounded-full border border-[#303b5a] text-[10px]">{i+1}</span>{x}</div>)}</div>
          <div className="ai-card p-5"><div className="mb-3 flex items-center gap-2"><KeyRound size={18} className="text-[#f0c27b]"/><h3 className="font-semibold">Access & credentials</h3></div><p className="ai-muted text-xs leading-5">When the planner identifies a missing connection, AUTONOMIQ should request authorization through a secure credential or OAuth flow. Never paste secrets into ordinary chat.</p><div className="mt-4 flex items-start gap-2 rounded-lg border border-[#4a3b25] bg-[#20190f] p-3 text-xs text-[#e6c78d]"><ShieldCheck size={15} className="shrink-0"/> No credentials are collected by this planning screen.</div></div>
          <div className="ai-card p-5"><div className="mb-3 flex items-center gap-2"><Database size={18} className="text-[#8ebdff]"/><h3 className="font-semibold">Existing platform services</h3></div><div className="space-y-3 text-xs text-[#aab4ce]"><div className="flex items-center gap-2"><Zap size={14}/> Existing workflow APIs</div><div className="flex items-center gap-2"><Bot size={14}/> Existing model/provider setup</div><div className="flex items-center gap-2"><GitBranch size={14}/> Existing React Flow editor</div><div className="flex items-center gap-2"><ShieldCheck size={14}/> Existing secure credential API</div></div></div>
          <div className="ai-card p-5"><div className="mb-3 flex items-center gap-2"><MessageSquare size={18} className="text-[#b9a3ff]"/><h3 className="font-semibold">Conversation</h3></div>{conversation.length===0?<p className="ai-muted text-xs">Your planning conversation will appear here.</p>:conversation.map((m,i)=><div key={i} className="mb-3 rounded-lg bg-[#0a1020] p-3"><div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#7d8ab0]">{m.role==="user"?"You":"AUTONOMIQ AI"}</div><p className="whitespace-pre-wrap text-xs leading-5 text-[#d4daf0]">{m.text}</p></div>)}</div>
        </aside>
      </div>
      <p className="ai-muted mt-8 text-center text-[11px]">AUTONOMIQ AI Builder · Uses connected model and workflow services when the planning API is available.</p>
    </div>
  </main>;
}
