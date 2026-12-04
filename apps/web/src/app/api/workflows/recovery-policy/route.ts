import { getRequestContext, jsonError } from "@/lib/supabase/request-context";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function GET(){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const [workflows,policies]=await Promise.all([
  supabase.from("workflows").select("id,name").eq("workspace_id",workspaceId).order("updated_at",{ascending:false}).limit(100),
  supabase.from("workflow_recovery_policies").select("id,workflow_id,enabled,max_attempts,backoff_strategy,base_delay_seconds,retryable_error_codes,require_approval_for_side_effect_replay,updated_at").eq("workspace_id",workspaceId)
 ]);
 if(workflows.error||policies.error)return jsonError("Could not load recovery policies",500);
 return Response.json({workflows:workflows.data,policies:policies.data},{headers:{"Cache-Control":"no-store"}});
}
export async function POST(request:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const b=await request.json().catch(()=>null);
 if(!b||typeof b.workflowId!=="string"||!UUID.test(b.workflowId))return jsonError("Choose a valid workflow");
 const maxAttempts=Number(b.maxAttempts),delay=Number(b.baseDelaySeconds);
 if(!Number.isInteger(maxAttempts)||maxAttempts<0||maxAttempts>8)return jsonError("Maximum attempts must be between 0 and 8");
 if(!Number.isInteger(delay)||delay<1||delay>3600)return jsonError("Base delay must be between 1 and 3,600 seconds");
 const strategy=["fixed","linear","exponential"].includes(b.backoffStrategy)?b.backoffStrategy:"exponential";
 const {data:workflow,error:workflowError}=await supabase.from("workflows").select("id").eq("id",b.workflowId).eq("workspace_id",workspaceId).maybeSingle();
 if(workflowError||!workflow)return jsonError("Workflow not found",404);
 const {data,error}=await supabase.from("workflow_recovery_policies").upsert({
  workspace_id:workspaceId,workflow_id:b.workflowId,enabled:b.enabled!==false,max_attempts:maxAttempts,
  backoff_strategy:strategy,base_delay_seconds:delay,
  retryable_error_codes:["NETWORK_ERROR","RATE_LIMITED","PROVIDER_HTTP_ERROR","TIMEOUT"],
  require_approval_for_side_effect_replay:true,created_by:user.id,updated_at:new Date().toISOString()
 },{onConflict:"workspace_id,workflow_id"}).select("id,workflow_id,enabled,max_attempts,backoff_strategy,base_delay_seconds,updated_at").single();
 if(error)return jsonError("Could not save recovery policy. Workspace owner/admin permission is required.",403);
 return Response.json({policy:data});
}
