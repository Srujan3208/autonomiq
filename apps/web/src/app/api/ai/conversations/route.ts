import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { data, error } = await supabase.from("ai_conversations")
    .select("id,title,metadata,created_at,updated_at")
    .eq("workspace_id", workspaceId).eq("user_id", user.id)
    .is("archived_at", null).order("updated_at", { ascending: false }).limit(100);
  if (error) return jsonError("Could not load chat history.", 500);
  return Response.json({ conversations: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, 120) : "New conversation";
  const { data, error } = await supabase.from("ai_conversations")
    .insert({ workspace_id: workspaceId, user_id: user.id, title: title || "New conversation", metadata: {} })
    .select("id,title,metadata,created_at,updated_at").single();
  if (error) return jsonError("Could not create conversation.", 500);
  return Response.json({ conversation: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string" || typeof body?.title !== "string") return jsonError("Conversation id and title are required.");
  const title = body.title.trim().slice(0, 120);
  if (!title) return jsonError("Conversation title cannot be empty.");
  const { data, error } = await supabase.from("ai_conversations").update({ title })
    .eq("id", body.id).eq("workspace_id", workspaceId).eq("user_id", user.id)
    .select("id,title,updated_at").maybeSingle();
  if (error) return jsonError("Could not rename conversation.", 500);
  if (!data) return jsonError("Conversation not found.", 404);
  return Response.json({ conversation: data });
}

export async function DELETE(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string") return jsonError("Conversation id is required.");
  const { data, error } = await supabase.from("ai_conversations").delete()
    .eq("id", body.id).eq("workspace_id", workspaceId).eq("user_id", user.id)
    .select("id").maybeSingle();
  if (error) return jsonError("Could not delete conversation.", 500);
  if (!data) return jsonError("Conversation not found.", 404);
  return Response.json({ deleted: true, id: data.id });
}
