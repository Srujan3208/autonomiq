 "use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, Background, Controls, MiniMap, Handle, Position, addEdge, useEdgesState, useNodesState, type Connection, type Edge, type Node, type NodeProps, BackgroundVariant } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { createClient } from "@/lib/supabase/client";
import UsagePlanPanel from "@/components/usage-plan-panel";
import IntegrationsPanel from "@/components/integrations-panel";
import ExecutionsPanel from "@/components/executions-panel";
import AiMemoryPanel from "@/components/ai-memory-panel";
import MarketplacePanel from "@/components/marketplace-panel";
import WorkflowSimulationPanel from "@/components/workflow-simulation-panel";
import MultiAgentPanel from "@/components/multi-agent-panel";
import RecoveryPolicyPanel from "@/components/recovery-policy-panel";
import { CalendarClock, Activity, ArrowRight, Home as HomeIcon, Bot, Brain, Users, Boxes, Braces, Check, CircleHelp, Code2, Command, Copy, Database, GitBranch, Globe2, LayoutGrid, Store, MoreHorizontal, Play, Plus, Search, Settings2, ShieldCheck, Sparkles, Webhook, Workflow, Zap, X, PanelLeftClose, PanelLeftOpen, Trash2, Save, Bell, KeyRound, BookOpen, CircleUserRound, Gauge, RefreshCw, ExternalLink, Sparkle, LockKeyhole, Palette, LogOut } from "lucide-react";

type FlowData = { title: string; subtitle: string; category: string; categoryLabel?: string; icon: string; accent: string; config?: Record<string, unknown> };
type FlowNode = Node<FlowData>;
type WorkflowRun = { id: string; status: string; workflow_version: number; created_at: string; workflows?: { name?: string | null } | null; name?: string; time?: string; duration?: string };
type AgentRecord = { id: string; name: string; description?: string | null; model_provider?: string | null; model_name?: string | null; system_prompt?: string | null; configuration?: Record<string, unknown>; is_active?: boolean };
type IntegrationRecord = { id: string; display_name: string; provider: string; status: string };
type WorkflowVersion = { id: string; version: number; change_note?: string | null; created_at: string };
type ScheduleRecord = { id: string; workflow_id: string; trigger_type: string; enabled: boolean; schedule_cron: string | null; timezone: string | null; next_run_at: string | null; last_run_at: string | null; created_at: string; workflows?: { name?: string | null; status?: string | null } | null };
type WorkflowRecord = { id: string; name: string; status: string; current_version: number; updated_at: string; created_at: string };
type TemplateRecord = { id: string; name: string; category: string; description: string; tags: string[]; nodeCount: number };
type SecurityEvent = { id: string; actor_id: string | null; action: string; resource_type: string; outcome: string; ip_hash: string | null; metadata: Record<string, unknown>; created_at: string };
const iconMap: Record<string, typeof Zap> = { webhook: Webhook, agent: Bot, condition: GitBranch, http: Globe2, code: Code2, database: Database, transform: Braces, trigger: Zap };
function WorkflowNode({ data, selected }: NodeProps<FlowNode>) {
  const Icon = iconMap[data.icon] || Sparkles;
  return <div className={`workflow-node ${selected ? "selected" : ""} ${data.accent}`}>
    <Handle type="target" position={Position.Top} className="node-handle"/>
    <div className="workflow-node-top"><div className="workflow-node-icon"><Icon size={17}/></div><span className="node-category">{data.categoryLabel || data.category.toUpperCase()}</span><span className="node-ready"><i/> Ready</span></div>
    <div className="workflow-node-title">{data.title}</div><div className="workflow-node-subtitle">{data.subtitle}</div>
    <Handle type="source" position={Position.Bottom} className="node-handle"/>
  </div>;
}
const nodeTypes = { workflow: WorkflowNode };
const starterNodes: FlowNode[] = [];
const starterEdges: Edge[] = [];
const palette = [
  {label:"Webhook trigger",subtitle:"Start from a signed incoming event",icon:"webhook",category:"trigger",categoryLabel:"TRIGGER",accent:"mint"},
  {label:"AI agent",subtitle:"Reason with your configured model",icon:"agent",category:"agent",categoryLabel:"AI AGENT",accent:"violet"},
  {label:"Condition",subtitle:"Branch your workflow",icon:"condition",category:"condition",categoryLabel:"LOGIC",accent:"amber"},
  {label:"Data mapping",subtitle:"Shape and map upstream records",icon:"database",category:"database",categoryLabel:"DATA MAPPING",accent:"cyan"}
];
const navGroups: { title: string; items: [string, React.ComponentType<{ size?: number }>] [] }[] = [
  {title:"OVERVIEW",items:[["Home",HomeIcon]]},
  {title:"BUILD",items:[["AI Builder",Sparkles],["Workflows",Workflow],["AI Agents",Bot],["Multi-agent",Users],["Integrations",Boxes],["Executions",Activity],["Simulation",Activity],["Website Lab",Gauge]]},
  {title:"AUTOMATION",items:[["Schedules",CalendarClock]]},
  {title:"DISCOVER",items:[["Templates",LayoutGrid],["Agent Marketplace",Store],["Automation Marketplace",Workflow],["Credentials",KeyRound]]},
  {title:"WORKSPACE",items:[["AI Memory",Brain],["Settings",Settings2],["Help & docs",CircleHelp]]}
];

