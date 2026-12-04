"use client";

import { useCallback, useEffect, useState } from "react";
import { Store, Plus, Download, RefreshCw, ShieldCheck, AlertCircle, CheckCircle2, Loader2, Globe2, LockKeyhole } from "lucide-react";

type Listing={id:string;name:string;slug:string;description:string;category:string;version:string;visibility:string;status:string;install_count:number;publisher_user_id:string};
type Source={id:string;name:string;description?:string|null;status?:string};
export default function MarketplacePanel({kind}:{kind:"agents"|"automations"}) {
 const [listings,setListings]=useState<Listing[]>([]);
 const [sources,setSources]=useState<Source[]>([]);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [sourceId,setSourceId]=useState("");
 const [slug,setSlug]=useState("");
 const [description,setDescription]=useState("");
 const [visibility,setVisibility]=useState("public");
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const title=kind==="agents"?"Agent Marketplace":"Automation Marketplace";
 const api="/api/marketplace/"+kind;
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{const r=await fetch(api,{cache:"no-store"});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not load marketplace");setListings(Array.isArray(d.listings)?d.listings:[]);const available=kind==="agents"?d.sourceAgents:d.sourceWorkflows;setSources(Array.isArray(available)?available:[]);}
  catch(e){setError(e instanceof Error?e.message:"Could not load marketplace");}
  finally{setLoading(false);}
 },[api,kind]);
 useEffect(()=>{void load();},[load]);
 async function publish(){
  if(!sourceId||!slug.trim())return;
  setSaving(true);setError("");setMessage("");
  try{const r=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publish",[kind==="agents"?"agentId":"workflowId"]:sourceId,slug:slug.trim().toLowerCase(),description,visibility})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not publish");setSlug("");setDescription("");setSourceId("");setMessage(kind==="agents"?"Agent published. It is now discoverable in the marketplace.":"Workflow published. Secrets and workspace connection references were removed; users must reconnect their own services.");await load();}
  catch(e){setError(e instanceof Error?e.message:"Could not publish listing");}
  finally{setSaving(false);}
 }
 async function install(id:string){
  setSaving(true);setError("");setMessage("");
  try{const r=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"install",listingId:id})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not install");setMessage(kind==="agents"?"Agent imported as disabled. Configure its model and tools before enabling it.":"Workflow imported as a draft. Reconnect integrations and review the workflow before activating it.");}
  catch(e){setError(e instanceof Error?e.message:"Could not install listing");}
  finally{setSaving(false);}
 }
 return <div className="marketplace-panel">
  <div className="section-heading"><div><span className="integrations-kicker">DISCOVER · SHARE · REUSE</span><h2>{title}</h2><p>{kind==="agents"?"Publish reusable AI agent configurations and install agents shared by other workspaces.":"Share versioned workflow blueprints and import them safely into your workspace."}</p></div><button className="button-quiet" onClick={()=>void load()} disabled={loading}><RefreshCw size={14}/> Refresh</button></div>
  <div className="integration-security-note"><ShieldCheck size={18}/><div><b>Safe-by-default imports</b><p>{kind==="agents"?"Imported agents remain disabled until you configure their model provider and permissions.":"Published workflow snapshots have credential and workspace connection references stripped. Imported workflows stay drafts until you review and reconnect services."} Public listings are visible to authenticated AUTONOMIQ users.</p></div></div>
  {error&&<p role="alert" className="integrations-alert error"><AlertCircle size={16}/>{error}</p>}
  {message&&<p role="status" className="integrations-alert success"><CheckCircle2 size={16}/>{message}</p>}
  <section className="marketplace-publish-card">
   <h3><Plus size={17}/> Publish from this workspace</h3>
   <div className="marketplace-form-grid">
    <label>{kind==="agents"?"Agent":"Workflow"}<select value={sourceId} onChange={e=>{setSourceId(e.target.value);const s=sources.find(x=>x.id===e.target.value);if(s&&!slug) setSlug(s.name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,80));}}><option value="">Select an existing {kind==="agents"?"agent":"workflow"}</option>{sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <label>URL slug<input value={slug} onChange={e=>setSlug(e.target.value)} maxLength={80} placeholder="my-reusable-agent"/></label>
    <label>Visibility<select value={visibility} onChange={e=>setVisibility(e.target.value)}><option value="public">Public marketplace</option><option value="unlisted">Unlisted (link access)</option><option value="workspace">Workspace only</option></select></label>
   </div>
   <label>Description<textarea value={description} onChange={e=>setDescription(e.target.value)} rows={2} maxLength={3000} placeholder="What does this agent or workflow do?"/></label>
   <div className="marketplace-publish-footer"><small>{sources.length} available to publish · You must own or administer the workspace to publish</small><button className="button-primary" disabled={saving||!sourceId||slug.trim().length<2} onClick={()=>void publish()}>{saving?<Loader2 size={15} className="spin"/>:<Plus size={15}/>} Publish listing</button></div>
  </section>
  <div className="marketplace-list-head"><h3><Store size={17}/> Discover listings</h3><span>{listings.length} listings</span></div>
  {loading?<div className="integrations-empty"><Loader2 size={18} className="spin"/> Loading listings…</div>:listings.length===0?<div className="integrations-empty"><Store size={24}/><b>No listings yet</b><p>Publish your first {kind==="agents"?"agent":"workflow"} or check back when other workspaces share one.</p></div>:<div className="marketplace-grid">{listings.map(item=><article className="marketplace-card" key={item.id}><div className="marketplace-card-top"><span className="marketplace-category">{item.category||"General"}</span><span className="marketplace-visibility">{item.visibility==="public"?<Globe2 size={12}/>:<LockKeyhole size={12}/>} {item.visibility}</span></div><h3>{item.name}</h3><p>{item.description||"No description provided."}</p><div className="marketplace-card-meta"><span>v{item.version}</span><span>{item.install_count||0} installs</span><span>{item.status}</span></div><button className="integration-connect" disabled={saving||item.status!=="published"} onClick={()=>void install(item.id)}><Download size={15}/> Install to workspace</button></article>)}</div>}
 </div>;
}
