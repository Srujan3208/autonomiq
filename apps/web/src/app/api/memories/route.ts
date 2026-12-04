import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPES = ["preference", "context", "fact", "instruction"] as const;

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { data, error } = await supabase.from("agent_memories")
    .select("id,agent_id,memory_type,memory_key,content,confidence,approval_status,approved_at,expires_at,created_at,updated_at")
    .eq("workspace_id", workspaceId).eq("user_id", user.id).is("archived_at", null)
    .order("updated_at", { ascending: false }).limit(100);
  if (error) return jsonError("Could not load AI memory", 500);
  return Response.json({ memories: data }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.key !== "string" || typeof body.content !== "string") return jsonError("Memory key and content are required");
  const key = body.key.trim().toLowerCase().slice(0, 120);
  const content = body.content.trim();
  if (!key || content.length < 1 || content.length > 4000) return jsonError("Memory content must be between 1 and 4,000 characters");
  const memoryType = TYPES.includes(body.type) ? body.type : "preference";
  const agentId = typeof body.agentId === "string" && UUID.test(body.agentId) ? body.agentId : null;
  const { data, error } = await supabase.from("agent_memories").insert({
    workspace_id: workspaceId, user_id: user.id, agent_id: agentId,
    memory_type: memoryType, memory_key: key, content,
    confidence: 1, approval_status: "pending"
  }).select("id,agent_id,memory_type,memory_key,content,confidence,approval_status,created_at,updated_at").single();
  if (error) return jsonError(error.code === "23505" ? "A memory with this key already exists in this scope" : "Could not save memory", error.code === "23505" ? 409 : 400);
  return Response.json({ memory: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.id !== "string" || !UUID.test(body.id)) return jsonError("A valid memory id is required");
  const patch: Record<string, unknown> = {};
  if (body.action === "approve") { patch.approval_status = "approved"; patch.approved_at = new Date().toISOString(); }
  else if (body.action === "reject") { patch.approval_status = "rejected"; patch.approved_at = null; }
  else if (body.action === "archive") patch.archived_at = new Date().toISOString();
  else if (typeof body.content === "string" && body.content.trim().length > 0 && body.content.length <= 4000) {
    patch.content = body.content.trim();
    patch.approval_status = "pending";
    patch.approved_at = null;
  } else return jsonError("Unsupported memory update");
  patch.updated_at = new Date().toISOString();
  const { data, error } = await supabase.from("agent_memories").update(patch)
    .eq("id", body.id).eq("workspace_id", workspaceId).eq("user_id", user.id)
    .select("id,approval_status,approved_at,archived_at").maybeSingle();
  if (error) return jsonError("Could not update memory", 400);
  if (!data) return jsonError("Memory not found", 404);
  return Response.json({ memory: data }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !UUID.test(id)) return jsonError("A valid memory id is required");
  const { data, error } = await supabase.from("agent_memories").delete()
    .eq("id", id).eq("workspace_id", workspaceId).eq("user_id", user.id).select("id").maybeSingle();
  if (error) return jsonError("Could not delete memory", 400);
  if (!data) return jsonError("Memory not found", 404);
  return Response.json({ deleted: true, id: data.id });
}