export default function Home() {
  const [nodes,setNodes,onNodesChange] = useNodesState<FlowNode>(starterNodes);
  const [edges,setEdges,onEdgesChange] = useEdgesState(starterEdges);
  const [selectedNode,setSelectedNode] = useState<FlowNode|null>(null);
  const [activeView,setActiveView] = useState("Home");
  const [showWorkflowEditor,setShowWorkflowEditor] = useState(false);
  const [activeTab,setActiveTab] = useState("Editor");
  const [showPalette,setShowPalette] = useState(false);
  const [sidebarOpen,setSidebarOpen] = useState(true);
  useEffect(() => { if (typeof window !== "undefined" && window.matchMedia("(max-width: 820px)").matches) setSidebarOpen(false); }, []);
  const [search,setSearch] = useState("");
  const [workflowName,setWorkflowName] = useState("Untitled workflow");
  const [workflowId,setWorkflowId] = useState<string|null>(null);
  const [workflows,setWorkflows] = useState<WorkflowRecord[]>([]);
  const [workflowFilter,setWorkflowFilter] = useState<"all"|"draft"|"projects">("all");
  const [loadingWorkflows,setLoadingWorkflows] = useState(true);
  const [deletingWorkflowId,setDeletingWorkflowId] = useState<string|null>(null);
  const [deletingWorkflows,setDeletingWorkflows] = useState(false);
  const visibleWorkflows = workflows.filter(item=>workflowFilter==="draft"?item.status==="draft":workflowFilter==="projects"?item.status!=="draft":true);

  const [saving,setSaving] = useState(false);
  const [runs,setRuns] = useState<WorkflowRun[]>([]);
  const [schedules,setSchedules] = useState<ScheduleRecord[]>([]);
  const [schedulesLoading,setSchedulesLoading] = useState(false);
  const [schedulesError,setSchedulesError] = useState("");
  const [scheduleFilter,setScheduleFilter] = useState("All");
  const [deletingScheduleId,setDeletingScheduleId] = useState<string|null>(null);
  const [agents,setAgents] = useState<AgentRecord[]>([]);
  const [showDuplicateAgents,setShowDuplicateAgents] = useState(false);
  const agentGroups = useMemo(() => {
    const groups = new Map<string, { agent: AgentRecord; items: AgentRecord[] }>();
    for (const agent of agents) {
      const signature = JSON.stringify([
        agent.name.trim().toLowerCase(), agent.description || "", agent.model_provider || "",
        agent.model_name || "", agent.system_prompt || "", agent.configuration || {}, agent.is_active !== false
      ]);
      const existing = groups.get(signature);
      if (existing) existing.items.push(agent);
      else groups.set(signature, { agent, items: [agent] });
    }
    return Array.from(groups.values());
  }, [agents]);
  const visibleAgentGroups = showDuplicateAgents
    ? agents.map(agent => ({ agent, items: [agent] }))
    : agentGroups;
  const [showAgentEditor,setShowAgentEditor] = useState(false);
  const [agentSaving,setAgentSaving] = useState(false);
  const [agentForm,setAgentForm] = useState({id:"",name:"New AI agent",description:"Configure this agent with a clear task and approved tools.",provider:"openrouter",model:"gpt-4o-mini",systemPrompt:"You are an AUTONOMIQ workflow agent. Follow the task instructions and return concise structured results.",temperature:"0.2",maxTokens:"1200",isActive:true});
  const [integrationRecords,setIntegrationRecords] = useState<IntegrationRecord[]>([]);
  const [showProviderForm,setShowProviderForm] = useState(false);
  const [providerName,setProviderName] = useState("openrouter");
  const [providerLabel,setProviderLabel] = useState("OpenRouter");
  const [providerModel,setProviderModel] = useState("gpt-4o-mini");
  const [providerBaseUrl,setProviderBaseUrl] = useState("https://openrouter.ai/api/v1");
  const [providerApiKey,setProviderApiKey] = useState("");
  const [providerConsent,setProviderConsent] = useState(false);
  const [versions,setVersions] = useState<WorkflowVersion[]>([]);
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
  const [profileName,setProfileName] = useState("");
  const [profileEmail,setProfileEmail] = useState("");
  const [profileRole,setProfileRole] = useState("");
  const [profileBio,setProfileBio] = useState("");
  const [profileTimezone,setProfileTimezone] = useState("Asia/Kolkata");
  const [profileLoading,setProfileLoading] = useState(true);
  const [profileSaving,setProfileSaving] = useState(false);
  const [profileMessage,setProfileMessage] = useState("");
  const [newPassword,setNewPassword] = useState("");
  const [confirmPassword,setConfirmPassword] = useState("");
  const [passwordSaving,setPasswordSaving] = useState(false);
  const [passwordMessage,setPasswordMessage] = useState("");
  const [savedCredentials,setSavedCredentials] = useState<string[]>([]);
  const [templates,setTemplates] = useState<TemplateRecord[]>([]);
  const [templatesLoading,setTemplatesLoading] = useState(false);
  const [creatingTemplate,setCreatingTemplate] = useState("");
  const [workspaceSettings,setWorkspaceSettings] = useState<Record<string,unknown>>({});
  const [settingsLoading,setSettingsLoading] = useState(false);
  const [settingsSaving,setSettingsSaving] = useState(false);
  const [securityEvents,setSecurityEvents] = useState<SecurityEvent[]>([]);
  const [securityEventsLoading,setSecurityEventsLoading] = useState(false);
  const [securityEventsError,setSecurityEventsError] = useState("");
  const [showCredential,setShowCredential] = useState(false);
  const [credentialName,setCredentialName] = useState("");
  const [credentialValue,setCredentialValue] = useState("");
  const [toast,setToast] = useState("");
  const [isEditorFullscreen,setIsEditorFullscreen] = useState(false);
  const editorSectionRef = useRef<HTMLElement|null>(null);

  useEffect(() => {
    let active=true;
    const loadProfile=async()=>{
      try{const supabase=createClient();const {data,error}=await supabase.auth.getUser();if(error)throw error;if(!active)return;const user=data.user;if(!user)return;const metadata=user.user_metadata||{};setProfileEmail(user.email||"");setProfileName(metadata.full_name||metadata.name||"");setProfileRole(metadata.role||"");setProfileBio(metadata.bio||"");setProfileTimezone(metadata.timezone||"Asia/Kolkata");}
      catch{if(active)setProfileMessage("Could not load your account details. Please refresh and try again.");}
      finally{if(active)setProfileLoading(false);}
    };loadProfile();return()=>{active=false;};
  },[]);

  const loadSecurityEvents = useCallback(async () => {
    setSecurityEventsLoading(true);
    setSecurityEventsError("");
    try {
      const response = await fetch("/api/security/events", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Security activity is unavailable.");
      setSecurityEvents(Array.isArray(data.events) ? data.events : []);
    } catch (error) {
      setSecurityEventsError(error instanceof Error ? error.message : "Could not load security activity.");
    } finally {
      setSecurityEventsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeView === "Settings" && settingsTab === "Security") void loadSecurityEvents();
  }, [activeView, settingsTab, loadSecurityEvents]);

  const saveProfile=async()=>{setProfileSaving(true);setProfileMessage("");try{const supabase=createClient();const {error}=await supabase.auth.updateUser({data:{full_name:profileName.trim(),role:profileRole.trim(),bio:profileBio.trim(),timezone:profileTimezone}});if(error)throw error;setProfileMessage("Profile details saved successfully.");flash("Profile updated");}catch(e){setProfileMessage(e instanceof Error?e.message:"Unable to save profile.");}finally{setProfileSaving(false);}};

  const changePassword=async()=>{setPasswordMessage("");if(newPassword.length<12||newPassword.length>128){setPasswordMessage("Use 12–128 characters for your new password.");return;}if(newPassword!==confirmPassword){setPasswordMessage("The passwords do not match.");return;}setPasswordSaving(true);try{const supabase=createClient();const {data:{session}}=await supabase.auth.getSession();if(!session?.access_token)throw new Error("Your session expired. Please sign in again.");const {data,error}=await supabase.functions.invoke("password-guard",{body:{action:"update-password",password:newPassword},headers:{Authorization:"Bearer "+session.access_token}});if(error)throw error;if(!data?.ok)throw new Error(data?.error||"Password security check could not be completed.");setNewPassword("");setConfirmPassword("");setPasswordMessage("Password changed successfully.");flash("Password updated");}catch(e){setPasswordMessage(e instanceof Error?e.message:"Unable to change password.");}finally{setPasswordSaving(false);}};

  useEffect(() => {
    const syncFullscreen = () => setIsEditorFullscreen(document.fullscreenElement === editorSectionRef.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);
  const refreshWorkflows = useCallback(async () => {
    setLoadingWorkflows(true);
    try {
      const response = await fetch("/api/workflows", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load workflows");
      const items = Array.isArray(data.workflows) ? data.workflows as WorkflowRecord[] : [];
      setWorkflows(items); return items;
    } catch (error) { flash(error instanceof Error ? error.message : "Could not load workflows"); return []; }
    finally { setLoadingWorkflows(false); }
  }, []);
  useEffect(() => { void refreshWorkflows(); }, [refreshWorkflows]);
  const openWorkflow = useCallback(async (item: WorkflowRecord) => {
    try {
      const response = await fetch("/api/workflows/" + item.id + "/versions", { cache: "no-store" });
      const history = await response.json();
      if (!response.ok) throw new Error(history.error || "Could not open workflow");
      const definition = history.versions?.[0]?.definition;
      if (!definition) throw new Error("This workflow has no saved version yet.");
      setWorkflowId(item.id); setWorkflowName(item.name);
      setNodes(Array.isArray(definition.nodes) ? definition.nodes : []);
      setEdges(Array.isArray(definition.edges) ? definition.edges : []);
      setActiveView("Workflows"); setActiveTab("Editor"); setSelectedNode(null); setShowWorkflowEditor(true);
      flash("Opened " + item.name);
    } catch (error) { flash(error instanceof Error ? error.message : "Could not open workflow"); }
  }, [setNodes, setEdges]);

  const loadSchedules=useCallback(async()=>{setSchedulesLoading(true);setSchedulesError("");try{const response=await fetch("/api/schedules",{cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||"Could not load schedules");setSchedules(Array.isArray(data.schedules)?data.schedules:[]);}catch(e){setSchedulesError(e instanceof Error?e.message:"Unable to load schedules");}finally{setSchedulesLoading(false);}},[]);

  useEffect(()=>{if(activeView==="Schedules")void loadSchedules();},[activeView,loadSchedules]);

  const deleteSchedule=async(schedule:ScheduleRecord)=>{
    const workflowName=schedule.workflows?.name||"this workflow";
    if(!window.confirm('Delete the schedule for "'+workflowName+'"? Future recurring runs will stop. Already queued or running executions will not be affected, and past execution history will be kept.'))return;
    setDeletingScheduleId(schedule.id);
    try{
      const response=await fetch("/api/schedules?id="+encodeURIComponent(schedule.id),{method:"DELETE"});
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.error||"Could not delete schedule");
      setSchedules(current=>current.filter(item=>item.id!==schedule.id));
      flash("Schedule deleted · execution history preserved");
    }catch(error){flash(error instanceof Error?error.message:"Could not delete schedule");}
    finally{setDeletingScheduleId(null);}
  };

  useEffect(()=>{
    if(activeView==="AI Agents") fetch("/api/agents",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>setAgents(d?.agents||[])).catch(()=>{});
    if(activeView==="Templates"){setTemplatesLoading(true);fetch("/api/templates",{cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not load templates");setTemplates(d.templates||[]);}).catch(e=>flash(e instanceof Error?e.message:"Could not load templates")).finally(()=>setTemplatesLoading(false));}
    if(activeView==="Settings"){setSettingsLoading(true);fetch("/api/settings",{cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not load preferences");setWorkspaceSettings(d.preferences||{});}).catch(e=>flash(e instanceof Error?e.message:"Could not load settings")).finally(()=>setSettingsLoading(false));}
    if(activeView==="Integrations"||activeView==="Credentials") fetch("/api/integrations/oauth").then(r=>r.ok?r.json():null).then(d=>setIntegrationRecords(d?.integrations||[])).catch(()=>{});
    if(activeView==="Executions"||activeTab==="Runs") fetch("/api/runs").then(r=>r.ok?r.json():null).then(d=>setRuns(d?.runs||[])).catch(()=>{});
    if(activeTab==="Versions"&&workflowId) fetch("/api/workflows/"+workflowId+"/versions").then(r=>r.ok?r.json():null).then(d=>setVersions(d?.versions||[])).catch(()=>{});
  },[activeTab,workflowId,activeView]);

  const saveWorkflow=async():Promise<string|null>=>{
    setSaving(true);
    try{
      const response=await fetch("/api/workflows",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:workflowId,name:workflowName,description:"",status:"draft",changeNote:"Saved from workflow editor",definition:{nodes,edges}})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||"Save failed");
      setWorkflowId(result.workflow.id);setWorkflowName(result.workflow.name);
      await refreshWorkflows();
      flash("Workflow saved · version "+result.workflow.current_version);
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
  const deleteWorkflow=async(item:WorkflowRecord)=>{
    if(!window.confirm('Delete "'+item.name+'" and its saved versions? This cannot be undone.'))return;
    setDeletingWorkflowId(item.id);
    try{
      const response=await fetch("/api/workflows",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:item.id})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||"Could not delete workflow");
      if(workflowId===item.id){setWorkflowId(null);setWorkflowName("Untitled workflow");setNodes([]);setEdges([]);setShowWorkflowEditor(false);setSelectedNode(null);}
      await refreshWorkflows();
      flash("Workflow deleted");
    }catch(error){flash(error instanceof Error?error.message:"Could not delete workflow");}
    finally{setDeletingWorkflowId(null);}
  };
  const deleteAllWorkflows=async()=>{
    if(!workflows.length)return;
    if(!window.confirm("Delete all "+workflows.length+" workflows, saved versions, triggers, and execution history in this workspace? This cannot be undone."))return;
    setDeletingWorkflows(true);
    try{
      const response=await fetch("/api/workflows",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({all:true})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||"Could not delete workflows");
      setWorkflowId(null);setWorkflowName("Untitled workflow");setNodes([]);setEdges([]);setShowWorkflowEditor(false);setSelectedNode(null);
      await refreshWorkflows();
      flash("Deleted "+(result.deletedCount??workflows.length)+" workflows");
    }catch(error){flash(error instanceof Error?error.message:"Could not delete workflows");}
    finally{setDeletingWorkflows(false);}
  };
  const openAgentEditor=(agent?:AgentRecord)=>{setAgentForm({id:agent?.id||"",name:agent?.name||"New AI agent",description:agent?.description||"Configure this agent with a clear task and approved tools.",provider:agent?.model_provider||"openrouter",model:agent?.model_name||"gpt-4o-mini",systemPrompt:agent?.system_prompt||"You are an AUTONOMIQ workflow agent. Follow the task instructions and return concise structured results.",temperature:String(agent?.configuration?.temperature??0.2),maxTokens:String(agent?.configuration?.maxTokens??1200),isActive:agent?.is_active!==false});setShowAgentEditor(true);};
  const createAgent=()=>openAgentEditor();
  const saveAgent=async()=>{if(!agentForm.name.trim()||!agentForm.systemPrompt.trim())return;setAgentSaving(true);try{const r=await fetch("/api/agents",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:agentForm.id||undefined,name:agentForm.name.trim(),description:agentForm.description,provider:agentForm.provider,model:agentForm.model.trim(),systemPrompt:agentForm.systemPrompt,configuration:{temperature:Math.min(1,Math.max(0,Number(agentForm.temperature)||0)),maxTokens:Math.min(4000,Math.max(64,Number(agentForm.maxTokens)||1200))},isActive:agentForm.isActive})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not save agent");setAgents(current=>[d.agent,...current.filter(item=>item.id!==d.agent.id)]);setShowAgentEditor(false);flash(agentForm.id?"Agent updated":"AI agent created");}catch(e){flash(e instanceof Error?e.message:"Could not save agent");}finally{setAgentSaving(false);}};
  const onConnect = useCallback((connection:Connection)=>{setEdges((eds)=>addEdge({...connection,animated:true},eds));flash("Connection added to canvas");},[setEdges]);
  const addNode = (item:typeof palette[number]) => {
    const id=String(Date.now());
    const next:FlowNode={id,type:"workflow",position:{x:250+Math.round(Math.random()*60),y:800+nodes.length*35},data:{title:item.label,subtitle:item.subtitle,category:item.category,categoryLabel:item.categoryLabel,icon:item.icon,accent:item.accent,config:item.category==="agent"?{systemPrompt:"You are an AUTONOMIQ workflow agent. Use only the task context and connected tools supplied by the workflow. Never claim an action was completed unless a tool result confirms it.",temperature:0.2,maxTokens:1200}:item.category==="condition"?{operator:"equals",path:"value",value:true}:item.category==="database"?{mapping:{}}:{}}};
    setNodes(current=>[...current,next]);setShowPalette(false);setSelectedNode(next);flash(item.label+" added");
  };
  const runWorkflow = async () => { let id=workflowId; if(!id) id=await saveWorkflow(); else await saveWorkflow(); if(!id)return; setRunning(true); try { const response=await fetch("/api/runs",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workflowId:id,triggerType:"manual",input:{}})}); const result=await response.json(); if(!response.ok)throw new Error(result.error||"Could not queue run"); flash("Execution queued · "+result.run.id.slice(0,8)); setActiveTab("Runs"); } catch(e){flash(e instanceof Error?e.message:"Execution could not start");} finally{setRunning(false);} };
  const filteredPalette = useMemo(()=>palette.filter(x=>x.label.toLowerCase().includes(search.toLowerCase())),[search]);
  const createWorkflow = async () => {
    const name = newWorkflowName.trim(); if (!name) return; setSaving(true);
    try {
      const response = await fetch("/api/workflows", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({name,description:"",status:"draft",changeNote:"New workflow draft",definition:{nodes:[],edges:[]}}) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not create draft");
      const item = data.workflow as WorkflowRecord;
      setWorkflowId(item.id); setWorkflowName(item.name); setNodes([]); setEdges([]); setSelectedNode(null);
      setActiveView("Workflows"); setActiveTab("Editor"); setShowWorkflowEditor(true); setShowNewWorkflow(false); setNewWorkflowName("");
      await refreshWorkflows(); flash("Draft created and saved to your workspace");
    } catch (error) { flash(error instanceof Error ? error.message : "Could not create draft"); }
    finally { setSaving(false); }
  };
  const duplicateWorkflow = async () => {
    try {
      const response = await fetch("/api/workflows", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({name:workflowName+" (copy)",description:"Copied workflow",status:"draft",changeNote:"Duplicated from editor",definition:{nodes,edges}}) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not duplicate workflow");
      await refreshWorkflows(); await openWorkflow(data.workflow as WorkflowRecord); flash("Workflow duplicated as a new draft");
    } catch (error) { flash(error instanceof Error ? error.message : "Could not duplicate workflow"); }
  };
  const exportWorkflow = () => {
    const blob = new Blob([JSON.stringify({name:workflowName,nodes,edges},null,2)],{type:"application/json"});
    const url = URL.createObjectURL(blob); const anchor = document.createElement("a");
    anchor.href=url; anchor.download=(workflowName.trim().replace(/[^a-z0-9-_]+/gi,"-")||"workflow")+".json";
    anchor.click(); URL.revokeObjectURL(url); flash("Workflow JSON exported");
  };
  const pageTitle = activeView==="Workflows"?"Workflows":activeView;
  const filteredTemplates=templates.filter(t=>(templateCategory==="All"||t.category===templateCategory)&&(t.name+" "+t.description+" "+t.tags.join(" ")).toLowerCase().includes(query.toLowerCase()));
  const filteredRuns=runs.filter(r=>runFilter==="All"||r.status===runFilter);
  const filteredSchedules=schedules.filter(schedule=>scheduleFilter==="All"||(scheduleFilter==="Active"?schedule.enabled:!schedule.enabled));

  return <main className="app-shell">
    {sidebarOpen&&<button type="button" className="sidebar-backdrop" aria-label="Close navigation" onClick={()=>setSidebarOpen(false)}/>}
    {sidebarOpen&&<aside className="sidebar">
      <div className="brand-row"><div className="brand-symbol"><img src="/autonomiq-mark.svg" alt="AUTONOMIQ logo" width="34" height="34"/></div><div className="brand-wordmark"><b>AUTONOMIQ</b><span>WORKFLOW STUDIO</span></div><button className="sidebar-collapse" onClick={()=>setSidebarOpen(false)} aria-label="Collapse sidebar"><PanelLeftClose size={17}/></button></div>
      <div className="workspace-select workspace-select-static"><span className="workspace-avatar">W</span><span className="workspace-meta"><b>Workspace</b><small>Account workspace</small></span></div>
      {navGroups.map(group=><div key={group.title}><div className="side-caption">{group.title}</div><nav className="side-nav">{group.items.map(([label,Icon])=><button key={label} onClick={()=>{if(label==="AI Builder"){window.location.assign("/ai-builder");return;}if(label==="Website Lab"){window.location.assign("/website-audits");return;}setActiveView(label);if(label==="Workflows"){setShowWorkflowEditor(false);setSelectedNode(null);}}} className={activeView===label?"side-link active":"side-link"}><Icon size={17}/><span>{label}</span></button>)}</nav></div>)}
      <div className="sidebar-spacer"/>
      <button type="button" className="user-profile" onClick={()=>{setActiveView("Settings");setSettingsTab("Profile");setSelectedNode(null);}} aria-label="Open account profile">
        <span className="user-avatar">{profileName.trim().charAt(0).toUpperCase()||profileEmail.trim().charAt(0).toUpperCase()||"U"}</span>
        <span><b>{profileName.trim()||"Your account"}</b><small>{profileEmail||"Workspace member"}</small></span>
        <MoreHorizontal size={16}/>
      </button>
    </aside>}
    <section className="workspace-main">
      <header className="top-header"><div className="header-left">{!sidebarOpen&&<button className="header-icon" onClick={()=>setSidebarOpen(true)} aria-label="Expand sidebar"><PanelLeftOpen size={18}/></button>}<div className="breadcrumbs"><span>Workspace</span><b>/</b><strong>{pageTitle}</strong>{activeView==="Workflows"&&<><b>/</b><strong>{workflowName}</strong></>}</div></div><div className="header-right"><button className="header-icon" aria-label="Notifications" onClick={()=>flash("You're all caught up")}><Bell size={17}/></button><button className="header-icon" aria-label="Help" onClick={()=>setActiveView("Help & docs")}><CircleHelp size={17}/></button><button className="header-icon" aria-label="Sign out" title="Sign out" onClick={async()=>{try{const supabase=createClient();const {error}=await supabase.auth.signOut();if(error)throw error;window.location.assign("/login");}catch(e){flash(e instanceof Error?e.message:"Unable to sign out. Please retry.");}}}><LogOut size={17}/></button><button type="button" className="header-avatar" aria-label="Open your profile" title="Your profile" onClick={()=>{setActiveView("Settings");setSettingsTab("Profile");setSelectedNode(null);}}>{profileName.trim().charAt(0).toUpperCase()||profileEmail.trim().charAt(0).toUpperCase()||"U"}</button></div></header>
      <div className="page-content">
        {activeView==="Home"&&<><PageHeading eyebrow="WORKSPACE OVERVIEW" title="Welcome to AUTONOMIQ" description="Build, manage, and run intelligent automations from one workspace." action={<><button className="button-primary" onClick={()=>{setActiveView("Workflows");setShowNewWorkflow(true);}}><Plus size={14}/> New workflow</button><button className="button-quiet" onClick={()=>window.location.assign("/ai-builder")}><Sparkles size={14}/> AI Builder</button></>}/><div className="notice-panel"><Workflow size={18}/><div><b>Your workspace is ready</b><p>Your saved workflows, drafts, and projects are available on the Workflows page.</p><button className="button-quiet small-button" onClick={()=>{setActiveView("Workflows");setShowWorkflowEditor(false);}}>View workflows <ArrowRight size={13}/></button></div></div>
          <section className="home-overview-grid">
            <div className="home-demo-card">
              <div className="home-demo-head">
                <div><span className="home-section-kicker"><i/> AUTOMATION STUDIO</span><h2>See automation in motion</h2><p>A preview of how a workflow moves from trigger to action.</p></div>
                <span className="home-demo-badge"><span/> DEMO SIMULATION</span>
              </div>
              <div className="home-flow-stage" aria-label="Illustrative simulated automation flow">
                <div className="home-flow-line"><i/></div>
                <div className="home-flow-node trigger"><span className="home-flow-icon"><Webhook size={17}/></span><small>TRIGGER</small><b>New request</b><em><span/> Received</em></div>
                <div className="home-flow-connector"><i/></div>
                <div className="home-flow-node agent"><span className="home-flow-icon"><Bot size={17}/></span><small>AI AGENT</small><b>Understand task</b><em><span/> Processing</em></div>
                <div className="home-flow-connector"><i/></div>
                <div className="home-flow-node logic"><span className="home-flow-icon"><GitBranch size={17}/></span><small>CONDITION</small><b>Check details</b><em><span/> Evaluating</em></div>
                <div className="home-flow-connector"><i/></div>
                <div className="home-flow-node action"><span className="home-flow-icon"><Globe2 size={17}/></span><small>ACTION</small><b>Send response</b><em><span/> Ready</em></div>
              </div>
              <div className="home-demo-foot"><span><Activity size={14}/> Sample run timeline</span><span className="home-demo-disclaimer">Illustrative only · No real workflow is running</span></div>
              <div className="home-timeline"><div className="home-timeline-track"><i/></div><span>Request received</span><b>AI analysis</b><span>Condition checked</span><span>Action preview</span></div>
            </div>
            <div className="home-side-stack">
              <div className="home-mini-card home-gradient-card"><span className="home-mini-icon"><Sparkles size={17}/></span><div><small>BUILD FASTER</small><b>Start with AI Builder</b><p>Describe an idea and shape it into a workflow.</p></div><button onClick={()=>window.location.assign("/ai-builder")}>Open AI Builder <ArrowRight size={13}/></button><div className="home-orbit home-orbit-one"/><div className="home-orbit home-orbit-two"/></div>
              <div className="home-mini-card home-quick-card"><div className="home-quick-heading"><b>Quick actions</b><span>YOUR WORKSPACE</span></div><button onClick={()=>{setActiveView("Workflows");setShowNewWorkflow(true);}}><span><Plus size={15}/></span><div><b>Create a workflow</b><small>Start with a blank canvas</small></div><ArrowRight size={14}/></button><button onClick={()=>setActiveView("Templates")}><span><LayoutGrid size={15}/></span><div><b>Explore templates</b><small>Browse ready-made ideas</small></div><ArrowRight size={14}/></button><button onClick={()=>setActiveView("Executions")}><span><Activity size={15}/></span><div><b>View executions</b><small>Check your real run history</small></div><ArrowRight size={14}/></button></div>
            </div>
          </section>
          <div className="home-bottom-note"><span><ShieldCheck size={14}/></span><p><b>Your automations stay in your control.</b> The animated flow above is a visual demo, not a live execution or connected integration.</p></div></>}

        {activeView==="Workflows"&&<>{showWorkflowEditor?<section className="workflow-heading"><div className="heading-main"><div className="eyebrow"><i/> WORKFLOW BUILDER <span className="draft-label">DRAFT</span></div>{editingName?<input className="workflow-name-input" value={workflowName} autoFocus onChange={e=>setWorkflowName(e.target.value)} onBlur={()=>setEditingName(false)} onKeyDown={e=>e.key==="Enter"&&setEditingName(false)}/>:<h1 onClick={()=>setEditingName(true)} title="Click to rename">{workflowName}<button className="rename-icon"><Settings2 size={15}/></button></h1>}<p>Design, connect, and automate your processes with intelligent workflows.</p></div><div className="heading-buttons"><button className="button-quiet" onClick={()=>setShowNewWorkflow(true)}><Plus size={14}/> New workflow</button><button className="button-quiet" onClick={saveWorkflow} disabled={saving}><Save size={15}/> {saving?"Saving…":"Save draft"}</button><button className="button-primary" onClick={runWorkflow} disabled={running}><Play size={14} fill="currentColor"/>{running?"Testing…":"Test workflow"}</button><button className="button-quiet" onClick={duplicateWorkflow} disabled={!workflowId}><Copy size={14}/> Duplicate</button></div></section>:<PageHeading eyebrow="WORKFLOW LIBRARY" title="Workflows" description="Browse your saved drafts and projects. Open any workflow to continue building or testing it." action={<button className="button-primary" onClick={()=>setShowNewWorkflow(true)}><Plus size={14}/> New workflow</button>}/>}
          
          {!showWorkflowEditor&&<section className="workflow-library">
            <div className="workflow-library-head"><div><h2>Your workflows</h2><p>Saved drafts and projects. Deleting a workflow also removes its linked run history.</p></div>
              <div className="workflow-library-actions">
                <button className={workflowFilter==="all"?"library-filter active":"library-filter"} onClick={()=>setWorkflowFilter("all")}>All <span>{workflows.length}</span></button>
                <button className={workflowFilter==="draft"?"library-filter active":"library-filter"} onClick={()=>setWorkflowFilter("draft")}>Drafts <span>{workflows.filter(w=>w.status==="draft").length}</span></button>
                <button className={workflowFilter==="projects"?"library-filter active":"library-filter"} onClick={()=>setWorkflowFilter("projects")}>Projects <span>{workflows.filter(w=>w.status!=="draft").length}</span></button>
                <button className="button-quiet small-button" onClick={()=>void refreshWorkflows()} disabled={loadingWorkflows}><RefreshCw size={13}/> Refresh</button>
                <button className="button-danger small-button" onClick={deleteAllWorkflows} disabled={workflows.length===0||deletingWorkflows}><Trash2 size={13}/>{deletingWorkflows?"Deleting…":"Delete all"}</button>
              </div></div>
            {loadingWorkflows?<div className="workflow-library-empty">Loading saved workflows…</div>:
              visibleWorkflows.length===0?<div className="workflow-library-empty"><Workflow size={20}/><b>{workflowFilter==="draft"?"No drafts yet":workflowFilter==="projects"?"No projects yet":"No workflows yet"}</b><span>Create a workflow and it will appear here automatically.</span></div>:
              <div className="workflow-library-list">{visibleWorkflows.map(item=>
                <div className={workflowId===item.id?"workflow-library-row current":"workflow-library-row"} key={item.id}>
                  <div className="workflow-library-icon"><Workflow size={16}/></div>
                  <div className="workflow-library-info"><b>{item.name}</b><small>{item.status==="draft"?"Draft":"Published"} · v{item.current_version} · Updated {new Date(item.updated_at).toLocaleDateString()}</small></div>
                  <button className="button-quiet small-button" onClick={()=>void openWorkflow(item)}><span>Open</span><ArrowRight size={13}/></button>
                  <button className="button-danger small-button" onClick={()=>void deleteWorkflow(item)} disabled={deletingWorkflowId===item.id}><Trash2 size={13}/><span>{deletingWorkflowId===item.id?"Deleting…":"Delete"}</span></button>
                </div>)}</div>}
          </section>}
          {showWorkflowEditor&&<section ref={editorSectionRef} className={`editor-section${isEditorFullscreen?" editor-fullscreen":""}`}><div className="editor-toolbar"><div className="editor-tabs">{["Editor","Runs","Versions"].map(tab=><button key={tab} className={activeTab===tab?"editor-tab selected":"editor-tab"} onClick={()=>setActiveTab(tab)}>{tab}</button>)}</div><div className="editor-tools"><span className="autosave"><i/> {workflowId?"Saved · cloud":"Unsaved draft"}</span><button className="button-quiet small-button" onClick={exportWorkflow}><Copy size={14}/> Export JSON</button><button className="button-quiet small-button fullscreen-toggle" onClick={toggleEditorFullscreen} aria-label={isEditorFullscreen?"Exit full screen":"Enter full screen"} title={isEditorFullscreen?"Exit full screen":"Enter full screen"}>{isEditorFullscreen?"↙":"⛶"} <span>{isEditorFullscreen?"Exit full screen":"Full screen"}</span></button><button className="button-primary small-button" onClick={()=>setShowPalette(true)}><Plus size={14}/> Add node</button></div></div><div className="editor-body"><div className="canvas-area"><div className="canvas-topline"><div><span className="canvas-live-dot"/> CANVAS <span className="canvas-separator">/</span> {nodes.length} NODES</div><div className="canvas-hint"><Command size={12}/> Drag nodes · Connect handles</div></div>{activeTab==="Editor"?<ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} nodeTypes={nodeTypes} fitView fitViewOptions={{padding:.25}} onNodeClick={(_,node)=>setSelectedNode(node as FlowNode)} onPaneClick={()=>setSelectedNode(null)} minZoom={.25} maxZoom={1.5} defaultEdgeOptions={{style:{stroke:"#5968ff",strokeWidth:1.6},labelStyle:{fill:"#aab4d1",fontSize:10},labelBgStyle:{fill:"#11172a",fillOpacity:1}}}><Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#343d5c"/><Controls showInteractive={false}/><MiniMap pannable zoomable nodeColor={node=>node.data?.accent==="mint"?"#35FEE4":node.data?.accent==="violet"?"#9A83FF":node.data?.accent==="amber"?"#F3BB62":"#55A8FF"} maskColor="rgba(5,6,15,.72)"/></ReactFlow>:activeTab==="Runs"?<div className="data-list">{runs.length?runs.map(run=><div className="data-row" key={run.id}><b>{run.workflows?.name||"Workflow execution"}</b><span>{run.status} · v{run.workflow_version}</span><small>{new Date(run.created_at).toLocaleString()}</small></div>):<div className="empty-tab"><Activity size={26}/><b>No executions yet</b><span>Run a saved workflow to see execution history here.</span></div>}</div>:<div className="data-list">{versions.length?versions.map(v=><div className="data-row" key={v.id}><b>Version {v.version}</b><span>{v.change_note||"Workflow update"}</span><small>{new Date(v.created_at).toLocaleString()}</small></div>):<div className="empty-tab"><GitBranch size={26}/><b>No versions yet</b><span>Save your workflow to create its first version.</span></div>}</div>}</div>
            {showPalette&&<div className="node-picker"><div className="picker-head"><div><b>Add a node</b><small>Choose a building block</small></div><button onClick={()=>setShowPalette(false)} aria-label="Close"><X size={17}/></button></div><div className="picker-search"><Search size={14}/><input placeholder="Search nodes…" value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="picker-list">{filteredPalette.map(item=>{const Icon=iconMap[item.icon]||Sparkles;return <button className="picker-item" key={item.label} onClick={()=>addNode(item)}><span className={`picker-icon ${item.accent}`}><Icon size={16}/></span><span><b>{item.label}</b><small>{item.subtitle}</small></span><Plus size={15}/></button>})}</div></div>}</div>
            {selectedNode&&<aside className="inspector">
              <div className="inspector-head">
                <div><span>NODE CONFIGURATION</span><b>{selectedNode.data.title}</b><small>{selectedNode.data.categoryLabel||selectedNode.data.category.toUpperCase()} · {selectedNode.id}</small></div>
                <button onClick={()=>setSelectedNode(null)} aria-label="Close inspector"><X size={17}/></button>
              </div>
              <div className="inspector-content">
                <label>Node name</label>
                <input value={selectedNode.data.title} onChange={e=>{const title=e.target.value;setNodes(current=>current.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,title}}:n));setSelectedNode({...selectedNode,data:{...selectedNode.data,title}});}}/>
                <label>Description</label>
                <textarea value={selectedNode.data.subtitle} onChange={e=>{const subtitle=e.target.value;setNodes(current=>current.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,subtitle}}:n));setSelectedNode({...selectedNode,data:{...selectedNode.data,subtitle}});}} rows={2}/>
                <div className="inspector-config-section"><div className="inspector-section-title">Node settings <span>CONFIG</span></div>
                  {selectedNode.data.category==="trigger"&&<><label>Trigger type</label><select value={String(selectedNode.data.config?.trigger||"manual")} onChange={e=>{const config={...selectedNode.data.config,trigger:e.target.value};setNodes(ns=>ns.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,config}}:n));setSelectedNode(n=>n?{...n,data:{...n.data,config}}:n);}}><option value="manual">Manual</option><option value="schedule">Schedule</option><option value="webhook">Webhook</option></select></>}
                  {selectedNode.data.category==="agent"&&<><label>System instructions</label><textarea rows={5} value={String(selectedNode.data.config?.systemPrompt||"")} onChange={e=>{const config={...selectedNode.data.config,systemPrompt:e.target.value};setNodes(ns=>ns.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,config}}:n));setSelectedNode(n=>n?{...n,data:{...n.data,config}}:n);}} placeholder="Describe how this agent should reason and respond"/><div className="inspector-grid"><div><label>Temperature</label><input type="number" min="0" max="1" step="0.1" value={String(selectedNode.data.config?.temperature??0.2)} onChange={e=>{const config={...selectedNode.data.config,temperature:Math.max(0,Math.min(1,Number(e.target.value)||0))};setNodes(ns=>ns.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,config}}:n));setSelectedNode(n=>n?{...n,data:{...n.data,config}}:n);}}/></div><div><label>Max tokens</label><input type="number" min="64" max="4000" value={String(selectedNode.data.config?.maxTokens??1200)} onChange={e=>{const config={...selectedNode.data.config,maxTokens:Math.max(64,Math.min(4000,Number(e.target.value)||1200))};setNodes(ns=>ns.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,config}}:n));setSelectedNode(n=>n?{...n,data:{...n.data,config}}:n);}}/></div></div></>}
                  {selectedNode.data.category==="condition"&&<><label>Input path</label><input value={String(selectedNode.data.config?.path||"value")} onChange={e=>{const config={...selectedNode.data.config,path:e.target.value};setNodes(ns=>ns.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,config}}:n));setSelectedNode(n=>n?{...n,data:{...n.data,config}}:n);}}/><label>Operator</label><select value={String(selectedNode.data.config?.operator||"equals")} onChange={e=>{const config={...selectedNode.data.config,operator:e.target.value};setNodes(ns=>ns.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,config}}:n));setSelectedNode(n=>n?{...n,data:{...n.data,config}}:n);}}><option value="equals">Equals</option><option value="not_equals">Does not equal</option><option value="contains">Contains</option><option value="greater_than">Greater than</option><option value="less_than">Less than</option></select><label>Compare with</label><input value={String(selectedNode.data.config?.value??"")} onChange={e=>{const config={...selectedNode.data.config,value:e.target.value};setNodes(ns=>ns.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,config}}:n));setSelectedNode(n=>n?{...n,data:{...n.data,config}}:n);}}/></>}
                  {selectedNode.data.category==="database"&&<><label>Output mapping (JSON)</label><textarea rows={5} value={JSON.stringify(selectedNode.data.config?.mapping||{},null,2)} onChange={e=>{try{const mapping=JSON.parse(e.target.value);if(mapping&&typeof mapping==="object"&&!Array.isArray(mapping)){const config={...selectedNode.data.config,mapping};setNodes(ns=>ns.map(n=>n.id===selectedNode.id?{...n,data:{...n.data,config}}:n));setSelectedNode(n=>n?{...n,data:{...n.data,config}}:n);}}catch{}}}/><p className="inspector-help">Enter a JSON object. It is validated when the workflow is saved.</p></>}
                  {!["trigger","agent","condition","database"].includes(selectedNode.data.category)&&<div className="inspector-note"><Sparkles size={15}/><span>This node type uses its default runtime configuration. Add a supported integration or AI node to configure its actions.</span></div>}
                </div>
                <div className="inspector-note"><ShieldCheck size={15}/><span>Changes stay in this editor until you save the workflow. Secrets must be stored in Integrations, never in node settings.</span></div>
                <button className="delete-node" onClick={()=>{setNodes(current=>current.filter(n=>n.id!==selectedNode.id));setEdges(current=>current.filter(e=>e.source!==selectedNode.id&&e.target!==selectedNode.id));setSelectedNode(null);flash("Node removed");}}><Trash2 size={14}/> Delete node</button>
              </div>
            </aside>}</section>}</>}

        {activeView==="AI Agents"&&<><PageHeading eyebrow="INTELLIGENCE" title="AI Agents" description="Create focused agents that reason, use tools, and complete multi-step tasks." action={<button className="button-primary" onClick={createAgent}><Plus size={15}/> Create agent</button>}/><div className="agent-hero"><div className="hero-orb"><Bot size={30}/></div><div><span className="eyebrow">AUTONOMOUS WORKERS</span><h2>Give your workflows a brain.</h2><p>Build agents with clear goals, trusted tools, and controlled autonomy.</p></div><div className="hero-count"><b>{String(agents.length).padStart(2,"0")}</b><small>{agents.length===1?"Saved agent":"Saved agents"}</small></div></div><div className="section-heading"><div><h2>Your agents</h2><p>{agents.length} saved records · {agentGroups.length} unique configurations</p></div>{agents.length>agentGroups.length&&<button className="button-quiet" onClick={()=>setShowDuplicateAgents(value=>!value)}><Activity size={14}/>{showDuplicateAgents?"Hide identical drafts":"Show all saved records"}</button>}</div><div className="agent-grid">{visibleAgentGroups.map(({agent,items})=><AgentCard key={agent.id} name={agent.name} desc={agent.description||"No description"} model={agent.model_name||"Model not configured"} tools={agent.is_active?"Active":"Disabled"} duplicateCount={items.length} onOpen={()=>openAgentEditor(agent)} onDelete={async()=>{if(!window.confirm("Delete agent "+agent.name+"? This will remove its workspace definition."))return;try{const r=await fetch("/api/agents?id="+encodeURIComponent(agent.id),{method:"DELETE"});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not delete agent");setAgents(current=>current.filter(item=>item.id!==agent.id));flash("Agent deleted");}catch(e){flash(e instanceof Error?e.message:"Could not delete agent");}}}/>)}<button className="create-agent-card" onClick={createAgent}><span><Plus size={20}/></span><b>Create a new agent</b><small>Save a persistent agent configuration</small></button></div><div className="section-heading"><div><h2>Model providers</h2><p>Configure an OpenAI-compatible model endpoint and encrypted API key.</p></div><button className="button-quiet" onClick={()=>setShowProviderForm(true)}><Plus size={14}/> Add provider</button></div><div className="data-list"><p className="auth-muted">Providers are stored per workspace. API keys are encrypted in Supabase Vault and are never returned to the browser.</p></div><div className="notice-panel"><ShieldCheck size={18}/><div><b>Human control stays in the loop</b><p>Agent definitions are stored per workspace. Execution requires a configured model provider and approved node types.</p></div></div></>}

        {activeView==="Integrations"&&<><PageHeading eyebrow="CONNECT YOUR STACK" title="Integrations" description="Authorize Google, Slack, GitHub and Microsoft apps for workspace workflows."/><IntegrationsPanel onManageCredentials={()=>setActiveView("Credentials")}/></>}

        {activeView==="Multi-agent"&&<><PageHeading eyebrow="COLLABORATIVE INTELLIGENCE" title="Multi-agent Studio" description="Coordinate specialist agents to research, plan, draft and verify a task."/><MultiAgentPanel/></>}

        {activeView==="Simulation"&&<><PageHeading eyebrow="PRE-FLIGHT CHECKS" title="Automation Simulation" description="Run a static dry-run and inspect risks before activating a workflow."/><WorkflowSimulationPanel/><RecoveryPolicyPanel/></>}

        {activeView==="Agent Marketplace"&&<><PageHeading eyebrow="DISCOVER & SHARE" title="Agent Marketplace" description="Find reusable AI agents or publish your own for other workspaces."/><MarketplacePanel kind="agents"/></>}
        {activeView==="Automation Marketplace"&&<><PageHeading eyebrow="REUSABLE AUTOMATION" title="Automation Marketplace" description="Import ready-made workflows or publish reusable automations from your workspace."/><MarketplacePanel kind="automations"/></>}

        {activeView==="AI Memory"&&<><PageHeading eyebrow="PERSONAL CONTEXT" title="AI Memory" description="Manage the preferences and context your agents are allowed to remember."/><AiMemoryPanel/></>}

        {activeView==="Schedules"&&<><PageHeading eyebrow="AUTOMATION CONTROL" title="Schedules" description="Check every scheduled workflow, its enabled state, and its next execution time." action={<button className="button-quiet" onClick={()=>void loadSchedules()} disabled={schedulesLoading}><RefreshCw size={14}/>{schedulesLoading?"Refreshing…":"Refresh schedules"}</button>}/><div className="table-panel"><div className="table-toolbar"><div><h2>Scheduled workflows</h2><p>{schedules.length} schedule trigger{schedules.length===1?"":"s"} in this workspace</p></div><div className="filter-tabs">{["All","Active","Paused"].map(filter=><button key={filter} className={scheduleFilter===filter?"filter-active":""} onClick={()=>setScheduleFilter(filter)}>{filter}</button>)}</div></div>{schedulesError&&<div className="empty-tab" role="alert">{schedulesError}<button className="button-quiet small-button" onClick={()=>void loadSchedules()}><RefreshCw size={13}/> Try again</button></div>}{!schedulesError&&<div className="data-table"><div className="table-row table-head schedule-table-row"><span>WORKFLOW</span><span>STATUS</span><span>REPEAT</span><span>NEXT RUN</span><span>LAST RUN</span></div>{filteredSchedules.map(schedule=><div className="table-row schedule-table-row" key={schedule.id}><span><b>{schedule.workflows?.name||"Unnamed workflow"}</b><small>{schedule.id.slice(0,8)} · {schedule.timezone||"Timezone not set"}</small></span><span><i className={schedule.enabled?"status-success":"status-failed"}/>{schedule.enabled?"Active":"Paused"}</span><span>{schedule.schedule_cron||"Schedule not configured"}</span><span>{schedule.next_run_at?new Date(schedule.next_run_at).toLocaleString():"Not scheduled"}</span><span className="schedule-last-run"><span>{schedule.last_run_at?new Date(schedule.last_run_at).toLocaleString():"Never"}</span><button type="button" className="schedule-delete-button" onClick={()=>void deleteSchedule(schedule)} disabled={deletingScheduleId===schedule.id} title="Delete schedule" aria-label={"Delete schedule for "+(schedule.workflows?.name||"workflow")}><Trash2 size={14}/>{deletingScheduleId===schedule.id?"Deleting…":"Delete"}</button></span></div>)}</div>}{!schedulesLoading&&!schedulesError&&filteredSchedules.length===0&&<div className="empty-tab">{schedules.length===0?"No scheduled workflows found.":"No schedules match this filter."}</div>}{schedulesLoading&&schedules.length===0&&<div className="empty-tab">Loading your schedules…</div>}</div><div className="notice-panel"><CalendarClock size={18}/><div><b>Schedule monitor</b><p>Delete a schedule to stop future recurring runs. Already queued or running executions are left untouched, and execution history is preserved.</p></div></div></>}

        {activeView==="Executions"&&<><PageHeading eyebrow="OBSERVABILITY" title="Executions" description="Inspect workflow runs, review redacted step and checkpoint logs, and retry failed runs."/><ExecutionsPanel/></>}

        {activeView==="Templates"&&<><PageHeading eyebrow="GET STARTED FASTER" title="Workflow templates" description="Start from a reusable pattern and adapt it to your process." action={<button className="button-quiet" onClick={()=>{setTemplateCategory("All");setQuery("");}}><RefreshCw size={14}/> Reset filters</button>}/><div className="template-filters">{["All","Sales","Support","AI & data","Developer","Marketing","Finance"].map(cat=><button key={cat} className={templateCategory===cat?"filter-active":""} onClick={()=>setTemplateCategory(cat)}>{cat}</button>)}</div><div className="catalog-toolbar"><div className="picker-search"><Search size={14}/><input placeholder="Search templates…" value={query} onChange={e=>setQuery(e.target.value)}/></div><span className="result-count">{filteredTemplates.length} templates</span></div>{templatesLoading?<div className="empty-tab"><Activity size={24}/><b>Loading workflow templates…</b></div>:filteredTemplates.length===0?<div className="empty-tab"><Workflow size={26}/><b>No templates found</b><span>Try another category or search term.</span></div>:<div className="template-grid">{filteredTemplates.map(template=><article className="template-card" key={template.id}><div className="template-card-top"><span>{template.category}</span><small>{template.nodeCount} steps</small></div><h3>{template.name}</h3><p>{template.description}</p><div className="template-tags">{template.tags.map(tag=><span key={tag}>{tag}</span>)}</div><button className="button-primary" disabled={!!creatingTemplate} onClick={async()=>{setCreatingTemplate(template.id);try{const r=await fetch("/api/templates",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({templateId:template.id})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not create workflow");const w=d.workflow;setWorkflowId(w.id);setWorkflowName(w.name);setNodes(w.definition?.nodes||[]);setEdges(w.definition?.edges||[]);setActiveView("Workflows");setActiveTab("Editor");setShowWorkflowEditor(true);await refreshWorkflows();flash("Template added as a draft. Configure its inputs and connections before running.");}catch(e){flash(e instanceof Error?e.message:"Could not use template");}finally{setCreatingTemplate("");}}}>{creatingTemplate===template.id?"Creating…":"Use template"} <ArrowRight size={14}/></button></article>)}</div>}</>}

        {activeView==="Credentials"&&<><PageHeading eyebrow="SECURITY VAULT" title="Credentials" description="Manage encrypted API credentials and connection profiles. A stored key becomes usable only through a supported provider or workflow adapter." action={<button className="button-primary" onClick={()=>setShowCredential(true)}><Plus size={15}/> Add credential</button>}/><div className="credential-warning"><LockKeyhole size={20}/><div><b>Encrypted server-side credential storage</b><p>Credentials are encrypted in Supabase Vault. AUTONOMIQ stores only a reference and never returns the secret to the browser after saving. Generic vault entries do not automatically create API actions; use the matching service connection in Integrations to activate a supported adapter.</p></div></div><div className="table-panel"><div className="table-toolbar"><div><h2>Saved credentials</h2><p>{integrationRecords.length} workspace integrations</p></div></div>{integrationRecords.length===0?<div className="empty-tab"><KeyRound size={26}/><b>No credentials yet</b><span>Add an API credential to create an encrypted integration record.</span><button className="button-quiet" onClick={()=>setShowCredential(true)}><Plus size={14}/> Add credential</button></div>:integrationRecords.map(item=><div className="credential-row" key={item.id}><KeyRound size={17}/><b>{item.display_name}</b><span>{item.provider} · {item.status}</span></div>)}</div>{showCredential&&<div className="modal-backdrop"><div className="modal-card"><div className="modal-title"><div><h2>Add credential</h2><p>The secret is encrypted before storage and never displayed again.</p></div><button onClick={()=>setShowCredential(false)}><X size={18}/></button></div><label>Credential name</label><input value={credentialName} onChange={e=>setCredentialName(e.target.value)} placeholder="e.g. Demo API token"/><label>API key / token</label><input type="password" value={credentialValue} onChange={e=>setCredentialValue(e.target.value)} placeholder="Paste provider credential"/><div className="modal-actions"><button className="button-quiet" onClick={()=>setShowCredential(false)}>Cancel</button><button className="button-primary" onClick={async()=>{if(!credentialName.trim()||!credentialValue)return;try{const r=await fetch("/api/integrations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({provider:credentialName.trim().toLowerCase().replace(/\\s+/g,"-"),displayName:credentialName.trim(),secret:credentialValue})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not save credential");setIntegrationRecords(old=>[d.integration,...old]);setCredentialName("");setCredentialValue("");setShowCredential(false);flash("Credential encrypted and saved");}catch(e){flash(e instanceof Error?e.message:"Could not save credential");}}}>Save encrypted credential</button></div></div></div>}</>}

        {activeView==="Settings"&&<><PageHeading eyebrow="WORKSPACE CONTROL" title="Settings" description="Manage workspace preferences and the AUTONOMIQ experience."/><div className="settings-layout"><nav className="settings-nav">{([["General",Settings2],["Profile",CircleUserRound],["Appearance",Palette],["Security",ShieldCheck],["Notifications",Bell],["Usage & plan",Gauge]] as [string, React.ComponentType<{ size?: number }>] []).map(([name,Icon])=><button key={name} className={settingsTab===name?"settings-active":""} onClick={()=>setSettingsTab(name)}><Icon size={16}/>{name}</button>)}</nav><div className="settings-panel"><h2>{settingsTab}</h2><p>Configure {settingsTab.toLowerCase()} preferences for this workspace.</p>{settingsTab==="General"?<div className="settings-form"><label>Default timezone<select value={String((workspaceSettings.general as Record<string,unknown>|undefined)?.timezone||"Asia/Kolkata")} onChange={e=>setWorkspaceSettings(s=>({...s,general:{...(s.general as Record<string,unknown>|undefined),timezone:e.target.value}}))}><option value="Asia/Kolkata">India Standard Time (Asia/Kolkata)</option><option value="UTC">UTC</option><option value="America/New_York">Eastern Time</option><option value="Europe/London">London</option></select></label><label className="settings-toggle"><span><b>Workflow autosave</b><small>Save editor drafts as you work.</small></span><input type="checkbox" checked={(workspaceSettings.general as Record<string,unknown>|undefined)?.autosave!==false} onChange={e=>setWorkspaceSettings(s=>({...s,general:{...(s.general as Record<string,unknown>|undefined),autosave:e.target.checked}}))}/></label></div>:settingsTab==="Appearance"?<div className="settings-form"><label>Color theme<select value={String((workspaceSettings.appearance as Record<string,unknown>|undefined)?.theme||"dark")} onChange={e=>setWorkspaceSettings(s=>({...s,appearance:{...(s.appearance as Record<string,unknown>|undefined),theme:e.target.value}}))}><option value="dark">Obsidian dark</option><option value="light">Light</option><option value="system">System default</option></select></label><label>Accent color<select value={String((workspaceSettings.appearance as Record<string,unknown>|undefined)?.accent||"indigo")} onChange={e=>setWorkspaceSettings(s=>({...s,appearance:{...(s.appearance as Record<string,unknown>|undefined),accent:e.target.value}}))}><option value="indigo">Electric indigo</option><option value="mint">Tropical mint</option></select></label></div>:settingsTab==="Security"?<><SettingRow title="Credential encryption" desc="Provider and integration secrets are stored server-side in Supabase Vault." value="Vault-backed"/><SettingRow title="Workspace isolation" desc="Workspace data is protected by row-level security." value="Enabled"/>
<div className="security-events-panel">
  <div className="security-events-head"><div><h3>Recent session activity</h3><p>Successful sign-ins and new-IP signals. IP addresses are stored as one-way fingerprints, not raw addresses.</p></div><button className="button-quiet" onClick={()=>void loadSecurityEvents()} disabled={securityEventsLoading}>{securityEventsLoading?"Refreshing…":"Refresh activity"}</button></div>
  {securityEventsLoading?<p className="security-events-empty">Loading security events…</p>:securityEventsError?<p className="security-events-empty">{securityEventsError}</p>:securityEvents.length===0?<p className="security-events-empty">No recent session events are available for this workspace role.</p>:<div className="security-events-list">{securityEvents.map(event=>{const metadata=event.metadata||{};const country=typeof metadata.country==="string"?metadata.country:"";const agent=typeof metadata.user_agent==="string"?metadata.user_agent:"";const unusual=metadata.unusual_ip_change===true||event.action==="auth.session_new_ip";return <article className="security-event-row" key={event.id}><div><b>{event.action==="auth.session_new_ip"?"New IP sign-in":event.action.replaceAll("."," ").replaceAll("_"," ")}</b><small>{event.actor_id?"User "+event.actor_id.slice(0,8):"Unresolved sign-in identity"} · {new Date(event.created_at).toLocaleString()}</small><small>IP fingerprint: {event.ip_hash?event.ip_hash.slice(0,14)+"…":"Not available"}{country?" · "+country:""}</small>{agent&&<small className="security-event-agent">{agent}</small>}</div><span className={unusual?"security-event-warning":"security-event-ok"}>{unusual?"Review new IP":event.outcome}</span></article>})}</div>}
</div></>:<>{settingsTab==="Profile"?<div className="profile-settings"><div className="profile-cover"><div className="profile-cover-orbit"/><span>PERSONAL WORKSPACE PROFILE</span></div><div className="profile-identity"><div className="profile-large-avatar">{profileName.trim().charAt(0).toUpperCase()||profileEmail.trim().charAt(0).toUpperCase()||"U"}<span/></div><div><h3>{profileName||"Your name"}</h3><p>{profileEmail||"Loading account…"}</p><small>Account profile · AUTONOMIQ</small></div><span className="profile-plan">ACCOUNT</span></div>{profileLoading?<div className="profile-loading">Loading your account details…</div>:<><div className="profile-form-grid"><div className="profile-field"><label>Full name</label><input value={profileName} onChange={e=>setProfileName(e.target.value)} placeholder="Your full name" autoComplete="name"/></div><div className="profile-field"><label>Email address</label><input type="email" value={profileEmail} readOnly aria-readonly="true"/><small className="profile-help">Your sign-in email is managed by your authentication provider.</small></div><div className="profile-field"><label>Workspace role</label><input value={profileRole} onChange={e=>setProfileRole(e.target.value)} placeholder="e.g. Workspace owner"/></div><div className="profile-field"><label>Timezone</label><select value={profileTimezone} onChange={e=>setProfileTimezone(e.target.value)}><option value="Asia/Kolkata">India Standard Time (Asia/Kolkata)</option><option value="UTC">UTC</option><option value="America/New_York">Eastern Time</option><option value="Europe/London">London</option></select></div><div className="profile-field profile-field-wide"><label>About you</label><textarea rows={3} value={profileBio} onChange={e=>setProfileBio(e.target.value)} placeholder="Tell your team a little about yourself"/></div></div><div className="profile-save-row"><small>Changes are saved securely to your Supabase account metadata.</small><button className="button-primary" onClick={saveProfile} disabled={profileSaving}>{profileSaving?"Saving…":<><Save size={14}/> Save profile</>}</button></div><div className="profile-password-card"><div className="profile-password-heading"><span><LockKeyhole size={17}/></span><div><b>Change password</b><small>Choose a strong password you have not used before.</small></div></div><div className="profile-password-grid"><div className="profile-field"><label>New password</label><input type="password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} placeholder="12–128 characters" autoComplete="new-password"/></div><div className="profile-field"><label>Confirm new password</label><input type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Re-enter new password" autoComplete="new-password"/></div></div><div className="profile-password-actions"><small>Your current session will remain signed in after the password update.</small><button className="button-primary" onClick={changePassword} disabled={passwordSaving||!newPassword||!confirmPassword}>{passwordSaving?"Updating…":"Update password"}</button></div>{passwordMessage&&<p className="profile-feedback" role="status">{passwordMessage}</p>}</div>{profileMessage&&<p className="profile-feedback" role="status">{profileMessage}</p>}</>}</div>:settingsTab==="Usage & plan"?<UsagePlanPanel/>:settingsTab==="Notifications"?<div className="settings-form">{[["emailOnCompletion","Email me when a workflow completes"],["emailOnFailure","Email me when a workflow fails"],["productUpdates","Product updates and announcements"]].map(([key,label])=><label className="settings-toggle" key={key}><span><b>{label}</b><small>Workspace notification preference.</small></span><input type="checkbox" checked={(workspaceSettings.notifications as Record<string,unknown>|undefined)?.[key]===true} onChange={e=>setWorkspaceSettings(s=>({...s,notifications:{...(s.notifications as Record<string,unknown>|undefined),[key]:e.target.checked}}))}/></label>)}</div>:<SettingRow title="Workspace preference" desc="Workspace preference." value="Default"/>}</>}<button className="button-primary" disabled={settingsSaving||settingsLoading||settingsTab==="Profile"||settingsTab==="Usage & plan"||settingsTab==="Security"} onClick={async()=>{const section=settingsTab.toLowerCase();if(!["general","appearance","notifications"].includes(section))return;setSettingsSaving(true);try{const r=await fetch("/api/settings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({section,values:workspaceSettings[section]||{}})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not save preferences");setWorkspaceSettings(d.preferences||{});flash("Workspace preferences saved");}catch(e){flash(e instanceof Error?e.message:"Could not save preferences");}finally{setSettingsSaving(false);}}}>{settingsSaving?"Saving…":"Save preferences"}</button></div></div></>}

        {activeView==="Help & docs"&&<><PageHeading eyebrow="SUPPORT" title="Help & documentation" description="Learn the building blocks behind AUTONOMIQ."/><div className="help-grid"><HelpCard icon={<BookOpen size={19}/>} title="Getting started" desc="Understand workspaces, workflows, nodes and runs." onClick={()=>flash("Getting started guide is planned")}/><HelpCard icon={<Workflow size={19}/>} title="Workflow builder" desc="Learn how to arrange nodes and connect their outputs." onClick={()=>setActiveView("Workflows")}/><HelpCard icon={<Bot size={19}/>} title="AI agents" desc="Explore agent goals, tools, guardrails and approvals." onClick={()=>setActiveView("AI Agents")}/><HelpCard icon={<Code2 size={19}/>} title="Developer docs" desc="API references and integration guides are coming." onClick={()=>flash("Developer docs are being prepared")}/></div><div className="notice-panel"><CircleHelp size={18}/><div><b>Need help with the project?</b><p>Visit the public repository to follow development and report issues.</p><a href="https://github.com/Srujan3208/autonomiq" target="_blank" rel="noreferrer">Open GitHub repository <ExternalLink size={13}/></a></div></div></>}
      </div>
      <footer className="app-footer"><span>© 2026 AUTONOMIQ</span><span><i/> AUTOMATE THE POSSIBLE</span><span>v0.3.0 · Frontend development</span></footer>
    </section>
    {toast&&<div className="toast-message"><Check size={15}/>{toast}</div>}
    {showAgentEditor&&<div className="modal-backdrop"><div className="modal-card agent-editor-modal"><div className="modal-title"><div><h2>{agentForm.id?"Configure AI agent":"Create AI agent"}</h2><p>Save a workspace agent definition that can be selected inside workflow nodes.</p></div><button onClick={()=>setShowAgentEditor(false)} aria-label="Close agent editor"><X size={18}/></button></div><div className="agent-editor-grid"><label>Agent name<input value={agentForm.name} maxLength={100} onChange={e=>setAgentForm(s=>({...s,name:e.target.value}))}/></label><label>Model provider<select value={agentForm.provider} onChange={e=>setAgentForm(s=>({...s,provider:e.target.value}))}><option value="openrouter">OpenRouter</option><option value="groq">Groq</option><option value="gemini">Google Gemini</option><option value="nvidia">NVIDIA NIM</option><option value="coarena">Coarena</option><option value="openai">OpenAI</option><option value="xai">xAI</option><option value="deepseek">DeepSeek</option><option value="mistral">Mistral AI</option><option value="together">Together AI</option><option value="fireworks">Fireworks AI</option><option value="cerebras">Cerebras</option><option value="sambanova">SambaNova</option><option value="cohere">Cohere</option><option value="deepinfra">DeepInfra</option><option value="qwen">Qwen / DashScope</option><option value="moonshot">Moonshot AI</option></select></label><label>Model ID<input value={agentForm.model} maxLength={160} onChange={e=>setAgentForm(s=>({...s,model:e.target.value}))} placeholder="Provider model ID"/></label><label>Temperature (0–1)<input type="number" min="0" max="1" step="0.1" value={agentForm.temperature} onChange={e=>setAgentForm(s=>({...s,temperature:e.target.value}))}/></label><label>Maximum output tokens<input type="number" min="64" max="4000" step="64" value={agentForm.maxTokens} onChange={e=>setAgentForm(s=>({...s,maxTokens:e.target.value}))}/></label><label className="agent-editor-wide">Description<input value={agentForm.description} maxLength={1000} onChange={e=>setAgentForm(s=>({...s,description:e.target.value}))}/></label><label className="agent-editor-wide">System instructions<textarea rows={6} maxLength={12000} value={agentForm.systemPrompt} onChange={e=>setAgentForm(s=>({...s,systemPrompt:e.target.value}))}/></label><label className="settings-toggle agent-editor-wide"><span><b>Agent enabled</b><small>Disabled agents cannot be selected for new workflow runs.</small></span><input type="checkbox" checked={agentForm.isActive} onChange={e=>setAgentForm(s=>({...s,isActive:e.target.checked}))}/></label></div><div className="modal-actions"><button className="button-quiet" onClick={()=>setShowAgentEditor(false)}>Cancel</button><button className="button-primary" disabled={agentSaving||!agentForm.name.trim()||!agentForm.systemPrompt.trim()} onClick={saveAgent}>{agentSaving?"Saving…":agentForm.id?"Save changes":"Create agent"}</button></div></div></div>}
    {showProviderForm&&<div className="modal-backdrop"><div className="modal-card"><div className="modal-title"><div><h2>Configure model provider</h2><p>Connect a provider securely. Credentials are validated and stored in Supabase Vault.</p></div><button onClick={()=>{setShowProviderForm(false);setProviderConsent(false);}}><X size={18}/></button></div><label>Provider</label><select value={providerName} onChange={e=>{setProviderName(e.target.value);setProviderLabel(e.target.value);setProviderConsent(false);}}><option value="openrouter">OpenRouter</option><option value="groq">Groq</option><option value="gemini">Google Gemini</option><option value="nvidia">NVIDIA NIM</option><option value="coarena">Coarena</option><option value="openai">OpenAI</option><option value="xai">xAI</option><option value="deepseek">DeepSeek</option><option value="mistral">Mistral AI</option><option value="together">Together AI</option><option value="fireworks">Fireworks AI</option><option value="cerebras">Cerebras</option><option value="sambanova">SambaNova</option><option value="cohere">Cohere</option><option value="deepinfra">DeepInfra</option><option value="qwen">Qwen / DashScope</option><option value="moonshot">Moonshot AI</option></select><label>Display name</label><input value={providerLabel} onChange={e=>setProviderLabel(e.target.value)}/><label>API key</label><input type="password" value={providerApiKey} onChange={e=>setProviderApiKey(e.target.value)} placeholder="Provider API key"/>{providerName==="coarena"&&<div className="integration-security-note"><ShieldCheck size={18}/><div><b>Coarena data-use notice</b><p>Coarena stores every prompt, reply, reasoning trace and tool call, may license the data to third parties, and says it cannot be withdrawn later. Never send sensitive personal data, passwords, API keys or another person&apos;s information without consent. The account holder must be 18+ and accept Coarena&apos;s current terms in their account.</p><label style={{display:"flex",gap:8,alignItems:"flex-start",marginTop:8}}><input type="checkbox" checked={providerConsent} onChange={e=>setProviderConsent(e.target.checked)}/><span>I have reviewed the terms and want to connect this key.</span></label></div></div>}<div className="modal-actions"><button className="button-quiet" onClick={()=>setShowProviderForm(false)}>Cancel</button><button className="button-primary" disabled={providerName==="coarena"&&!providerConsent} onClick={async()=>{try{const r=await fetch("/api/providers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({provider:providerName,apiKey:providerApiKey,coarenaConsent:providerName==="coarena"&&providerConsent})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not save provider");setProviderApiKey("");setProviderConsent(false);setShowProviderForm(false);flash("Provider validated, credential stored and catalogue sync started");}catch(e){flash(e instanceof Error?e.message:"Could not save provider");}}}>Save provider securely</button></div></div></div>}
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
function AgentCard({name,desc,model,tools,duplicateCount=1,onOpen,onDelete}:{name:string;desc:string;model:string;tools:string;duplicateCount?:number;onOpen:()=>void;onDelete:()=>void}) {
  return <div className="agent-card"><div className="agent-card-top"><span><Bot size={19}/></span><i>{duplicateCount>1?duplicateCount+" identical records":"Workspace agent"}</i></div><h3>{name}</h3><p>{desc}</p><div className="agent-meta"><span><Sparkles size={12}/>{model}</span><span><Boxes size={12}/>{tools}</span></div><div className="agent-card-actions"><button onClick={onOpen}>Agent details <ArrowRight size={13}/></button><button className="agent-delete" onClick={onDelete} aria-label={"Delete "+name}><Trash2 size={14}/></button></div></div>;
}
function SettingRow({title,desc,value}:{title:string;desc:string;value:string}) {
  return <div className="setting-row"><div><b>{title}</b><small>{desc}</small></div><span>{value}</span></div>;
}
function HelpCard({icon,title,desc,onClick}:{icon:React.ReactNode;title:string;desc:string;onClick:()=>void}) {
  return <button className="help-card" onClick={onClick}><span>{icon}</span><b>{title}</b><small>{desc}</small><ArrowRight size={15}/></button>;
}
