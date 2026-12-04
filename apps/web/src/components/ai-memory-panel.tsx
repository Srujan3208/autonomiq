"use client";

import { useCallback, useEffect, useState } from "react";
import { Brain, Plus, RefreshCw, ShieldCheck, CheckCircle2, Clock3, Archive, Trash2, AlertCircle, Loader2 } from "lucide-react";

type Memory = { id:string; agent_id:string|null; memory_type:string; memory_key:string; content:string; confidence:number; approval_status:string; approved_at?:string|null; created_at:string; updated_at:string };
export default function AiMemoryPanel() {
  const [memories,setMemories]=useState<Memory[]>([]);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [key,setKey]=useState("");
  const [content,setContent]=useState("");
  const [type,setType]=useState("preference");
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");

  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{const r=await fetch("/api/memories",{cache:"no-store"});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not load memory");setMemories(Array.isArray(d.memories)?d.memories:[]);}
    catch(e){setError(e instanceof Error?e.message:"Could not load memory");}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load]);

  async function mutate(id:string,action:string){
    setError("");setMessage("");
    try{const r=await fetch("/api/memories",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,action})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not update memory");setMessage(action==="approve"?"Memory approved and will be available to your AI agents.":action==="archive"?"Memory archived.":"Memory rejected.");await load();}
    catch(e){setError(e instanceof Error?e.message:"Could not update memory");}
  }
  async function remove(id:string){
    if(!confirm("Permanently delete this memory? AI agents will no longer receive it."))return;
    try{const r=await fetch("/api/memories?id="+encodeURIComponent(id),{method:"DELETE"});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not delete memory");setMemories(current=>current.filter(m=>m.id!==id));setMessage("Memory deleted.");}
    catch(e){setError(e instanceof Error?e.message:"Could not delete memory");}
  }
  async function save(){
    if(!key.trim()||!content.trim())return;
    setSaving(true);setError("");setMessage("");
    try{const r=await fetch("/api/memories",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({key,type,content})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not save memory");setKey("");setContent("");setMessage("Memory saved as pending. Review and approve it before agents can use it.");await load();}
    catch(e){setError(e instanceof Error?e.message:"Could not save memory");}
    finally{setSaving(false);}
  }

  return <div className="memory-panel">
    <div className="section-heading"><div><span className="integrations-kicker">PERSONAL CONTEXT LAYER</span><h2>AI Memory</h2><p>Save approved preferences and task context for your agents. Nothing is used until you approve it.</p></div><button className="button-quiet" onClick={()=>void load()} disabled={loading}><RefreshCw size={14}/> Refresh</button></div>
    <div className="integration-security-note"><ShieldCheck size={18}/><div><b>You stay in control</b><p>Memory is private to your account in this workspace. New entries start pending; only approved, non-expired entries are supplied to agent runs. You can archive or permanently delete them at any time.</p></div></div>
    {error&&<p role="alert" className="integrations-alert error"><AlertCircle size={16}/>{error}</p>}
    {message&&<p role="status" className="integrations-alert success"><CheckCircle2 size={16}/>{message}</p>}
    <section className="memory-create-card">
      <h3><Plus size={17}/> Add a memory</h3>
      <div className="memory-form-grid">
        <label>Memory key<input value={key} onChange={e=>setKey(e.target.value)} maxLength={120} placeholder="e.g. preferred_report_format"/></label>
        <label>Type<select value={type} onChange={e=>setType(e.target.value)}><option value="preference">Preference</option><option value="context">Task context</option><option value="fact">Fact</option><option value="instruction">Working instruction</option></select></label>
      </div>
      <label>Memory content<textarea value={content} onChange={e=>setContent(e.target.value)} rows={3} maxLength={4000} placeholder="Write the preference or context you want your agents to remember…"/></label>
      <div className="memory-form-footer"><small>{content.length}/4,000 characters · Saved as pending approval</small><button className="button-primary" disabled={saving||!key.trim()||!content.trim()} onClick={()=>void save()}>{saving?<Loader2 size={15} className="spin"/>:<Plus size={15}/>} Save memory</button></div>
    </section>
    <div className="memory-list-head"><h3>Saved memories</h3><span>{memories.length} entries</span></div>
    {loading?<div className="integrations-empty"><Loader2 size={18} className="spin"/> Loading memories…</div>:memories.length===0?<div className="integrations-empty"><Brain size={24}/><b>No memories yet</b><p>Add a preference or context above. Approve it before agents can use it.</p></div>:<div className="memory-list">{memories.map(m=><article className="memory-item" key={m.id}><div className="memory-item-top"><span className="memory-type">{m.memory_type}</span><span className={"memory-approval "+m.approval_status}>{m.approval_status==="approved"?<CheckCircle2 size={13}/>:<Clock3 size={13}/>} {m.approval_status}</span></div><h4>{m.memory_key}</h4><p>{m.content}</p><small>Updated {new Date(m.updated_at).toLocaleString()}</small><div className="memory-actions">{m.approval_status!=="approved"&&<button onClick={()=>void mutate(m.id,"approve")}><CheckCircle2 size={14}/> Approve</button>}{m.approval_status==="approved"&&<button onClick={()=>void mutate(m.id,"archive")}><Archive size={14}/> Archive</button>}<button className="danger" onClick={()=>void remove(m.id)}><Trash2 size={14}/> Delete</button></div></article>)}</div>}
  </div>;
}
