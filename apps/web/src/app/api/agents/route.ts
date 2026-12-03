import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET() {
  const {supabase,user,workspaceId}=await getRequestContext();
  if(!user||!workspaceId) return jsonError("Unauthorized",401);
  const {data,error}=await supabase.from("agents").select("id,name,description,model_provider,model_name,system_prompt,configuration,is_active,created_at,updated_at").eq("workspace_id",workspaceId).order("created_at",{ascending:false});
  if(error) return jsonError("Could not load agents",500);
  return Response.json({agents:data});
}

export async function POST(request:Request) {
  const {supabase,user,workspaceId}=await getRequestContext();
  if(!user||!workspaceId) return jsonError("Unauthorized",401);
  const b=await request.json().catch(()=>null);
  if(!b||typeof b.name!=="string"||!b.name.trim()) return jsonError("Agent name is required");
  const payload={workspace_id:workspaceId,name:b.name.trim().slice(0,100),description:typeof b.description==="string"?b.description.slice(0,1000):null,model_provider:typeof b.provider==="string"?b.provider:null,model_name:typeof b.model==="string"?b.model:null,system_prompt:typeof b.systemPrompt==="string"?b.systemPrompt.slice(0,12000):null,configuration:b.configuration&&typeof b.configuration==="object"?b.configuration:{},is_active:b.isActive!==false,created_by:user.id};
  const q=b.id ? supabase.from("agents").update(payload).eq("id",b.id).eq("workspace_id",workspaceId) : supabase.from("agents").insert(payload);
  const {data,error}=await q.select("id,name,description,model_provider,model_name,system_prompt,configuration,is_active,created_at,updated_at").single();
  if(error) return jsonError(error.message,400);
  return Response.json({agent:data});
}

export async function DELETE(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const id = new URL(request.url).searchParams.get("id");
  if (!id || id.length > 80) return jsonError("A valid agent id is required");
  const { data, error } = await supabase.from("agents")
    .delete().eq("id", id).eq("workspace_id", workspaceId).select("id").maybeSingle();
  if (error) return jsonError("Could not delete agent. Check whether it is referenced by an active workflow.", 409);
  if (!data) return jsonError("Agent not found", 404);
  return Response.json({ deleted: true, id: data.id });
}
