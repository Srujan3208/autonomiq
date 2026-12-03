import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const allowedOrigins = new Set([
  "https://autonomiq-nu.vercel.app",
  "https://autonomiq-git-feature-autonomi-6a3602-srujan3208-2877s-projects.vercel.app",
]);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "null",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
});
const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });

async function sha256(value: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(serviceKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
  if (!token) return json({ error: "Authentication required" }, 401, origin);
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const user = authData.user;
  if (authError || !user) return json({ error: "Invalid session" }, 401, origin);

  const forwarded = req.headers.get("cf-connecting-ip")
    || req.headers.get("x-real-ip")
    || req.headers.get("x-forwarded-for")?.split(",").map(x => x.trim()).filter(Boolean).at(-1)
    || "unknown";
  const ipHash = forwarded === "unknown" ? null : await sha256(forwarded);
  const now = new Date();
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  let unusualIpChange = false;

  if (ipHash) {
    const { data: recent, error: historyError } = await admin.from("audit_events")
      .select("ip_hash")
      .eq("actor_id", user.id)
      .in("action", ["auth.session_established", "auth.session_new_ip"])
      .gte("created_at", since)
      .not("ip_hash", "is", null)
      .order("created_at", { ascending: false })
      .limit(30);
    if (!historyError && recent?.length) {
      unusualIpChange = !recent.some((entry) => entry.ip_hash === ipHash);
    }
  }

  let workspaceId: string | null = null;
  const { data: owned } = await admin.from("workspaces")
    .select("id")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  workspaceId = owned?.id ?? null;
  if (!workspaceId) {
    const { data: membership } = await admin.from("workspace_members")
      .select("workspace_id")
      .eq("user_id", user.id)
      .not("accepted_at", "is", null)
      .limit(1)
      .maybeSingle();
    workspaceId = membership?.workspace_id ?? null;
  }

  const requestId = req.headers.get("cf-ray") || crypto.randomUUID();
  const { error: insertError } = await admin.from("audit_events").insert({
    workspace_id: workspaceId,
    actor_id: user.id,
    action: unusualIpChange ? "auth.session_new_ip" : "auth.session_established",
    resource_type: "session",
    resource_id: user.id,
    outcome: "success",
    request_id: requestId,
    ip_hash: ipHash,
    metadata: {
      source: "auth_callback",
      user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
      country: (req.headers.get("cf-ipcountry") || "").slice(0, 8),
      region: (req.headers.get("x-vercel-ip-country-region") || "").slice(0, 32),
      edge_ray: (req.headers.get("cf-ray") || "").slice(0, 80),
      unusual_ip_change: unusualIpChange,
      ip_storage: "hmac_sha256_fingerprint_only",
    },
  });
  if (insertError) {
    console.error(JSON.stringify({ event: "session_audit_insert_failed", code: insertError.code }));
    return json({ ok: false, error: "Session audit could not be stored" }, 503, origin);
  }
  return json({ ok: true, logged: true, unusualIpChange }, 200, origin);
});
