import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET(request: Request) {
  const { supabase,user,workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized",401);
  const url = new URL(request.url);
  const runId = url.searchParams.get("runId");
  const limit = Math.max(1,Math.min(100,Number(url.searchParams.get("limit")||30)));
  let query = supabase.from("workflow_runs").select("id,workflow_id,workflow_version,status,trigger_type,input,output,error,attempt,started_at,finished_at,created_at,workflows(name)").eq("workspace_id",workspaceId);
  if (runId) {
    if (!/^[0-9a-f-]{36}$/i.test(runId)) return jsonError("Invalid runId");
    query = query.eq("id",runId);
  }
  const { data,error } = await query.order("created_at",{ascending:false}).limit(runId?1:limit);
  if (error) return jsonError("Could not load executions",500);
  return Response.json({ runs:data });
}

export async function POST(request: Request) {
  const { supabase,user,workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized",401);
  const body = await request.json().catch(()=>null);
  if (!body || typeof body.workflowId!=="string") return jsonError("workflowId is required");
  const { data,error } = await supabase.rpc("enqueue_workflow_run", {
    p_workflow_id: body.workflowId,
    p_input: body.input && typeof body.input==="object" ? body.input : {},
    p_trigger_type: typeof body.triggerType==="string" ? body.triggerType.slice(0,40) : "manual"
  });
  if (error) return jsonError(error.message, error.code==="42501"?403:400);
  // Workflow jobs are claimed by the service-authenticated background dispatcher.
  // A user-session invoke cannot authenticate to the internal worker.
  return Response.json({ run:data, queued:true, workerTriggered:false, dispatch:"background" },{status:202});
}
