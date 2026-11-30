 "use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, Background, Controls, MiniMap, Handle, Position, addEdge, useEdgesState, useNodesState, type Connection, type Edge, type Node, type NodeProps, BackgroundVariant } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Activity, ArrowDownToLine, ArrowRight, Bot, Boxes, Braces, Check, ChevronDown, CircleHelp, Clock3, Code2, Command, Copy, Database, GitBranch, Globe2, LayoutGrid, MoreHorizontal, Play, Plus, Search, Settings2, ShieldCheck, Sparkles, Webhook, Workflow, Zap, X, PanelLeftClose, PanelLeftOpen, SlidersHorizontal, Trash2, Save, Bell, KeyRound, Store, BookOpen, CircleUserRound, Gauge, FileText, RefreshCw, Filter, ExternalLink, Mail, Github, Sparkle, Terminal, Timer, LockKeyhole, Palette, HelpCircle } from "lucide-react";

type FlowData = { title: string; subtitle: string; category: string; icon: string; accent: string };
type FlowNode = Node<FlowData>;
const iconMap: Record<string, typeof Zap> = { webhook: Webhook, agent: Bot, condition: GitBranch, http: Globe2, code: Code2, database: Database, transform: Braces, trigger: Zap };
function WorkflowNode({ data, selected }: NodeProps<FlowNode>) {
  const Icon = iconMap[data.icon] || Sparkles;
  return <div className={`workflow-node ${selected ? "selected" : ""} ${data.accent}`}>
    <Handle type="target" position={Position.Top} className="node-handle"/>
    <div className="workflow-node-top"><div className="workflow-node-icon"><Icon size={17}/></div><span className="node-category">{data.category}</span><span className="node-ready"><i/> Ready</span></div>
    <div className="workflow-node-title">{data.title}</div><div className="workflow-node-subtitle">{data.subtitle}</div>
    <Handle type="source" position={Position.Bottom} className="node-handle"/>
  </div>;
}
const nodeTypes = { workflow: WorkflowNode };
const starterNodes: FlowNode[] = [
  {id:"1",type:"workflow",position:{x:250,y:60},data:{title:"New form submission",subtitle:"Receive an incoming webhook",category:"TRIGGER",icon:"webhook",accent:"mint"}},
  {id:"2",type:"workflow",position:{x:250,y:245},data:{title:"Qualify incoming lead",subtitle:"Analyze intent and score lead",category:"AI AGENT",icon:"agent",accent:"violet"}},
  {id:"3",type:"workflow",position:{x:250,y:430},data:{title:"Lead score above 70?",subtitle:"Route based on qualification score",category:"CONDITION",icon:"condition",accent:"amber"}},
  {id:"4",type:"workflow",position:{x:250,y:615},data:{title:"Create CRM contact",subtitle:"Send qualified lead to your CRM",category:"INTEGRATION",icon:"http",accent:"blue"}}
];
const starterEdges: Edge[] = [{id:"e1-2",source:"1",target:"2",animated:true},{id:"e2-3",source:"2",target:"3",animated:true},{id:"e3-4",source:"3",target:"4",animated:true,label:"Yes"}];
const palette = [
  {label:"Webhook trigger",subtitle:"Start from an incoming event",icon:"webhook",category:"TRIGGER",accent:"mint"},
  {label:"AI agent",subtitle:"Reason, plan and use tools",icon:"agent",category:"AI AGENT",accent:"violet"},
  {label:"Condition",subtitle:"Branch your workflow",icon:"condition",category:"LOGIC",accent:"amber"},
  {label:"HTTP request",subtitle:"Connect any REST API",icon:"http",category:"INTEGRATION",accent:"blue"},
  {label:"Code",subtitle:"Run custom JavaScript",icon:"code",category:"DEVELOPERS",accent:"pink"},
  {label:"Database",subtitle:"Read or write records",icon:"database",category:"DATA",accent:"cyan"}
];
const navGroups: { title: string; items: [string, React.ComponentType<{ size?: number }>] [] }[] = [
  {title:"BUILD",items:[["Workflows",Workflow],["AI Agents",Bot],["Integrations",Boxes],["Executions",Activity]]},
  {title:"DISCOVER",items:[["Templates",LayoutGrid],["Credentials",KeyRound]]},
  {title:"WORKSPACE",items:[["Settings",Settings2],["Help & docs",CircleHelp]]}
];
const demoRuns = [
  {id:"RUN-1084",name:"Lead qualification",status:"Success",time:"Just now",duration:"2.4s"},
  {id:"RUN-1083",name:"Support ticket triage",status:"Success",time:"12 min ago",duration:"4.1s"},
  {id:"RUN-1082",name:"Daily report summary",status:"Failed",time:"38 min ago",duration:"1.8s"},
  {id:"RUN-1081",name:"Lead qualification",status:"Success",time:"1 hr ago",duration:"2.7s"}
];
const integrations = [
  {name:"Google Sheets",type:"Productivity",desc:"Read and update spreadsheets",icon:"G",color:"green",connected:false},
  {name:"Slack",type:"Communication",desc:"Send messages and notifications",icon:"S",color:"purple",connected:false},
  {name:"GitHub",type:"Developer tools",desc:"Manage repositories and issues",icon:"⌘",color:"gray",connected:false},
  {name:"Notion",type:"Productivity",desc:"Create pages and manage databases",icon:"N",color:"light",connected:false},
  {name:"OpenAI",type:"AI & models",desc:"Use language models in your flows",icon:"✳",color:"mint",connected:false},
  {name:"Google Gemini",type:"AI & models",desc:"Generate content and reason with AI",icon:"✦",color:"blue",connected:false}
];

