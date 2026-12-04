/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase JSONB workflow/agent configuration is validated at runtime. */
import { getRequestContext, jsonError } from "@/lib/supabase/request-context";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SECRET_KEY=/(api.?key|secret|token|password|authorization|credential|integration.?id|account.?id|webhook.?url|refresh.?token|^auth$|^key$)/i;
const SECRET_VALUE=/(?:sk-[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9_-]{16,}|coa_[A-Za-z0-9_-]{16,}|xai-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._-]{20,})/i;
function safe(value:any):any{if(Array.isArray(value))return value.map(safe);if(typeof value==="string"){if(SECRET_VALUE.test(value))return "[REDACTED]";if(/^https:\/\//i.test(value)){try{const u=new URL(value);for(const key of [...u.searchParams.keys()])if(SECRET_KEY.test(key))u.searchParams.delete(key);return u.toString();}catch{return value;}}return value;}if(value&&typeof value==="object"){const out:Record<string,unknown>={};for(const [k,v] of Object.entries(value))if(!SECRET_KEY.test(k))out[k]=safe(v);return out;}return value;}
function validSlug(s:string){return /^[a-z0-9][a-z0-9-]{1,79}$/.test(s);}
function validateGraph(def:any){if(!def||!Array.isArray(def.nodes)||!Array.isArray(def.edges)||def.nodes.length>200||def.edges.length>500)return false;const ids=new Set(def.nodes.map((n:any)=>n?.id).filter((x:any)=>typeof x==="string"));return ids.size===def.nodes.length&&def.edges.every((e:any)=>e&&ids.has(e.source)&&ids.has(e.target)&&e.source!==e.target);}

export async function GET(){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const [listings,workflows]=await Promise.all([
  supabase.from("automation_marketplace_listings").select("id,publisher_workspace_id,publisher_user_id,source_workflow_id,slug,name,description,category,version,tags,visibility,status,install_count,created_at,updated_at").or("visibility.eq.public,visibility.eq.workspace,publisher_user_id.eq."+user.id).order("updated_at",{ascending:false}).limit(100),
  supabase.from("workflows").select("id,name,description,status").eq("workspace_id",workspaceId).order("updated_at",{ascending:false}).limit(100)
 ]);
 if(listings.error||workflows.error)return jsonError("Could not load automation marketplace",500);
 return Response.json({listings:listings.data,sourceWorkflows:workflows.data},{headers:{"Cache-Control":"no-store"}});
}

export async function POST(request:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const b=await request.json().catch(()=>null);if(!b||typeof b.action!=="string")return jsonError("Action is required");
 if(b.action==="publish"){
  if(typeof b.workflowId!=="string"||!UUID.test(b.workflowId)||typeof b.slug!=="string"||!validSlug(b.slug.trim()))return jsonError("Choose a workflow and a valid URL slug");
  const {data:workflow,error}=await supabase.from("workflows").select("id,name,description,current_version").eq("id",b.workflowId).eq("workspace_id",workspaceId).single();
  if(error||!workflow)return jsonError("Workflow not found in this workspace",404);
  const {data:version,error:versionError}=await supabase.from("workflow_versions").select("definition,version").eq("workflow_id",workflow.id).order("version",{ascending:false}).limit(1).maybeSingle();
  if(versionError||!version||!validateGraph(version.definition))return jsonError("Workflow must have a valid saved version before publishing",422);
  const snapshot=safe(version.definition);
  if(SECRET_VALUE.test(JSON.stringify(snapshot)))return jsonError("The workflow snapshot still contains a secret-like value. Remove it before publishing.");\n  if(SECRET_VALUE.test(JSON.stringify(snapshot)))return jsonError("The workflow snapshot still contains a secret-like value. Remove it before publishing.");
  const {data,error:insertError}=await supabase.from("automation_marketplace_listings").insert({
   publisher_workspace_id:workspaceId,publisher_user_id:user.id,source_workflow_id:workflow.id,slug:b.slug.trim().toLowerCase(),
   name:typeof b.name==="string"&&b.name.trim()?b.name.trim().slice(0,120):workflow.name,
   description:typeof b.description==="string"?b.description.trim().slice(0,3000):String(workflow.description??""),
   category:typeof b.category==="string"?b.category.slice(0,80):"general",version:typeof b.version==="string"?b.version.slice(0,32):String(version.version??"1.0.0"),
   tags:Array.isArray(b.tags)?b.tags.filter((x:unknown)=>typeof x==="string").slice(0,12):[],
   visibility:["public","unlisted","workspace"].includes(b.visibility)?b.visibility:"public",status:"published",workflow_snapshot:snapshot
  }).select("id,slug,name,status,visibility").single();
  if(insertError)return jsonError(insertError.code==="23505"?"That marketplace slug is already used in this workspace":"Could not publish workflow",insertError.code==="23505"?409:400);
  return Response.json({listing:data,credentialsRemoved:true,reconnectRequired:true},{status:201});
 }
 if(b.action==="install"){
  if(typeof b.listingId!=="string"||!UUID.test(b.listingId))return jsonError("A valid marketplace listing is required");
  const {data:listing,error}=await supabase.from("automation_marketplace_listings").select("id,name,description,status,workflow_snapshot").eq("id",b.listingId).single();
  if(error||!listing||listing.status!=="published")return jsonError("Published automation listing not found",404);
  if(!validateGraph(listing.workflow_snapshot))return jsonError("Marketplace workflow snapshot is invalid",422);
  const {data:workflow,error:saveError}=await supabase.rpc("save_workflow",{
   p_workflow_id:null,p_workspace_id:workspaceId,p_name:(String(listing.name)+" (imported)").slice(0,120),
   p_description:String(listing.description??"").slice(0,2000),p_status:"draft",p_definition:listing.workflow_snapshot,
   p_change_note:"Imported from AUTONOMIQ Automation Marketplace. Reconnect integrations before activation."
  });
  if(saveError)return jsonError("Could not import workflow. Check workspace permissions.",400);
  return Response.json({workflow,requiresIntegrationReconnect:true,status:"draft"},{status:201});
 }
 return jsonError("Unsupported marketplace action");
}

export async function DELETE(request:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const id=new URL(request.url).searchParams.get("id");if(!id||!UUID.test(id))return jsonError("A valid listing id is required");
 const {data,error}=await supabase.from("automation_marketplace_listings").delete().eq("id",id).eq("publisher_workspace_id",workspaceId).eq("publisher_user_id",user.id).select("id").maybeSingle();
 if(error)return jsonError("Could not remove listing",400);if(!data)return jsonError("Listing not found",404);return Response.json({deleted:true,id:data.id});
}
