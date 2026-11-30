import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET(){
 const {supabase,user,workspaceId}=await getRequestContext();
 if(!user||!workspaceId) return jsonError("Unauthorized",401);
 const {data,error}=await supabase.from("integrations").select("id,provider,display_name,status,external_account_id,scopes,connected_at,last_error,created_at").eq("workspace_id",workspaceId).order("created_at",{ascending:false});
 if(error) return jsonError("Could not load integrations",500);
 return Response.json({integrations:data});
}

export async function POST(request:Request){
 const {supabase,user,workspaceId}=await getRequestContext();
 if(!user||!workspaceId) return jsonError("Unauthorized",401);
 const b=await request.json().catch(()=>null);
 if(!b||typeof b.provider!=="string"||typeof b.displayName!=="string") return jsonError("Provider and display name are required");
 const {data,error}=await supabase.from("integrations").insert({
  workspace_id:workspaceId,provider:b.provider.toLowerCase().slice(0,60),display_name:b.displayName.slice(0,100),
  status:"pending",external_account_id:typeof b.externalAccountId==="string"?b.externalAccountId.slice(0,200):null,
  scopes:Array.isArray(b.scopes)?b.scopes.filter((x:unknown)=>typeof x==="string").slice(0,50):[],connected_by:user.id
 }).select("id,provider,display_name,status,created_at").single();
 if(error) return jsonError(error.message,400);
 if(typeof b.secret==="string"&&b.secret.length>=8){
  const {error:secretError}=await supabase.rpc("store_integration_secret",{p_integration_id:data.id,p_secret:b.secret,p_credential_type:b.credentialType==="oauth2"?"oauth2":"api_key",p_scopes:Array.isArray(b.scopes)?b.scopes:[]});
  if(secretError) return jsonError("Integration created but credential could not be secured",400);
 }
 return Response.json({integration:{...data,status:typeof b.secret==="string"&&b.secret.length>=8?"connected":"pending",credentialConfigured:typeof b.secret==="string"&&b.secret.length>=8}},{status:201});
}
