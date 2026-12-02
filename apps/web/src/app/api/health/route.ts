import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const dynamic = "force-dynamic";

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);

  const started = Date.now();
  const { data, error } = await supabase.from("workspaces")
    .select("id").eq("id", workspaceId).maybeSingle();
  if (error || !data) return Response.json({
    status: "degraded",
    checks: { authentication: "ok", database: "error" },
    timestamp: new Date().toISOString()
  }, { status: 503, headers: { "Cache-Control": "no-store" } });

  return Response.json({
    status: "ok",
    checks: { authentication: "ok", database: "ok" },
    latencyMs: Date.now() - started,
    timestamp: new Date().toISOString()
  }, { headers: { "Cache-Control": "no-store" } });
}
