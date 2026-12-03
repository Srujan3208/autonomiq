import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

const allowedSections = new Set(["general", "appearance", "notifications", "security"]);
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { data, error } = await supabase.from("workspace_preferences")
    .select("preferences,updated_at")
    .eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
  if (error) return jsonError("Could not load workspace preferences", 500);
  return Response.json({ preferences: data?.preferences ?? {}, updatedAt: data?.updated_at ?? null }, {
    headers: { "Cache-Control": "no-store" }
  });
}

export async function PATCH(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (!isRecord(body) || !allowedSections.has(String(body.section))) return jsonError("A supported settings section is required");
  if (!isRecord(body.values)) return jsonError("Settings values must be an object");
  const encoded = JSON.stringify(body.values);
  if (encoded.length > 12000) return jsonError("Settings payload is too large", 413);
  const { data: existing, error: readError } = await supabase.from("workspace_preferences")
    .select("preferences").eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
  if (readError) return jsonError("Could not read current preferences", 500);
  const current = isRecord(existing?.preferences) ? existing.preferences : {};
  const next = { ...current, [String(body.section)]: body.values };
  const { data, error } = await supabase.from("workspace_preferences")
    .upsert({ workspace_id: workspaceId, user_id: user.id, preferences: next, updated_at: new Date().toISOString() }, {
      onConflict: "workspace_id,user_id"
    }).select("preferences,updated_at").single();
  if (error) return jsonError("Could not save workspace preferences", 500);
  return Response.json({ preferences: data.preferences, updatedAt: data.updated_at }, {
    headers: { "Cache-Control": "no-store" }
  });
}
