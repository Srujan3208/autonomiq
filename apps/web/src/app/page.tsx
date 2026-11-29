"use client";

import { useMemo, useState } from "react";
import { Activity, ArrowDown, ArrowRight, Bot, Boxes, Check, ChevronDown, CircleHelp, Clock3, Command, Cpu, GitBranch, LayoutGrid, Menu, MoreHorizontal, Play, Plus, Search, Settings2, ShieldCheck, Sparkles, Webhook, Workflow, Zap } from "lucide-react";

type Step = { id: string; title: string; detail: string; icon: typeof Zap; tone: string; status: string };
const initialSteps: Step[] = [
  { id: "trigger", title: "New form submission", detail: "Webhook · POST /intake", icon: Webhook, tone: "mint", status: "Trigger" },
  { id: "agent", title: "Qualify incoming lead", detail: "AI Agent · Gemini Flash", icon: Bot, tone: "indigo", status: "AI step" },
  { id: "condition", title: "Lead score above 70?", detail: "Condition · score ≥ 70", icon: GitBranch, tone: "amber", status: "Logic" },
  { id: "action", title: "Create CRM contact", detail: "HTTP Request · POST", icon: Boxes, tone: "blue", status: "Action" },
];

export default function Home() {
  const [active, setActive] = useState("workflows");
  const [steps, setSteps] = useState(initialSteps);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("All systems operational");
  const [search, setSearch] = useState("");
  const visibleSteps = useMemo(() => steps.filter(s => (s.title + s.detail).toLowerCase().includes(search.toLowerCase())), [steps, search]);
  const run = () => { setRunning(true); setNotice("Demo run queued · connect the API to execute workflows"); window.setTimeout(() => setRunning(false), 1200); };
  const addStep = () => { const id = String(Date.now()); setSteps(s => [...s, { id, title: "New workflow step", detail: "Configure this step", icon: Sparkles, tone: "indigo", status: "Draft" }]); setNotice("New draft step added to this canvas"); };

  return <main className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Workflow size={21}/></div><div><strong>AUTONOMIQ</strong><span>WORKFLOW STUDIO</span></div><button className="icon-button mobile-menu" aria-label="Menu"><Menu size={18}/></button></div>
      <button className="workspace-switch"><div className="workspace-avatar">A</div><span><b>Acme workspace</b><small>Free plan</small></span><ChevronDown size={15}/></button>
      <div className="nav-label">WORKSPACE</div>
      <nav className="nav-list">
        {[["workflows",Workflow,"Workflows"],["agents",Bot,"AI Agents"],["integrations",Boxes,"Integrations"],["executions",Activity,"Executions"]].map(([id,Icon,label]: any) => <button key={id} className={active===id?"nav-item active":"nav-item"} onClick={()=>{setActive(id);setNotice(label+" view selected");}}><Icon size={17}/><span>{label}</span>{id==="executions"&&<i className="nav-count">3</i>}</button>)}
      </nav>
      <div className="nav-label second">MANAGE</div>
      <nav className="nav-list"><button className="nav-item" onClick={()=>setNotice("Templates are coming soon")}><LayoutGrid size={17}/><span>Templates</span></button><button className="nav-item" onClick={()=>setNotice("Settings are coming soon")}><Settings2 size={17}/><span>Settings</span></button></nav>
      <div className="sidebar-bottom"><div className="usage-card"><div className="usage-top"><span>Monthly executions</span><span>12%</span></div><div className="usage-track"><i/></div><small>120 of 1,000 runs used</small><a onClick={()=>setNotice("Plan management is not connected yet")}>View usage <ArrowRight size={12}/></a></div><div className="profile"><div className="profile-avatar">S</div><span><b>Srujan</b><small>Personal workspace</small></span><MoreHorizontal size={18}/></div></div>
    </aside>

    <section className="main-area">
      <header className="topbar"><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><b>Workflows</b><span className="crumb-slash">/</span><b className="current-crumb">Lead qualification</b></div><div className="top-actions"><div className="status-pill"><i/> API disconnected</div><button className="icon-button" aria-label="Help" onClick={()=>setNotice("Documentation: see the repository docs folder")}><CircleHelp size={18}/></button><div className="top-avatar">S</div></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-dot"/> WORKFLOW BUILDER <span className="draft-tag">DRAFT</span></div><h1>Lead qualification</h1><p>Qualify new leads automatically and route high-intent prospects to your CRM.</p></div><div className="heading-actions"><button className="secondary-button" onClick={()=>setNotice("Workflow saved locally in this demo only")}><Check size={15}/> Save draft</button><button className="run-button" onClick={run} disabled={running}><Play size={15} fill="currentColor"/>{running?"Running…":"Test workflow"}</button></div></div>
        <div className="metric-row"><div className="metric"><div className="metric-icon mint-icon"><Activity size={16}/></div><div><small>Successful runs</small><strong>1,284 <em>+12.8%</em></strong></div></div><div className="metric"><div className="metric-icon indigo-icon"><Clock3 size={16}/></div><div><small>Avg. duration</small><strong>2.4s <em>−8.2%</em></strong></div></div><div className="metric"><div className="metric-icon amber-icon"><Zap size={16}/></div><div><small>Success rate</small><strong>98.6% <em>+2.1%</em></strong></div></div><div className="metric"><div className="metric-icon violet-icon"><Cpu size={16}/></div><div><small>AI tokens used</small><strong>84.2k <span className="muted-unit">this month</span></strong></div></div></div>
        <div className="builder-toolbar"><div className="tab-group"><button className="tab active">Canvas</button><button className="tab" onClick={()=>setNotice("Execution logs will appear here after API integration")}>Execution logs</button><button className="tab" onClick={()=>setNotice("Workflow settings are coming soon")}>Settings</button></div><div className="canvas-actions"><div className="search-box"><Search size={14}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a step"/></div><button className="add-button" onClick={addStep}><Plus size={15}/> Add step</button></div></div>
        <div className="canvas"><div className="canvas-grid"/><div className="canvas-meta"><span><span className="live-dot"/> VISUAL EDITOR</span><span>4 steps <span className="meta-divider">·</span> Last edited just now</span></div><div className="flow-list">{visibleSteps.map((step,index)=>{const Icon=step.icon;return <div className="flow-item-wrap" key={step.id}><button className="flow-node" onClick={()=>setNotice("Selected: "+step.title)}><div className={"node-icon "+step.tone}><Icon size={18}/></div><div className="node-copy"><small>{step.status}</small><strong>{step.title}</strong><span>{step.detail}</span></div><MoreHorizontal className="node-more" size={18}/><span className="node-check"><Check size={12}/></span></button>{index<visibleSteps.length-1&&<div className="connector"><i/><span><ArrowDown size={13}/></span><i/></div>}</div>})}{visibleSteps.length===0&&<div className="empty-search">No workflow steps match “{search}”.</div>}<button className="canvas-add" onClick={addStep}><Plus size={15}/> Add next step</button></div><div className="canvas-zoom"><button onClick={()=>setNotice("Zoom controls are a visual placeholder")}>−</button><span>100%</span><button onClick={()=>setNotice("Zoom controls are a visual placeholder")}>+</button></div></div>
        <div className="bottom-row"><div className="info-panel"><div className="panel-icon"><ShieldCheck size={17}/></div><div><b>Secure by design</b><p>Credentials are encrypted and stored separately from workflow definitions.</p></div><ArrowRight size={15}/></div><div className="info-panel"><div className="panel-icon purple-panel"><Sparkles size={17}/></div><div><b>Make it intelligent</b><p>Add an AI agent to reason, use tools, and handle complex tasks.</p></div><ArrowRight size={15}/></div></div>
        <div className="toast-line"><span><Check size={13}/>{notice}</span><span>Autosave is not connected</span></div>
      </div>
      <footer><span>© 2026 AUTONOMIQ</span><span><span className="footer-dot"/> BUILT FOR THE NEXT ERA OF AUTOMATION</span><span>v0.1.0 · Early access</span></footer>
    </section>
  </main>;
}
