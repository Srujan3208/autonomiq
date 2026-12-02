import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
// Support Supabase's current publishable key name and the legacy anon key.
const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

async function callOAuth(action: string, method: "GET" | "POST", body: Record<string, unknown>, accessToken: string) {
  if (!base || !anon) throw new Error("Supabase environment is not configured");
  const url = new URL(base + "/functions/v1/integration-oauth");
  url.searchParams.set("action", action);
  if (method === "GET" && typeof body.workspaceId === "string") url.searchParams.set("workspaceId", body.workspaceId);
  const response = await fetch(url, {
    method,
    headers: { apikey: anon, Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Integration request failed");
  return data;
}

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) return jsonError("Session expired", 401);
  try { return Response.json(await callOAuth("list", "GET", { workspaceId }, data.session.access_token), { headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return jsonError(e instanceof Error ? e.message : "Could not list integrations", 502); }
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) return jsonError("Session expired", 401);
  const body = await request.json().catch(() => null);
  const action = typeof body?.action === "string" ? body.action : "";
  if (!["configure-provider", "start-oauth", "disconnect", "delete", "refresh-token"].includes(action)) return jsonError("Unsupported integration action", 400);
  try {
    const result = await callOAuth(action, "POST", { ...body, workspaceId }, data.session.access_token);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return jsonError(e instanceof Error ? e.message : "Integration request failed", 502); }
}
