import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET(_request: Request, { params }: { params: Promise<{id:string}> }) {
  const { supabase,user,workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized",401);
  const { id } = await params;
  const { data: workflow,error: workflowError } = await supabase.from("workflows").select("id").eq("id",id).eq("workspace_id",workspaceId).maybeSingle();
  if (workflowError || !workflow) return jsonError("Workflow not found",404);
  const { data,error } = await supabase.from("workflow_versions").select("id,version,change_note,created_by,created_at,definition").eq("workflow_id",id).order("version",{ascending:false});
  if (error) return jsonError("Could not load workflow history",500);
  return Response.json({ versions:data });
}
