import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError("Invalid run id", 400);
  const { data, error } = await supabase.rpc("get_workflow_run_detail", { p_run_id: id });
  if (error) return jsonError(error.message || "Could not load run details", error.code === "42501" ? 403 : 404);
  if (!data) return jsonError("Run not found", 404);
  return Response.json({ detail: data }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError("Invalid run id", 400);
  const { data, error } = await supabase.rpc("retry_workflow_run", { p_run_id: id });
  if (error) return jsonError(error.message || "Could not retry run", error.code === "42501" ? 403 : 400);
  return Response.json({ run: data, queued: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
}
