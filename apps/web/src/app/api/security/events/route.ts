import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const dynamic = "force-dynamic";

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);

  // Row-level security limits this query to workspace owners and administrators.
  const { data, error } = await supabase.from("audit_events")
    .select("id,actor_id,action,resource_type,resource_id,outcome,request_id,ip_hash,metadata,created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return jsonError("Security activity is not available for this workspace role.", 403);
  return Response.json({ events: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
