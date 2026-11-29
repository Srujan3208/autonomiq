"use client";

import { useCallback, useMemo, useState } from "react";
import {
  ReactFlow, Background, Controls, MiniMap, Handle, Position,
  addEdge, useEdgesState, useNodesState, type Connection, type Edge,
  type Node, type NodeProps, BackgroundVariant
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Activity, ArrowUpRight, Bot, Boxes, Braces, Check, ChevronDown,
  CircleHelp, Clock3, Code2, Command, Database, GitBranch, Globe2,
  LayoutGrid, Menu, MoreHorizontal, Play, Plus, Search, Settings2,
  ShieldCheck, Sparkles, Webhook, Workflow, Zap, X, PanelLeftClose,
  PanelLeftOpen, SlidersHorizontal, Copy, Trash2, Save, Bell
} from "lucide-react";

type FlowData = { title: string; subtitle: string; category: string; icon: string; accent: string; enabled?: boolean };
type FlowNode = Node<FlowData>;

const iconMap: Record<string, typeof Zap> = {
  webhook: Webhook, agent: Bot, condition: GitBranch, http: Globe2,
  code: Code2, database: Database, transform: Braces, trigger: Zap
};

function WorkflowNode({ data, selected }: NodeProps<FlowNode>) {
  const Icon = iconMap[data.icon] || Sparkles;
  return (
    <div className={`workflow-node ${selected ? "selected" : ""} ${data.accent}`}>
      <Handle type="target" position={Position.Top} className="node-handle" />
      <div className="workflow-node-top">
        <div className="workflow-node-icon"><Icon size={17} /></div>
        <span className="node-category">{data.category}</span>
        <button className="node-menu" aria-label="Node menu"><MoreHorizontal size={16}/></button>
      </div>
      <div className="workflow-node-title">{data.title}</div>
      <div className="workflow-node-subtitle">{data.subtitle}</div>
      <div className="workflow-node-footer"><span className="node-ready"><i/> Ready</span><span>•••</span></div>
      <Handle type="source" position={Position.Bottom} className="node-handle" />
    </div>
  );
}

const nodeTypes = { workflow: WorkflowNode };
const initialNodes: FlowNode[] = [
  { id: "1", type: "workflow", position: { x: 260, y: 60 }, data: { title: "New form submission", subtitle: "Receive an incoming webhook", category: "TRIGGER", icon: "webhook", accent: "mint" } },
  { id: "2", type: "workflow", position: { x: 260, y: 250 }, data: { title: "Qualify incoming lead", subtitle: "Analyze intent and score lead", category: "AI AGENT", icon: "agent", accent: "violet" } },
  { id: "3", type: "workflow", position: { x: 260, y: 440 }, data: { title: "Lead score above 70?", subtitle: "Route based on qualification score", category: "CONDITION", icon: "condition", accent: "amber" } },
  { id: "4", type: "workflow", position: { x: 260, y: 630 }, data: { title: "Create CRM contact", subtitle: "Send qualified lead to your CRM", category: "INTEGRATION", icon: "http", accent: "blue" } },
];
const initialEdges: Edge[] = [
  { id: "e1-2", source: "1", target: "2", animated: true },
  { id: "e2-3", source: "2", target: "3", animated: true },
  { id: "e3-4", source: "3", target: "4", animated: true, label: "Yes" },
];

const palette = [
  { label: "Webhook trigger", subtitle: "Start from an event", icon: "webhook", category: "TRIGGER", accent: "mint" },
  { label: "AI agent", subtitle: "Reason and use tools", icon: "agent", category: "AI AGENT", accent: "violet" },
  { label: "Condition", subtitle: "Branch your workflow", icon: "condition", category: "LOGIC", accent: "amber" },
  { label: "HTTP request", subtitle: "Connect any API", icon: "http", category: "INTEGRATION", accent: "blue" },
  { label: "Code", subtitle: "Run custom JavaScript", icon: "code", category: "DEVELOPERS", accent: "pink" },
  { label: "Database", subtitle: "Read or write records", icon: "database", category: "DATA", accent: "cyan" },
];

