import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET(request: Request) {
  const { supabase,user,workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized",401);
  const url = new URL(request.url);
  const limit = Math.max(1,Math.min(100,Number(url.searchParams.get("limit")||30)));
  const { data,error } = await supabase.from("workflow_runs").select("id,workflow_id,workflow_version,status,trigger_type,input,output,error,attempt,started_at,finished_at,created_at,workflows(name)").eq("workspace_id",workspaceId).order("created_at",{ascending:false}).limit(limit);
  if (error) return jsonError("Could not load executions",500);
  return Response.json({ runs:data });
}

export async function POST(request: Request) {
  const { supabase,user,workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized",401);
  const body = await request.json().catch(()=>null);
  if (!body || typeof body.workflowId!=="string") return jsonError("workflowId is required");
  const { data: workflow,error: workflowError } = await supabase.from("workflows").select("id,current_version,status").eq("id",body.workflowId).eq("workspace_id",workspaceId).maybeSingle();
  if (workflowError || !workflow) return jsonError("Workflow not found",404);
  if (workflow.status==="archived") return jsonError("Archived workflows cannot be run",409);
  const { data,error } = await supabase.from("workflow_runs").insert({
    workspace_id:workspaceId,workflow_id:workflow.id,workflow_version:workflow.current_version,
    status:"queued",trigger_type:typeof body.triggerType==="string" ? body.triggerType.slice(0,40) : "manual",
    input:body.input && typeof body.input==="object" ? body.input : {},requested_by:user.id
  }).select("id,status,workflow_version,created_at").single();
  if (error) return jsonError("Could not create workflow run",500);
  const { error: queueError } = await supabase.from("workflow_jobs").insert({
    workspace_id:workspaceId,run_id:data.id,job_type:"workflow_execution",
    payload:{runId:data.id},status:"queued",max_attempts:5
  });
  if (queueError) {
    await supabase.from("workflow_runs").update({status:"failed",error:{code:"QUEUE_INSERT_FAILED"}}).eq("id",data.id);
    return jsonError("Workflow run was created but could not be queued",500);
  }
  const { error: workerError } = await supabase.functions.invoke("workflow-worker", { body: { limit: 1 } });
  return Response.json({ run:data, queued:true, workerTriggered: !workerError },{status:202});
}
