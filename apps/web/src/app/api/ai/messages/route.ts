import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const conversationId = new URL(request.url).searchParams.get("conversationId");
  if (!conversationId) return jsonError("conversationId is required.");
  const { data: conversation, error: conversationError } = await supabase.from("ai_conversations")
    .select("id").eq("id", conversationId).eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
  if (conversationError || !conversation) return jsonError("Conversation not found.", 404);
  const { data, error } = await supabase.from("ai_messages")
    .select("id,role,content,provider,model,status,tool_calls,metadata,created_at")
    .eq("conversation_id", conversationId).eq("workspace_id", workspaceId)
    .order("created_at", { ascending: true }).limit(500);
  if (error) return jsonError("Could not load conversation messages.", 500);
  return Response.json({ messages: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (typeof body?.conversationId !== "string" || !["user", "assistant"].includes(body?.role) || typeof body?.text !== "string") {
    return jsonError("Conversation, role and message text are required.");
  }
  const text = body.text.trim();
  if (!text || text.length > 30000) return jsonError("Message must contain 1–30,000 characters.");
  const { data: conversation, error: conversationError } = await supabase.from("ai_conversations")
    .select("id").eq("id", body.conversationId).eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
  if (conversationError || !conversation) return jsonError("Conversation not found.", 404);
  const content = { text, ...(body.plan && typeof body.plan === "object" ? { plan: body.plan } : {}) };
  const { data, error } = await supabase.from("ai_messages").insert({
    conversation_id: body.conversationId, workspace_id: workspaceId, user_id: user.id,
    role: body.role, content, status: "completed", metadata: {}
  }).select("id,role,content,status,created_at").single();
  if (error) return jsonError("Could not save message.", 500);
  await supabase.from("ai_conversations").update({ updated_at: new Date().toISOString() })
    .eq("id", body.conversationId).eq("workspace_id", workspaceId).eq("user_id", user.id);
  return Response.json({ message: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
