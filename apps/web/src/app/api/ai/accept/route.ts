import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.draftId !== "string" || !body.draftId.trim()) return jsonError("draftId is required");
  const { data, error } = await supabase.functions.invoke("ai-workflow-accept", {
    body: { draftId: body.draftId, workspaceId, planId: typeof body.planId === "string" ? body.planId : null, name: typeof body.name === "string" ? body.name.slice(0, 120) : undefined, activate: body.activate === true }
  });
  if (error) return jsonError(error.message || "Could not accept workflow draft", 502);
  if (!data || data.error) return jsonError(data?.error || "Could not accept workflow draft", 400);
  return Response.json({ ...data, accepted: true }, { headers: { "Cache-Control": "no-store" } });
}
