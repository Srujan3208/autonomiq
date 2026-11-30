import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { data, error } = await supabase.from("workflows").select("id,name,description,status,current_version,updated_at,created_at").eq("workspace_id",workspaceId).order("updated_at",{ascending:false});
  if (error) return jsonError("Could not load workflows",500);
  return Response.json({ workflows:data });
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(()=>null);
  if (!body || typeof body.name !== "string" || !body.definition || typeof body.definition !== "object") return jsonError("Workflow name and definition are required");
  const { data, error } = await supabase.rpc("save_workflow",{
    p_workflow_id: body.id ?? null,
    p_workspace_id: workspaceId,
    p_name: body.name.slice(0,120),
    p_description: typeof body.description==="string" ? body.description.slice(0,2000) : null,
    p_status: ["draft","active","archived"].includes(body.status) ? body.status : "draft",
    p_definition: body.definition,
    p_change_note: typeof body.changeNote==="string" ? body.changeNote.slice(0,500) : null
  });
  if (error) return jsonError(error.message,400);
  return Response.json({ workflow:data });
}
