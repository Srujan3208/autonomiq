import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);

  const { data, error } = await supabase
    .from("workflow_triggers")
    .select("id,workflow_id,trigger_type,enabled,schedule_cron,timezone,next_run_at,last_run_at,created_at,workflows(name,status)")
    .eq("workspace_id", workspaceId)
    .eq("trigger_type", "schedule")
    .order("created_at", { ascending: false });

  if (error) return jsonError("Could not load schedules", 500);
  return Response.json({ schedules: data ?? [] });
}


export async function DELETE(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);

  const scheduleId = new URL(request.url).searchParams.get("id");
  if (!scheduleId || !/^[0-9a-f-]{36}$/i.test(scheduleId)) {
    return jsonError("A valid schedule ID is required", 400);
  }

  const { data, error } = await supabase
    .from("workflow_triggers")
    .delete()
    .eq("id", scheduleId)
    .eq("workspace_id", workspaceId)
    .eq("trigger_type", "schedule")
    .select("id")
    .maybeSingle();

  if (error) return jsonError("Could not delete schedule", 500);
  if (!data) return jsonError("Schedule not found", 404);
  return Response.json({ ok: true, deletedId: data.id });
}
