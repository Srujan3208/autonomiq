import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const dynamic = "force-dynamic";

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);

  const started = Date.now();
  const checks = {
    authentication: "ok",
    database: "unknown" as "ok" | "error"
  };
  const { data, error } = await supabase.from("workspaces")
    .select("id").eq("id", workspaceId).maybeSingle();
  checks.database = !error && Boolean(data) ? "ok" : "error";

  return Response.json({
    status: checks.database === "ok" ? "ok" : "degraded",
    checks,
    latencyMs: Date.now() - started,
    timestamp: new Date().toISOString()
  }, {
    status: checks.database === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store" }
  });
}
