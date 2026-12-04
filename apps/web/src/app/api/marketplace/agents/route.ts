/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase JSONB workflow/agent configuration is validated at runtime. */
import { getRequestContext, jsonError } from "@/lib/supabase/request-context";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SECRET_KEY=/(api.?key|secret|token|password|authorization|credential|integration.?id|account.?id|webhook.?url|refresh.?token|^auth$|^key$)/i;
const SECRET_VALUE=/(?:sk-[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9_-]{16,}|coa_[A-Za-z0-9_-]{16,}|xai-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._-]{20,})/i;
function safe(value:any):any{if(Array.isArray(value))return value.map(safe);if(typeof value==="string"){if(SECRET_VALUE.test(value))return "[REDACTED]";if(/^https:\/\//i.test(value)){try{const u=new URL(value);for(const key of [...u.searchParams.keys()])if(SECRET_KEY.test(key))u.searchParams.delete(key);return u.toString();}catch{return value;}}return value;}if(value&&typeof value==="object"){const out:Record<string,unknown>={};for(const [k,v] of Object.entries(value))if(!SECRET_KEY.test(k))out[k]=safe(v);return out;}return value;}
function validSlug(s:string){return /^[a-z0-9][a-z0-9-]{1,79}$/.test(s);}
function containsSecret(s:string){return SECRET_VALUE.test(s)||/(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[:=]\s*[^\s]{12,}/i.test(s);}

export async function GET(){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const [listings,agents]=await Promise.all([
  supabase.from("agent_marketplace_listings").select("id,publisher_workspace_id,publisher_user_id,source_agent_id,slug,name,description,category,version,tags,visibility,status,install_count,created_at,updated_at").or("visibility.eq.public,visibility.eq.workspace,publisher_user_id.eq."+user.id).order("updated_at",{ascending:false}).limit(100),
  supabase.from("agents").select("id,name,description").eq("workspace_id",workspaceId).eq("is_active",true).order("name")
 ]);
 if(listings.error||agents.error)return jsonError("Could not load agent marketplace",500);
 return Response.json({listings:listings.data,sourceAgents:agents.data},{headers:{"Cache-Control":"no-store"}});
}

export async function POST(request:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const b=await request.json().catch(()=>null);if(!b||typeof b.action!=="string")return jsonError("Action is required");
 if(b.action==="publish"){
  if(typeof b.agentId!=="string"||!UUID.test(b.agentId)||typeof b.slug!=="string"||!validSlug(b.slug.trim()))return jsonError("Choose an agent and a valid URL slug");
  const {data:agent,error}=await supabase.from("agents").select("id,name,description,model_provider,model_name,system_prompt,configuration,is_active").eq("id",b.agentId).eq("workspace_id",workspaceId).single();
  if(error||!agent)return jsonError("Agent not found in this workspace",404);
  if(!agent.is_active)return jsonError("Enable the agent before publishing it");
  const prompt=String(agent.system_prompt??"");if(containsSecret(prompt))return jsonError("The agent instructions appear to contain a credential. Remove it before publishing.");
  const snapshot={name:agent.name,description:agent.description,model_provider:agent.model_provider,model_name:agent.model_name,system_prompt:prompt,configuration:safe(agent.configuration??{})};\n  if(containsSecret(JSON.stringify(snapshot)))return jsonError("The agent snapshot contains a secret-like value. Remove it before publishing.");
  const {data,error:insertError}=await supabase.from("agent_marketplace_listings").insert({
   publisher_workspace_id:workspaceId,publisher_user_id:user.id,source_agent_id:agent.id,slug:b.slug.trim().toLowerCase(),
   name:typeof b.name==="string"&&b.name.trim()?b.name.trim().slice(0,120):agent.name,
   description:typeof b.description==="string"?b.description.trim().slice(0,3000):String(agent.description??""),
   category:typeof b.category==="string"?b.category.slice(0,80):"general",version:typeof b.version==="string"?b.version.slice(0,32):"1.0.0",
   tags:Array.isArray(b.tags)?b.tags.filter((x:unknown)=>typeof x==="string").slice(0,12):[],
   visibility:["public","unlisted","workspace"].includes(b.visibility)?b.visibility:"public",status:"published",agent_snapshot:snapshot
  }).select("id,slug,name,status,visibility").single();
  if(insertError)return jsonError(insertError.code==="23505"?"That marketplace slug is already used in this workspace":"Could not publish agent",insertError.code==="23505"?409:400);
  return Response.json({listing:data},{status:201});
 }
 if(b.action==="install"){
  if(typeof b.listingId!=="string"||!UUID.test(b.listingId))return jsonError("A valid marketplace listing is required");
  const {data:listing,error}=await supabase.from("agent_marketplace_listings").select("id,name,description,status,agent_snapshot").eq("id",b.listingId).single();
  if(error||!listing||listing.status!=="published")return jsonError("Published agent listing not found",404);
  const snapshot=listing.agent_snapshot as Record<string,any>;
  if(!snapshot||typeof snapshot.system_prompt!=="string"||!snapshot.system_prompt.trim())return jsonError("Marketplace agent snapshot is invalid",422);
  const {data:agent,error:installError}=await supabase.from("agents").insert({
   workspace_id:workspaceId,created_by:user.id,name:(String(snapshot.name||listing.name)+" (imported)").slice(0,100),
   description:String(snapshot.description||listing.description||"").slice(0,1000),
   model_provider:snapshot.model_provider??null,model_name:snapshot.model_name??null,
   system_prompt:snapshot.system_prompt.slice(0,12000),configuration:safe(snapshot.configuration??{}),is_active:false
  }).select("id,name,is_active").single();
  if(installError)return jsonError("Could not install agent. Check workspace permissions.",400);
  return Response.json({agent,requiresConfiguration:true},{status:201});
 }
 return jsonError("Unsupported marketplace action");
}

export async function DELETE(request:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const id=new URL(request.url).searchParams.get("id");if(!id||!UUID.test(id))return jsonError("A valid listing id is required");
 const {data,error}=await supabase.from("agent_marketplace_listings").delete().eq("id",id).eq("publisher_workspace_id",workspaceId).eq("publisher_user_id",user.id).select("id").maybeSingle();
 if(error)return jsonError("Could not remove listing",400);if(!data)return jsonError("Listing not found",404);return Response.json({deleted:true,id:data.id});
}