export default function Home() {
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [selectedNode, setSelectedNode] = useState<FlowNode | null>(null);
  const [activeView, setActiveView] = useState("Workflows");
  const [activeTab, setActiveTab] = useState("Editor");
  const [showPalette, setShowPalette] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [search, setSearch] = useState("");
  const [workflowName, setWorkflowName] = useState("Lead qualification");
  const [editingName, setEditingName] = useState(false);
  const [notice, setNotice] = useState("All changes saved");
  const [running, setRunning] = useState(false);
  const [zoom, setZoom] = useState(100);

  const onConnect = useCallback((connection: Connection) => {
    setEdges((eds) => addEdge({ ...connection, animated: true }, eds));
    setNotice("Connection added to the canvas");
  }, [setEdges]);

  const addNode = (item: typeof palette[number]) => {
    const id = String(Date.now());
    const next: FlowNode = {
      id, type: "workflow",
      position: { x: 260 + Math.round(Math.random() * 70), y: 820 + nodes.length * 30 },
      data: { title: item.label, subtitle: item.subtitle, category: item.category, icon: item.icon, accent: item.accent }
    };
    setNodes((current) => [...current, next]);
    setShowPalette(false);
    setSelectedNode(next);
    setNotice(`${item.label} added`);
  };

  const runWorkflow = () => {
    setRunning(true);
    setNotice("Demo mode · connect the execution API to run workflows");
    window.setTimeout(() => setRunning(false), 1500);
  };

  const filteredPalette = useMemo(() => palette.filter((item) => item.label.toLowerCase().includes(search.toLowerCase())), [search]);

  return (
    <main className="app-shell">
      {sidebarOpen && <aside className="sidebar">
        <div className="brand-row">
          <div className="brand-symbol"><Workflow size={20}/></div>
          <div className="brand-wordmark"><b>AUTONOMIQ</b><span>WORKFLOW STUDIO</span></div>
          <button className="sidebar-collapse" onClick={() => setSidebarOpen(false)} aria-label="Collapse sidebar"><PanelLeftClose size={17}/></button>
        </div>
        <button className="workspace-select"><span className="workspace-avatar">A</span><span className="workspace-meta"><b>Acme workspace</b><small>Personal · Free plan</small></span><ChevronDown size={15}/></button>
        <div className="side-caption">BUILD</div>
        <nav className="side-nav">
          {[[Workflow,"Workflows"],[Bot,"AI Agents"],[Boxes,"Integrations"],[Activity,"Executions"]].map(([Icon,label]: any) => (
            <button key={label} onClick={() => {setActiveView(label);setNotice(`${label} section selected`);}} className={activeView===label?"side-link active":"side-link"}><Icon size={17}/><span>{label}</span>{label==="Executions"&&<i className="nav-badge">3</i>}</button>
          ))}
        </nav>
        <div className="side-caption side-caption-gap">ORGANIZE</div>
        <nav className="side-nav">
          <button className="side-link" onClick={() => setNotice("Template library is coming next")}><LayoutGrid size={17}/><span>Templates</span></button>
          <button className="side-link" onClick={() => setNotice("Workspace settings are coming next")}><Settings2 size={17}/><span>Settings</span></button>
        </nav>
        <div className="sidebar-spacer"/>
        <div className="plan-card"><div className="plan-card-head"><span>Execution usage</span><b>12%</b></div><div className="usage-bar"><i/></div><small>120 / 1,000 monthly runs</small><button onClick={() => setNotice("Usage and billing will be connected later")}>View plan <ArrowUpRight size={13}/></button></div>
        <div className="user-profile"><div className="user-avatar">S</div><div><b>Srujan</b><small>Owner account</small></div><MoreHorizontal size={18}/></div>
      </aside>}

      <section className="workspace-main">
        <header className="top-header">
          <div className="header-left">
            {!sidebarOpen && <button className="header-icon" onClick={() => setSidebarOpen(true)} aria-label="Expand sidebar"><PanelLeftOpen size={18}/></button>}
            <div className="breadcrumbs"><span>Workspace</span><b>/</b><span>Workflows</span><b>/</b><strong>{workflowName}</strong></div>
          </div>
          <div className="header-right"><span className="connection-status"><i/> API not connected</span><button className="header-icon" aria-label="Notifications" onClick={() => setNotice("You're all caught up")}><Bell size={17}/></button><button className="header-icon" aria-label="Help" onClick={() => setNotice("Help center coming soon")}><CircleHelp size={17}/></button><div className="header-avatar">S</div></div>
        </header>

        <div className="page-content">
          <section className="workflow-heading">
            <div className="heading-main">
              <div className="eyebrow"><i/> WORKFLOW BUILDER <span className="draft-label">DRAFT</span></div>
              {editingName ? <input className="workflow-name-input" value={workflowName} autoFocus onChange={(e)=>setWorkflowName(e.target.value)} onBlur={()=>setEditingName(false)} onKeyDown={(e)=>e.key==="Enter"&&setEditingName(false)}/> : <h1 onClick={()=>setEditingName(true)} title="Click to rename">{workflowName}<button className="rename-icon"><Settings2 size={15}/></button></h1>}
              <p>Design, connect, and automate your processes with intelligent workflows.</p>
            </div>
            <div className="heading-buttons"><button className="button-quiet" onClick={()=>setNotice("Draft saved in this local prototype")}><Save size={15}/> Save draft</button><button className="button-primary" onClick={runWorkflow} disabled={running}><Play size={14} fill="currentColor"/>{running?"Testing…":"Test workflow"}</button><button className="button-icon" aria-label="More options" onClick={()=>setNotice("More workflow actions coming soon")}><MoreHorizontal size={18}/></button></div>
          </section>

          <section className="stats-strip">
            <div className="stat-card"><span className="stat-icon mint-bg"><Activity size={16}/></span><div><small>Successful runs</small><b>1,284 <em>+12.8%</em></b></div></div>
            <div className="stat-card"><span className="stat-icon blue-bg"><Clock3 size={16}/></span><div><small>Avg. duration</small><b>2.4s <em>−8.2%</em></b></div></div>
            <div className="stat-card"><span className="stat-icon amber-bg"><Zap size={16}/></span><div><small>Success rate</small><b>98.6% <em>+2.1%</em></b></div></div>
            <div className="stat-card"><span className="stat-icon violet-bg"><Bot size={16}/></span><div><small>AI tokens used</small><b>84.2k <small className="stat-unit">this month</small></b></div></div>
          </section>

          <section className="editor-section">
            <div className="editor-toolbar">
              <div className="editor-tabs">{["Editor","Runs","Versions"].map(tab=><button key={tab} className={activeTab===tab?"editor-tab selected":"editor-tab"} onClick={()=>{setActiveTab(tab);if(tab!=="Editor")setNotice(`${tab} view is a frontend preview`);}}>{tab}{tab==="Runs"&&<span>3</span>}</button>)}</div>
              <div className="editor-tools"><span className="autosave"><i/> Saved</span><button className="button-quiet small-button" onClick={()=>setNotice("Workflow JSON export will be added with persistence")}><Copy size={14}/> Export</button><button className="button-primary small-button" onClick={()=>setShowPalette(true)}><Plus size={14}/> Add node</button></div>
            </div>
            <div className="editor-body">
              <div className="canvas-area">
                <div className="canvas-topline"><div><span className="canvas-live-dot"/> CANVAS <span className="canvas-separator">/</span> {nodes.length} NODES</div><div className="canvas-hint"><Command size={12}/> Drag nodes · Connect handles</div></div>
                {activeTab==="Editor" ? <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} nodeTypes={nodeTypes} fitView fitViewOptions={{padding:0.25}} onNodeClick={(_,node)=>setSelectedNode(node as FlowNode)} onPaneClick={()=>setSelectedNode(null)} minZoom={0.25} maxZoom={1.5} defaultEdgeOptions={{style:{stroke:"#5968ff",strokeWidth:1.6},labelStyle:{fill:"#aab4d1",fontSize:10},labelBgStyle:{fill:"#11172a",fillOpacity:1}}}>
                  <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#343d5c"/>
                  <Controls showInteractive={false}/>
                  <MiniMap pannable zoomable nodeColor={(node)=>node.data?.accent==="mint"?"#35FEE4":node.data?.accent==="violet"?"#9A83FF":node.data?.accent==="amber"?"#F3BB62":"#55A8FF"} maskColor="rgba(5,6,15,.72)" />
                </ReactFlow> : <div className="empty-tab"><Activity size={26}/><b>{activeTab} will appear here</b><span>Run history and version snapshots will be connected after the workflow API is ready.</span></div>}
                {showPalette && <div className="node-picker"><div className="picker-head"><div><b>Add a node</b><small>Choose a building block</small></div><button onClick={()=>setShowPalette(false)} aria-label="Close"><X size={17}/></button></div><div className="picker-search"><Search size={14}/><input placeholder="Search nodes…" value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="picker-list">{filteredPalette.map(item=>{const Icon=iconMap[item.icon]||Sparkles;return <button className="picker-item" key={item.label} onClick={()=>addNode(item)}><span className={`picker-icon ${item.accent}`}><Icon size={16}/></span><span><b>{item.label}</b><small>{item.subtitle}</small></span><Plus size={15}/></button>})}</div></div>}
              </div>
              {selectedNode && <aside className="inspector"><div className="inspector-head"><div><span>NODE CONFIGURATION</span><b>{selectedNode.data.title}</b></div><button onClick={()=>setSelectedNode(null)} aria-label="Close inspector"><X size={17}/></button></div><div className="inspector-content"><label>Node name</label><input value={selectedNode.data.title} onChange={e=>{const title=e.target.value;setNodes(current=>current.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,title}}:n));setSelectedNode({...selectedNode,data:{...selectedNode.data,title}});}}/><label>Description</label><textarea defaultValue={selectedNode.data.subtitle} rows={3}/><div className="inspector-note"><Sparkles size={15}/><span>Configuration fields will adapt to each node type as integrations are implemented.</span></div><button className="delete-node" onClick={()=>{setNodes(current=>current.filter(n=>n.id!==selectedNode.id));setEdges(current=>current.filter(e=>e.source!==selectedNode.id&&e.target!==selectedNode.id));setSelectedNode(null);setNotice("Node removed from canvas");}}><Trash2 size={14}/> Delete node</button></div></aside>}
            </div>
          </section>
          <div className="status-footer"><span><Check size={13}/>{notice}</span><span>Frontend prototype · execution API pending</span></div>
        </div>
        <footer className="app-footer"><span>© 2026 AUTONOMIQ</span><span><i/> AUTOMATE THE POSSIBLE</span><span>v0.2.0 · Development</span></footer>
      </section>
    </main>
  );
}
