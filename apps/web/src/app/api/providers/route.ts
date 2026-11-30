import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET(){
 const {supabase,user,workspaceId}=await getRequestContext();
 if(!user||!workspaceId) return jsonError("Unauthorized",401);
 const {data,error}=await supabase.from("model_providers").select("id,provider,display_name,base_url,enabled,default_model,configuration,created_at,updated_at").eq("workspace_id",workspaceId).order("provider");
 if(error) return jsonError("Could not load model providers",500);
 return Response.json({providers:data});
}

export async function POST(request:Request){
 const {supabase,user,workspaceId}=await getRequestContext();
 if(!user||!workspaceId) return jsonError("Unauthorized",401);
 const b=await request.json().catch(()=>null);
 if(!b||typeof b.provider!=="string"||typeof b.displayName!=="string") return jsonError("Provider and display name are required");
 const provider=b.provider.toLowerCase().replace(/[^a-z0-9_-]/g,"").slice(0,40);
 const {data,error}=await supabase.from("model_providers").upsert({
  workspace_id:workspaceId,provider,display_name:b.displayName.slice(0,80),
  base_url:typeof b.baseUrl==="string"?b.baseUrl.slice(0,500):null,
  default_model:typeof b.defaultModel==="string"?b.defaultModel.slice(0,120):null,
  enabled:b.enabled!==false,configuration:b.configuration&&typeof b.configuration==="object"?b.configuration:{},created_by:user.id
 },{onConflict:"workspace_id,provider"}).select("id,provider,display_name,base_url,enabled,default_model").single();
 if(error) return jsonError(error.message,400);
 if(typeof b.apiKey==="string"&&b.apiKey.length>=8){
  const {error:secretError}=await supabase.rpc("store_model_provider_secret",{p_provider_id:data.id,p_secret:b.apiKey});
  if(secretError) return jsonError("Provider saved but credential could not be secured",400);
 }
 return Response.json({provider:{...data,credentialConfigured:typeof b.apiKey==="string"&&b.apiKey.length>=8}});
}
