import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { data, error } = await supabase.from("workflows").select("id,name,description,status,current_version,updated_at,created_at").eq("workspace_id",workspaceId).order("updated_at",{ascending:false});
  if (error) return jsonError("Could not load workflows",500);
  return Response.json({ workflows:data });
}

function validateWorkflowDefinition(definition: unknown): string | null {
  if (!definition || typeof definition !== "object" || Array.isArray(definition)) return "Workflow definition must be an object";
  const graph = definition as { nodes?: unknown; edges?: unknown };
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return "Workflow definition must contain nodes and edges arrays";
  if (graph.nodes.length > 200 || graph.edges.length > 500) return "Workflow is too large (maximum 200 nodes and 500 connections)";
  const ids = new Set<string>();
  for (const node of graph.nodes) {
    if (!node || typeof node !== "object" || typeof (node as { id?: unknown }).id !== "string" || !(node as { id: string }).id.trim()) return "Every workflow node must have a non-empty string ID";
    const id = (node as { id: string }).id;
    if (ids.has(id)) return "Workflow contains duplicate node IDs";
    ids.add(id);
  }
  const indegree = new Map<string, number>([...ids].map((id) => [id, 0]));
  const outgoing = new Map<string, string[]>([...ids].map((id) => [id, []]));
  const seenEdges = new Set<string>();
  for (const edge of graph.edges) {
    if (!edge || typeof edge !== "object") return "Workflow contains an invalid connection";
    const source = (edge as { source?: unknown }).source;
    const target = (edge as { target?: unknown }).target;
    if (typeof source !== "string" || typeof target !== "string" || !ids.has(source) || !ids.has(target) || source === target) return "Every connection must link two different existing nodes";
    const key = source + "\u0000" + target;
    if (seenEdges.has(key)) return "Workflow contains duplicate connections";
    seenEdges.add(key);
    outgoing.get(source)!.push(target);
    indegree.set(target, indegree.get(target)! + 1);
  }
  const ready = [...indegree].filter(([, degree]) => degree === 0).map(([id]) => id);
  let visited = 0;
  while (ready.length) {
    const id = ready.pop()!;
    visited += 1;
    for (const next of outgoing.get(id)!) {
      const degree = indegree.get(next)! - 1;
      indegree.set(next, degree);
      if (degree === 0) ready.push(next);
    }
  }
  if (visited !== ids.size) return "Workflow connections contain a cycle";
  return null;
}

export async function DELETE(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (!body || (body.all !== true && (typeof body.id !== "string" || !body.id.trim()))) {
    return jsonError("Provide a workflow id or set all=true");
  }
  if (body.all === true) {
    const { data, error } = await supabase.from("workflows").delete().eq("workspace_id", workspaceId).select("id");
    if (error) return jsonError("Could not delete workflows. Related records may still be in use.", 409);
    return Response.json({ deletedCount: data?.length ?? 0 });
  }
  const { data, error } = await supabase.from("workflows").delete()
    .eq("id", body.id).eq("workspace_id", workspaceId).select("id").maybeSingle();
  if (error) return jsonError("Could not delete workflow. Related records may still be in use.", 409);
  if (!data) return jsonError("Workflow not found", 404);
  return Response.json({ deletedCount: 1, id: data.id });
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.name !== "string" || !body.definition || typeof body.definition !== "object") return jsonError("Workflow name and definition are required");
  const validationError = validateWorkflowDefinition(body.definition);
  if (validationError) return jsonError(validationError, 422);
  const { data, error } = await supabase.rpc("save_workflow", {
    p_workflow_id: body.id ?? null,
    p_workspace_id: workspaceId,
    p_name: body.name.trim().slice(0, 120),
    p_description: typeof body.description === "string" ? body.description.slice(0, 2000) : null,
    p_status: ["draft", "active", "archived"].includes(body.status) ? body.status : "draft",
    p_definition: body.definition,
    p_change_note: typeof body.changeNote === "string" ? body.changeNote.slice(0, 500) : null
  });
  if (error) return jsonError(error.message, 400);
  return Response.json({ workflow: data });
}