export default function Home() {
  const [nodes,setNodes,onNodesChange] = useNodesState<FlowNode>(starterNodes);
  const [edges,setEdges,onEdgesChange] = useEdgesState(starterEdges);
  const [selectedNode,setSelectedNode] = useState<FlowNode|null>(null);
  const [activeView,setActiveView] = useState("Workflows");
  const [activeTab,setActiveTab] = useState("Editor");
  const [showPalette,setShowPalette] = useState(false);
  const [sidebarOpen,setSidebarOpen] = useState(true);
  const [search,setSearch] = useState("");
  const [workflowName,setWorkflowName] = useState("Lead qualification");
  const [workflowId,setWorkflowId] = useState<string|null>(null);
  const [saving,setSaving] = useState(false);
  const [runs,setRuns] = useState<any[]>([]);
  const [agents,setAgents] = useState<any[]>([]);
  const [integrationRecords,setIntegrationRecords] = useState<any[]>([]);
  const [showProviderForm,setShowProviderForm] = useState(false);
  const [providerName,setProviderName] = useState("openai");
  const [providerLabel,setProviderLabel] = useState("OpenAI");
  const [providerModel,setProviderModel] = useState("gpt-4o-mini");
  const [providerBaseUrl,setProviderBaseUrl] = useState("https://api.openai.com/v1");
  const [providerApiKey,setProviderApiKey] = useState("");
  const [versions,setVersions] = useState<any[]>([]);
  const [editingName,setEditingName] = useState(false);
  const [notice,setNotice] = useState("Connect your workspace to save workflows");
  const [running,setRunning] = useState(false);
  const [runFilter,setRunFilter] = useState("All");
  const [agentTab,setAgentTab] = useState("Overview");
  const [templateCategory,setTemplateCategory] = useState("All");
  const [query,setQuery] = useState("");
  const [connections,setConnections] = useState<string[]>([]);
  const [showNewWorkflow,setShowNewWorkflow] = useState(false);
  const [newWorkflowName,setNewWorkflowName] = useState("");
  const [settingsTab,setSettingsTab] = useState("General");
  const [profileName,setProfileName] = useState("Srujan");
  const [profileEmail,setProfileEmail] = useState("srujan@example.com");
  const [profileRole,setProfileRole] = useState("Workspace owner");
  const [profileBio,setProfileBio] = useState("Building intelligent workflows with AUTONOMIQ.");
  const [profileTimezone,setProfileTimezone] = useState("Asia/Kolkata");
  const [savedCredentials,setSavedCredentials] = useState<string[]>([]);
  const [showCredential,setShowCredential] = useState(false);
  const [credentialName,setCredentialName] = useState("");
  const [credentialValue,setCredentialValue] = useState("");
  const [toast,setToast] = useState("");
  const [isEditorFullscreen,setIsEditorFullscreen] = useState(false);
  const editorSectionRef = useRef<HTMLElement|null>(null);
  const monthlyRunsUsed = 120;
  const monthlyRunLimit = 1000;
  const usagePercent = Math.min(100, Math.round((monthlyRunsUsed / monthlyRunLimit) * 100));

  useEffect(() => {
    const syncFullscreen = () => setIsEditorFullscreen(document.fullscreenElement === editorSectionRef.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);
  useEffect(() => {
    let cancelled=false;
    fetch("/api/workflows").then(r=>r.ok?r.json():null).then(async data=>{
      if(cancelled||!data?.workflows?.length)return;
      const first=data.workflows[0];
      setWorkflowId(first.id);setWorkflowName(first.name);
      const history=await fetch("/api/workflows/"+first.id+"/versions").then(r=>r.ok?r.json():null);
      const definition=history?.versions?.[0]?.definition;
      if(!cancelled&&definition){setNodes(Array.isArray(definition.nodes)?definition.nodes:[]);setEdges(Array.isArray(definition.edges)?definition.edges:[]);}
    }).catch(()=>{});
    return ()=>{cancelled=true;};
  },[setNodes,setEdges]);

  useEffect(()=>{
    if(activeView==="AI Agents") fetch("/api/agents").then(r=>r.ok?r.json():null).then(d=>setAgents(d?.agents||[])).catch(()=>{});
    if(activeView==="Integrations"||activeView==="Credentials") fetch("/api/integrations").then(r=>r.ok?r.json():null).then(d=>setIntegrationRecords(d?.integrations||[])).catch(()=>{});
    if(activeTab==="Runs") fetch("/api/runs").then(r=>r.ok?r.json():null).then(d=>setRuns(d?.runs||[])).catch(()=>{});
    if(activeTab==="Versions"&&workflowId) fetch("/api/workflows/"+workflowId+"/versions").then(r=>r.ok?r.json():null).then(d=>setVersions(d?.versions||[])).catch(()=>{});
  },[activeTab,workflowId]);

  const saveWorkflow=async():Promise<string|null>=>{
    setSaving(true);
    try{
      const response=await fetch("/api/workflows",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:workflowId,name:workflowName,description:"",status:"draft",changeNote:"Saved from workflow editor",definition:{nodes,edges}})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||"Save failed");
      setWorkflowId(result.workflow.id);setWorkflowName(result.workflow.name);flash("Workflow saved · version "+result.workflow.current_version);
      return result.workflow.id as string;
    }catch(e){flash(e instanceof Error?e.message:"Sign in to save this workflow");return null;}
    finally{setSaving(false);}
  };

  const toggleEditorFullscreen = async () => {
    try {
      if (document.fullscreenElement === editorSectionRef.current) await document.exitFullscreen();
      else if (editorSectionRef.current?.requestFullscreen) await editorSectionRef.current.requestFullscreen();
      else flash("Full-screen mode is not supported by this browser");
    } catch { flash("Unable to open full-screen mode in this browser"); }
  };

  const flash = (message:string) => { setNotice(message); setToast(message); window.setTimeout(()=>setToast(""),2600); };
  const createAgent=async()=>{try{const r=await fetch("/api/agents",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"New AI agent",description:"Configure this agent with a clear task and approved tools.",systemPrompt:"You are an AUTONOMIQ workflow agent. Follow the task instructions and return concise structured results.",provider:"openai",model:"gpt-4o-mini",configuration:{temperature:0.2,maxTokens:1200}})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not create agent");setAgents(old=>[d.agent,...old]);flash("AI agent saved to workspace");}catch(e){flash(e instanceof Error?e.message:"Sign in to create agents");}};
  const onConnect = useCallback((connection:Connection)=>{setEdges((eds)=>addEdge({...connection,animated:true},eds));flash("Connection added to canvas");},[setEdges]);
  const addNode = (item:typeof palette[number]) => {
    const id=String(Date.now());
    const next:FlowNode={id,type:"workflow",position:{x:250+Math.round(Math.random()*60),y:800+nodes.length*35},data:{title:item.label,subtitle:item.subtitle,category:item.category,icon:item.icon,accent:item.accent}};
    setNodes(current=>[...current,next]);setShowPalette(false);setSelectedNode(next);flash(item.label+" added");
  };
  const runWorkflow = async () => { let id=workflowId; if(!id) id=await saveWorkflow(); else await saveWorkflow(); if(!id)return; setRunning(true); try { const response=await fetch("/api/runs",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workflowId:id,triggerType:"manual",input:{}})}); const result=await response.json(); if(!response.ok)throw new Error(result.error||"Could not queue run"); flash("Execution queued · "+result.run.id.slice(0,8)); setActiveTab("Runs"); } catch(e){flash(e instanceof Error?e.message:"Execution could not start");} finally{setRunning(false);} };
  const filteredPalette = useMemo(()=>palette.filter(x=>x.label.toLowerCase().includes(search.toLowerCase())),[search]);
  const createWorkflow = async () => {if(!newWorkflowName.trim())return;setWorkflowName(newWorkflowName.trim());setNodes([]);setEdges([]);setWorkflowId(null);setSelectedNode(null);setActiveView("Workflows");setActiveTab("Editor");setShowNewWorkflow(false);setNewWorkflowName("");flash("New workflow draft · save to persist");};
  const pageTitle = activeView==="Workflows"?"Workflows":activeView;
  const templates = [{name:"Lead qualification",category:"Sales",desc:"Score and route new leads automatically",steps:5},{name:"Support ticket triage",category:"Support",desc:"Classify incoming tickets and assign teams",steps:6},{name:"Daily AI report",category:"AI & data",desc:"Collect metrics and write a daily summary",steps:4},{name:"New GitHub issue alert",category:"Developer",desc:"Notify your team when issues are opened",steps:3},{name:"Content approval flow",category:"Marketing",desc:"Draft, review and publish content",steps:7},{name:"Invoice processing",category:"Finance",desc:"Extract invoice data and route approvals",steps:5}];
  const filteredTemplates=templates.filter(t=>(templateCategory==="All"||t.category===templateCategory)&&(t.name+t.desc).toLowerCase().includes(query.toLowerCase()));
  const filteredRuns=demoRuns.filter(r=>runFilter==="All"||r.status===runFilter);

  return <main className="app-shell">
    {sidebarOpen&&<aside className="sidebar">
      <div className="brand-row"><div className="brand-symbol"><img src="/autonomiq-mark.svg" alt="AUTONOMIQ logo" width="34" height="34"/></div><div className="brand-wordmark"><b>AUTONOMIQ</b><span>WORKFLOW STUDIO</span></div><button className="sidebar-collapse" onClick={()=>setSidebarOpen(false)} aria-label="Collapse sidebar"><PanelLeftClose size={17}/></button></div>
      <button className="workspace-select" onClick={()=>flash("Workspace switcher is a frontend preview")}><span className="workspace-avatar">A</span><span className="workspace-meta"><b>Acme workspace</b><small>Personal · Free plan</small></span><ChevronDown size={15}/></button>
      {navGroups.map(group=><div key={group.title}><div className="side-caption">{group.title}</div><nav className="side-nav">{group.items.map(([label,Icon])=><button key={label} onClick={()=>{setActiveView(label);setSelectedNode(null);}} className={activeView===label?"side-link active":"side-link"}><Icon size={17}/><span>{label}</span>{label==="Executions"&&<i className="nav-badge">4</i>}</button>)}</nav></div>)}
      <div className="sidebar-spacer"/>
      <div className="plan-card"><div className="plan-card-head"><span>Execution usage</span><b>{usagePercent}%</b></div><div className="usage-bar" role="progressbar" aria-label="Monthly execution usage" aria-valuemin={0} aria-valuemax={monthlyRunLimit} aria-valuenow={monthlyRunsUsed}><i style={{width:`${usagePercent}%`}}/></div><small>{monthlyRunsUsed.toLocaleString()} / {monthlyRunLimit.toLocaleString()} monthly runs</small><button onClick={()=>setActiveView("Settings")}>Manage plan <ArrowRight size={13}/></button></div>
      <div className="user-profile"><div className="user-avatar">S</div><div><b>Srujan</b><small>Owner account</small></div><MoreHorizontal size={18}/></div>
    </aside>}
    <section className="workspace-main">
      <header className="top-header"><div className="header-left">{!sidebarOpen&&<button className="header-icon" onClick={()=>setSidebarOpen(true)} aria-label="Expand sidebar"><PanelLeftOpen size={18}/></button>}<div className="breadcrumbs"><span>Workspace</span><b>/</b><strong>{pageTitle}</strong>{activeView==="Workflows"&&<><b>/</b><strong>{workflowName}</strong></>}</div></div><div className="header-right"><span className="connection-status"><i/> Demo mode</span><button className="header-icon" aria-label="Notifications" onClick={()=>flash("You're all caught up")}><Bell size={17}/></button><button className="header-icon" aria-label="Help" onClick={()=>setActiveView("Help & docs")}><CircleHelp size={17}/></button><div className="header-avatar">S</div></div></header>
      <div className="page-content">
        {activeView==="Workflows"&&<><section className="workflow-heading"><div className="heading-main"><div className="eyebrow"><i/> WORKFLOW BUILDER <span className="draft-label">DRAFT</span></div>{editingName?<input className="workflow-name-input" value={workflowName} autoFocus onChange={e=>setWorkflowName(e.target.value)} onBlur={()=>setEditingName(false)} onKeyDown={e=>e.key==="Enter"&&setEditingName(false)}/>:<h1 onClick={()=>setEditingName(true)} title="Click to rename">{workflowName}<button className="rename-icon"><Settings2 size={15}/></button></h1>}<p>Design, connect, and automate your processes with intelligent workflows.</p></div><div className="heading-buttons"><button className="button-quiet" onClick={()=>setShowNewWorkflow(true)}><Plus size={14}/> New workflow</button><button className="button-quiet" onClick={saveWorkflow} disabled={saving}><Save size={15}/> {saving?"Saving…":"Save draft"}</button><button className="button-primary" onClick={runWorkflow} disabled={running}><Play size={14} fill="currentColor"/>{running?"Testing…":"Test workflow"}</button><button className="button-icon" onClick={()=>flash("More workflow actions coming soon")} aria-label="More options"><MoreHorizontal size={18}/></button></div></section>
          <section className="stats-strip"><div className="stat-card"><span className="stat-icon mint-bg"><Activity size={16}/></span><div><small>Successful runs</small><b>1,284 <em>+12.8%</em></b></div></div><div className="stat-card"><span className="stat-icon blue-bg"><Clock3 size={16}/></span><div><small>Avg. duration</small><b>2.4s <em>−8.2%</em></b></div></div><div className="stat-card"><span className="stat-icon amber-bg"><Zap size={16}/></span><div><small>Success rate</small><b>98.6% <em>+2.1%</em></b></div></div><div className="stat-card"><span className="stat-icon violet-bg"><Bot size={16}/></span><div><small>AI tokens used</small><b>84.2k <small className="stat-unit">this month</small></b></div></div></section>
          <section ref={editorSectionRef} className={`editor-section${isEditorFullscreen?" editor-fullscreen":""}`}><div className="editor-toolbar"><div className="editor-tabs">{["Editor","Runs","Versions"].map(tab=><button key={tab} className={activeTab===tab?"editor-tab selected":"editor-tab"} onClick={()=>setActiveTab(tab)}>{tab}{tab==="Runs"&&<span>4</span>}</button>)}</div><div className="editor-tools"><span className="autosave"><i/> {workflowId?"Saved · cloud":"Unsaved draft"}</span><button className="button-quiet small-button" onClick={()=>flash("Export will be enabled after workflow persistence")}><Copy size={14}/> Export</button><button className="button-quiet small-button fullscreen-toggle" onClick={toggleEditorFullscreen} aria-label={isEditorFullscreen?"Exit full screen":"Enter full screen"} title={isEditorFullscreen?"Exit full screen":"Enter full screen"}>{isEditorFullscreen?"↙":"⛶"} <span>{isEditorFullscreen?"Exit full screen":"Full screen"}</span></button><button className="button-primary small-button" onClick={()=>setShowPalette(true)}><Plus size={14}/> Add node</button></div></div><div className="editor-body"><div className="canvas-area"><div className="canvas-topline"><div><span className="canvas-live-dot"/> CANVAS <span className="canvas-separator">/</span> {nodes.length} NODES</div><div className="canvas-hint"><Command size={12}/> Drag nodes · Connect handles</div></div>{activeTab==="Editor"?<ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} nodeTypes={nodeTypes} fitView fitViewOptions={{padding:.25}} onNodeClick={(_,node)=>setSelectedNode(node as FlowNode)} onPaneClick={()=>setSelectedNode(null)} minZoom={.25} maxZoom={1.5} defaultEdgeOptions={{style:{stroke:"#5968ff",strokeWidth:1.6},labelStyle:{fill:"#aab4d1",fontSize:10},labelBgStyle:{fill:"#11172a",fillOpacity:1}}}><Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#343d5c"/><Controls showInteractive={false}/><MiniMap pannable zoomable nodeColor={node=>node.data?.accent==="mint"?"#35FEE4":node.data?.accent==="violet"?"#9A83FF":node.data?.accent==="amber"?"#F3BB62":"#55A8FF"} maskColor="rgba(5,6,15,.72)"/></ReactFlow>:{activeTab==="Runs"?<div className="data-list">{runs.length?runs.map(run=><div className="data-row" key={run.id}><b>{run.workflows?.name||"Workflow execution"}</b><span>{run.status} · v{run.workflow_version}</span><small>{new Date(run.created_at).toLocaleString()}</small></div>):<div className="empty-tab"><Activity size={26}/><b>No executions yet</b><span>Run a saved workflow to see execution history here.</span></div>}</div>:<div className="data-list">{versions.length?versions.map(v=><div className="data-row" key={v.id}><b>Version {v.version}</b><span>{v.change_note||"Workflow update"}</span><small>{new Date(v.created_at).toLocaleString()}</small></div>):<div className="empty-tab"><GitBranch size={26}/><b>No versions yet</b><span>Save your workflow to create its first version.</span></div>}</div>}</div>}
            {showPalette&&<div className="node-picker"><div className="picker-head"><div><b>Add a node</b><small>Choose a building block</small></div><button onClick={()=>setShowPalette(false)} aria-label="Close"><X size={17}/></button></div><div className="picker-search"><Search size={14}/><input placeholder="Search nodes…" value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="picker-list">{filteredPalette.map(item=>{const Icon=iconMap[item.icon]||Sparkles;return <button className="picker-item" key={item.label} onClick={()=>addNode(item)}><span className={`picker-icon ${item.accent}`}><Icon size={16}/></span><span><b>{item.label}</b><small>{item.subtitle}</small></span><Plus size={15}/></button>})}</div></div>}</div>
            {selectedNode&&<aside className="inspector"><div className="inspector-head"><div><span>NODE CONFIGURATION</span><b>{selectedNode.data.title}</b></div><button onClick={()=>setSelectedNode(null)} aria-label="Close inspector"><X size={17}/></button></div><div className="inspector-content"><label>Node name</label><input value={selectedNode.data.title} onChange={e=>{const title=e.target.value;setNodes(current=>current.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,title}}:n));setSelectedNode({...selectedNode,data:{...selectedNode.data,title}});}}/><label>Description</label><textarea value={selectedNode.data.subtitle} onChange={e=>{const subtitle=e.target.value;setNodes(current=>current.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,subtitle}}:n));setSelectedNode({...selectedNode,data:{...selectedNode.data,subtitle}});}} rows={3}/><div className="inspector-note"><Sparkles size={15}/><span>Node-specific settings will become configurable as integrations are connected.</span></div><button className="delete-node" onClick={()=>{setNodes(current=>current.filter(n=>n.id!==selectedNode.id));setEdges(current=>current.filter(e=>e.source!==selectedNode.id&&e.target!==selectedNode.id));setSelectedNode(null);flash("Node removed");}}><Trash2 size={14}/> Delete node</button></div></aside>}</div></section></>}

        {activeView==="AI Agents"&&<><PageHeading eyebrow="INTELLIGENCE" title="AI Agents" description="Create focused agents that reason, use tools, and complete multi-step tasks." action={<button className="button-primary" onClick={createAgent}><Plus size={15}/> Create agent</button>}/><div className="agent-hero"><div className="hero-orb"><Bot size={30}/></div><div><span className="eyebrow">AUTONOMOUS WORKERS</span><h2>Give your workflows a brain.</h2><p>Build agents with clear goals, trusted tools, and controlled autonomy.</p></div><div className="hero-count"><b>02</b><small>Agent drafts</small></div></div><div className="section-heading"><div><h2>Your agents</h2><p>Agent definitions and configurations</p></div><button className="button-quiet" onClick={()=>setAgentTab(agentTab==="Overview"?"Activity":"Overview")}><Activity size={14}/>{agentTab}</button></div><div className="agent-grid">{agents.map(agent=><AgentCard key={agent.id} name={agent.name} desc={agent.description||"No description"} model={agent.model_name||"Model not configured"} tools={agent.is_active?"Active":"Disabled"} onOpen={()=>flash("Agent "+agent.name+" is saved. Configure its provider under model settings.")}/>)}<button className="create-agent-card" onClick={createAgent}><span><Plus size={20}/></span><b>Create a new agent</b><small>Save a persistent agent configuration</small></button></div><div className="section-heading"><div><h2>Model providers</h2><p>Configure an OpenAI-compatible model endpoint and encrypted API key.</p></div><button className="button-quiet" onClick={()=>setShowProviderForm(true)}><Plus size={14}/> Add provider</button></div><div className="data-list"><p className="auth-muted">Providers are stored per workspace. API keys are encrypted in Supabase Vault and are never returned to the browser.</p></div><div className="notice-panel"><ShieldCheck size={18}/><div><b>Human control stays in the loop</b><p>Agent definitions are stored per workspace. Execution requires a configured model provider and approved node types.</p></div></div></>}

        {activeView==="Integrations"&&<><PageHeading eyebrow="CONNECT YOUR STACK" title="Integrations" description="Connect the tools and services your workflows depend on." action={<button className="button-quiet" onClick={()=>flash("Integration catalog refreshed in demo mode")}><RefreshCw size={14}/> Refresh</button>}/><div className="integration-banner"><div className="integration-banner-icon"><Boxes size={22}/></div><div><b>One workspace. Your entire toolchain.</b><p>Browse connectors and plan the services to connect to AUTONOMIQ.</p></div><span>6 connectors</span></div><div className="catalog-toolbar"><div className="picker-search"><Search size={14}/><input placeholder="Search integrations…" value={query} onChange={e=>setQuery(e.target.value)}/></div><button className="button-quiet small-button"><SlidersHorizontal size={14}/> All categories</button></div><div className="integration-grid">{integrations.filter(i=>(i.name+i.desc+i.type).toLowerCase().includes(query.toLowerCase())).map(item=><div className="integration-card" key={item.name}><div className={`integration-logo ${item.color}`}>{item.icon}</div><span className="integration-type">{item.type}</span><h3>{item.name}</h3><p>{item.desc}</p><button className={connections.includes(item.name)?"connected-button":"button-quiet small-button"} onClick={()=>setConnections(old=>old.includes(item.name)?old.filter(x=>x!==item.name):[...old,item.name])}>{connections.includes(item.name)?<><Check size={13}/> Added to workspace</>:<>Explore connector <ArrowRight size={13}/></>}</button></div>)}</div><div className="notice-panel"><LockKeyhole size={18}/><div><b>Secure connections</b><p>OAuth and encrypted credential storage will be implemented before real accounts can be connected. These cards do not authorize access yet.</p></div></div></>}

        {activeView==="Executions"&&<><PageHeading eyebrow="OBSERVABILITY" title="Executions" description="Inspect workflow runs, identify failures, and understand what happened." action={<button className="button-quiet" onClick={()=>flash("Execution list refreshed (demo data)")}><RefreshCw size={14}/> Refresh</button>}/><div className="stats-strip"><StatCard icon={<Check size={16}/>} label="Successful" value="1,284" color="mint-bg"/><StatCard icon={<Activity size={16}/>} label="Total runs" value="1,302" color="blue-bg"/><StatCard icon={<Zap size={16}/>} label="Failed" value="18" color="amber-bg"/><StatCard icon={<Clock3 size={16}/>} label="Avg. duration" value="2.4s" color="violet-bg"/></div><div className="table-panel"><div className="table-toolbar"><div><h2>Recent runs</h2><p>Sample records for frontend evaluation</p></div><div className="filter-tabs">{["All","Success","Failed"].map(f=><button key={f} className={runFilter===f?"filter-active":""} onClick={()=>setRunFilter(f)}>{f}</button>)}</div></div><div className="data-table"><div className="table-row table-head"><span>WORKFLOW / RUN ID</span><span>STATUS</span><span>STARTED</span><span>DURATION</span><span/></div>{filteredRuns.map(run=><div className="table-row" key={run.id}><span><b>{run.name}</b><small>{run.id}</small></span><span><i className={run.status==="Success"?"status-success":"status-failed"}/>{run.status}</span><span>{run.time}</span><span>{run.duration}</span><button className="row-action" onClick={()=>flash("Run details will be available after the execution API is built")}><ArrowRight size={15}/></button></div>)}</div>{filteredRuns.length===0&&<div className="empty-tab">No runs in this filter.</div>}</div></>}

        {activeView==="Templates"&&<><PageHeading eyebrow="GET STARTED FASTER" title="Workflow templates" description="Start from a reusable pattern and adapt it to your process." action={<button className="button-quiet" onClick={()=>{setTemplateCategory("All");setQuery("");}}><RefreshCw size={14}/> Reset filters</button>}/><div className="template-hero"><Sparkles size={22}/><div><b>Good automation starts with a good pattern.</b><p>Explore starter workflows across teams and use cases.</p></div></div><div className="template-filters">{["All","Sales","Support","AI & data","Developer","Marketing","Finance"].map(cat=><button key={cat} className={templateCategory===cat?"filter-active":""} onClick={()=>setTemplateCategory(cat)}>{cat}</button>)}</div><div className="catalog-toolbar"><div className="picker-search"><Search size={14}/><input placeholder="Search templates…" value={query} onChange={e=>setQuery(e.target.value)}/></div><span className="result-count">{filteredTemplates.length} templates</span></div><div className="template-grid">{filteredTemplates.map((t,i)=><div className="template-card" key={t.name}><div className={`template-art art-${i%4}`}><Workflow size={27}/><span>{t.category.toUpperCase()}</span></div><div className="template-card-body"><h3>{t.name}</h3><p>{t.desc}</p><div><span>{t.steps} nodes</span><button onClick={()=>{setWorkflowName(t.name);setActiveView("Workflows");flash("Template preview loaded as a draft canvas");}}>Use template <ArrowRight size={13}/></button></div></div></div>)}</div></>}

        {activeView==="Credentials"&&<><PageHeading eyebrow="SECURITY VAULT" title="Credentials" description="Manage the secrets and connection profiles used by your workflows." action={<button className="button-primary" onClick={()=>setShowCredential(true)}><Plus size={15}/> Add credential</button>}/><div className="credential-warning"><LockKeyhole size={20}/><div><b>Encrypted server-side credential storage</b><p>Credentials are encrypted in Supabase Vault. AUTONOMIQ stores only a reference and never returns the secret to the browser after saving.</p></div></div><div className="table-panel"><div className="table-toolbar"><div><h2>Saved credentials</h2><p>{integrationRecords.length} workspace integrations</p></div></div>{integrationRecords.length===0?<div className="empty-tab"><KeyRound size={26}/><b>No credentials yet</b><span>Add an API credential to create an encrypted integration record.</span><button className="button-quiet" onClick={()=>setShowCredential(true)}><Plus size={14}/> Add credential</button></div>:integrationRecords.map(item=><div className="credential-row" key={item.id}><KeyRound size={17}/><b>{item.display_name}</b><span>{item.provider} · {item.status}</span></div>)}</div>{showCredential&&<div className="modal-backdrop"><div className="modal-card"><div className="modal-title"><div><h2>Add credential</h2><p>The secret is encrypted before storage and never displayed again.</p></div><button onClick={()=>setShowCredential(false)}><X size={18}/></button></div><label>Credential name</label><input value={credentialName} onChange={e=>setCredentialName(e.target.value)} placeholder="e.g. Demo API token"/><label>API key / token</label><input type="password" value={credentialValue} onChange={e=>setCredentialValue(e.target.value)} placeholder="Paste provider credential"/><div className="modal-actions"><button className="button-quiet" onClick={()=>setShowCredential(false)}>Cancel</button><button className="button-primary" onClick={async()=>{if(!credentialName.trim()||!credentialValue)return;try{const r=await fetch("/api/integrations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({provider:credentialName.trim().toLowerCase().replace(/\\s+/g,"-"),displayName:credentialName.trim(),secret:credentialValue})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not save credential");setIntegrationRecords(old=>[d.integration,...old]);setCredentialName("");setCredentialValue("");setShowCredential(false);flash("Credential encrypted and saved");}catch(e){flash(e instanceof Error?e.message:"Could not save credential");}}}>Save encrypted credential</button></div></div></div>}</>}

        {activeView==="Settings"&&<><PageHeading eyebrow="WORKSPACE CONTROL" title="Settings" description="Manage workspace preferences and the AUTONOMIQ experience."/><div className="settings-layout"><nav className="settings-nav">{([["General",Settings2],["Profile",CircleUserRound],["Appearance",Palette],["Security",ShieldCheck],["Notifications",Bell],["Usage & plan",Gauge]] as [string, React.ComponentType<{ size?: number }>] []).map(([name,Icon])=><button key={name} className={settingsTab===name?"settings-active":""} onClick={()=>setSettingsTab(name)}><Icon size={16}/>{name}</button>)}</nav><div className="settings-panel"><h2>{settingsTab}</h2><p>Configure {settingsTab.toLowerCase()} preferences for this workspace.</p>{settingsTab==="General"?<><SettingRow title="Workspace name" desc="The name shown in your workspace switcher." value="Acme workspace"/><SettingRow title="Default timezone" desc="Used for schedules and execution timestamps." value="Asia / Kolkata"/><SettingRow title="Workflow autosave" desc="Automatically save editor changes locally." value="Enabled"/></>:settingsTab==="Appearance"?<><SettingRow title="Color theme" desc="AUTONOMIQ signature dark interface." value="Obsidian dark"/><SettingRow title="Accent color" desc="Primary interactive accent." value="Electric indigo"/></>:settingsTab==="Security"?<><SettingRow title="Two-factor authentication" desc="Additional account protection." value="Not configured"/><SettingRow title="Credential encryption" desc="Will be enforced by the backend vault." value="Not implemented"/></>:<>{settingsTab==="Profile"?<div className="profile-settings"><div className="profile-cover"><div className="profile-cover-orbit"/><span>PERSONAL WORKSPACE PROFILE</span></div><div className="profile-identity"><div className="profile-large-avatar">{profileName.trim().charAt(0).toUpperCase()||"U"}<span/></div><div><h3>{profileName||"Your name"}</h3><p>{profileEmail}</p><small>Workspace owner · AUTONOMIQ</small></div><span className="profile-plan">FREE PLAN</span></div><div className="profile-form-grid"><div className="profile-field"><label>Full name</label><input value={profileName} onChange={e=>setProfileName(e.target.value)} placeholder="Your full name"/></div><div className="profile-field"><label>Email address</label><input type="email" value={profileEmail} onChange={e=>setProfileEmail(e.target.value)} placeholder="you@example.com"/></div><div className="profile-field"><label>Workspace role</label><input value={profileRole} onChange={e=>setProfileRole(e.target.value)}/></div><div className="profile-field"><label>Timezone</label><select value={profileTimezone} onChange={e=>setProfileTimezone(e.target.value)}><option value="Asia/Kolkata">India Standard Time (Asia/Kolkata)</option><option value="UTC">UTC</option><option value="America/New_York">Eastern Time</option><option value="Europe/London">London</option></select></div><div className="profile-field profile-field-wide"><label>About you</label><textarea rows={3} value={profileBio} onChange={e=>setProfileBio(e.target.value)} placeholder="Tell your team a little about yourself"/></div></div><div className="profile-security-row"><span><ShieldCheck size={17}/></span><div><b>Account security</b><small>Authentication and verified email status will be connected when backend auth is enabled.</small></div><em>Backend pending</em></div><div className="profile-save-row"><small>Profile edits are currently held in this browser session only.</small><button className="button-primary" onClick={()=>flash("Profile preview updated locally · persistent saving awaits backend connection")}><Save size={14}/> Save profile</button></div></div>:<SettingRow title="Workspace preference" desc="This setting is a frontend preview." value="Default"/>}</>}<button className="button-primary" onClick={()=>flash("Settings are preview-only and are not persisted")}>Save preferences</button></div></div></>}

        {activeView==="Help & docs"&&<><PageHeading eyebrow="SUPPORT" title="Help & documentation" description="Learn the building blocks behind AUTONOMIQ."/><div className="help-grid"><HelpCard icon={<BookOpen size={19}/>} title="Getting started" desc="Understand workspaces, workflows, nodes and runs." onClick={()=>flash("Getting started guide is planned")}/><HelpCard icon={<Workflow size={19}/>} title="Workflow builder" desc="Learn how to arrange nodes and connect their outputs." onClick={()=>setActiveView("Workflows")}/><HelpCard icon={<Bot size={19}/>} title="AI agents" desc="Explore agent goals, tools, guardrails and approvals." onClick={()=>setActiveView("AI Agents")}/><HelpCard icon={<Code2 size={19}/>} title="Developer docs" desc="API references and integration guides are coming." onClick={()=>flash("Developer docs are being prepared")}/></div><div className="notice-panel"><CircleHelp size={18}/><div><b>Need help with the project?</b><p>Visit the public repository to follow development and report issues.</p><a href="https://github.com/Srujan3208/autonomiq" target="_blank" rel="noreferrer">Open GitHub repository <ExternalLink size={13}/></a></div></div></>}
      </div>
      <footer className="app-footer"><span>© 2026 AUTONOMIQ</span><span><i/> AUTOMATE THE POSSIBLE</span><span>v0.3.0 · Frontend development</span></footer>
    </section>
    {toast&&<div className="toast-message"><Check size={15}/>{toast}</div>}
    {showProviderForm&&<div className="modal-backdrop"><div className="modal-card"><div className="modal-title"><div><h2>Configure model provider</h2><p>OpenAI-compatible chat completions endpoint.</p></div><button onClick={()=>setShowProviderForm(false)}><X size={18}/></button></div><label>Provider ID</label><input value={providerName} onChange={e=>setProviderName(e.target.value)} placeholder="openai"/><label>Display name</label><input value={providerLabel} onChange={e=>setProviderLabel(e.target.value)}/><label>Default model</label><input value={providerModel} onChange={e=>setProviderModel(e.target.value)}/><label>Base URL</label><input value={providerBaseUrl} onChange={e=>setProviderBaseUrl(e.target.value)}/><label>API key</label><input type="password" value={providerApiKey} onChange={e=>setProviderApiKey(e.target.value)} placeholder="Provider API key"/><div className="modal-actions"><button className="button-quiet" onClick={()=>setShowProviderForm(false)}>Cancel</button><button className="button-primary" onClick={async()=>{try{const r=await fetch("/api/providers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({provider:providerName,displayName:providerLabel,defaultModel:providerModel,baseUrl:providerBaseUrl,apiKey:providerApiKey})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not save provider");setProviderApiKey("");setShowProviderForm(false);flash("Model provider saved with encrypted credentials");}catch(e){flash(e instanceof Error?e.message:"Could not save provider");}}}>Save provider securely</button></div></div></div>}
    {showNewWorkflow&&<div className="modal-backdrop"><div className="modal-card"><div className="modal-title"><div><h2>Create workflow</h2><p>Start with a blank canvas.</p></div><button onClick={()=>setShowNewWorkflow(false)}><X size={18}/></button></div><label>Workflow name</label><input value={newWorkflowName} onChange={e=>setNewWorkflowName(e.target.value)} placeholder="e.g. New customer onboarding"/><div className="modal-actions"><button className="button-quiet" onClick={()=>setShowNewWorkflow(false)}>Cancel</button><button className="button-primary" onClick={createWorkflow}>Create workflow</button></div></div></div>}
    <button className="floating-create" onClick={()=>setShowNewWorkflow(true)} aria-label="Create workflow"><Plus size={20}/></button>
  </main>;
}

