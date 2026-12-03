import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) return jsonError("Session expired", 401);
  if (!base || !anon) return jsonError("Supabase environment is not configured", 503);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.appId !== "string" || typeof body.appSecret !== "string" ||
      typeof body.verifyToken !== "string" || !Array.isArray(body.workflowIds)) {
    return jsonError("Meta App ID, App Secret, Verify Token and selected workflow IDs are required", 400);
  }
  try {
    const response = await fetch(base + "/functions/v1/whatsapp-webhook-config", {
      method: "POST",
      headers: {
        apikey: anon,
        Authorization: "Bearer " + data.session.access_token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ...body, workspaceId }),
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = typeof result?.error === "string" ? result.error : "WhatsApp webhook configuration failed";
      return jsonError(message, response.status);
    }
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError("WhatsApp webhook configuration service is temporarily unavailable", 502);
  }
}
