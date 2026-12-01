import { createClient } from "@/lib/supabase/server";
import { getDefaultWorkspace } from "@/lib/supabase/workspace";

export async function getRequestContext() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { supabase, user: null, workspaceId: null };
  const workspaceId = await getDefaultWorkspace(supabase, user);
  return { supabase, user, workspaceId };
}

export function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