function PageHeading({eyebrow,title,description,action}:{eyebrow:string;title:string;description:string;action?:React.ReactNode}) {
  return <section className="workflow-heading page-heading-generic"><div className="heading-main"><div className="eyebrow"><i/>{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action&&<div className="heading-buttons">{action}</div>}</section>;
}
function StatCard({icon,label,value,color}:{icon:React.ReactNode;label:string;value:string;color:string}) {
  return <div className="stat-card"><span className={`stat-icon ${color}`}>{icon}</span><div><small>{label}</small><b>{value}</b></div></div>;
}
function AgentCard({name,desc,model,tools,onOpen}:{name:string;desc:string;model:string;tools:string;onOpen:()=>void}) {
  return <div className="agent-card"><div className="agent-card-top"><span><Bot size={19}/></span><i>Draft</i></div><h3>{name}</h3><p>{desc}</p><div className="agent-meta"><span><Sparkles size={12}/>{model}</span><span><Boxes size={12}/>{tools}</span></div><button onClick={onOpen}>Configure agent <ArrowRight size={13}/></button></div>;
}
function SettingRow({title,desc,value}:{title:string;desc:string;value:string}) {
  return <div className="setting-row"><div><b>{title}</b><small>{desc}</small></div><span>{value}</span></div>;
}
function HelpCard({icon,title,desc,onClick}:{icon:React.ReactNode;title:string;desc:string;onClick:()=>void}) {
  return <button className="help-card" onClick={onClick}><span>{icon}</span><b>{title}</b><small>{desc}</small><ArrowRight size={15}/></button>;
}
