import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const allowedOrigin = Deno.env.get("APP_ORIGIN") ?? "https://autonomiq-nu.vercel.app";
const allowedOrigins = new Set([allowedOrigin, "https://autonomiq-git-feature-autonomi-6a3602-srujan3208-2877s-projects.vercel.app"]);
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

async function consume(key: string, maximum: number) {
  const { data, error } = await admin.rpc("password_guard_consume_rate_limit", {
    p_key_hash: await sha256(key),
    p_max: maximum,
    p_window_seconds: 600,
  });
  if (error) throw new Error("RATE_LIMIT_STORE_UNAVAILABLE");
  return data === true;
}

async function resolveIdentity(email: string) {
  const { data, error } = await admin.rpc("lookup_auth_user_workspace", { p_email: email });
  if (error) {
    console.error(JSON.stringify({ event: "login_audit_identity_lookup_failed", code: error.code }));
    return { actor_id: null, workspace_id: null };
  }
  const row = Array.isArray(data) ? data[0] : data;
  return { actor_id: row?.user_id ?? null, workspace_id: row?.workspace_id ?? null };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405, origin);
  if (!origin || !allowedOrigins.has(origin)) return json({ ok: false, error: "Origin not allowed" }, 403, origin);

  const raw = await req.text();
  if (raw.length > 12_000) return json({ ok: false, error: "Request too large" }, 413, origin);
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ ok: false, error: "Invalid request" }, 400, origin);
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "Invalid request" }, 400, origin);
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || !password || password.length > 256) {
    return json({ ok: false, code: "INVALID_CREDENTIALS", error: "Enter a valid email and password." }, 400, origin);
  }

  const ip = req.headers.get("cf-connecting-ip")
    || req.headers.get("x-real-ip")
    || req.headers.get("x-forwarded-for")?.split(",").map(x => x.trim()).filter(Boolean).at(-1)
    || "unknown";
  const ipHash = ip === "unknown" ? null : await sha256(ip);
  const emailHash = await sha256(email);

  try {
    const [ipAllowed, accountAllowed] = await Promise.all([
      consume("login-ip:" + ip, 20),
      consume("login-account:" + email, 8),
    ]);
    if (!ipAllowed || !accountAllowed) {
      const identity = await resolveIdentity(email);
      await admin.from("audit_events").insert({
        ...identity,
        action: "auth.login_rate_limited",
        resource_type: "authentication",
        outcome: "denied",
        request_id: req.headers.get("cf-ray") || crypto.randomUUID(),
        ip_hash: ipHash,
        metadata: {
          email_hash: emailHash,
          user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
          limit_scope: !ipAllowed ? "ip" : "account",
        },
      });
      return json({ ok: false, code: "TOO_MANY_ATTEMPTS", error: "Too many sign-in attempts. Wait 10 minutes before trying again." }, 429, origin);
    }
  } catch (error) {
    console.error(JSON.stringify({ event: "login_rate_limit_unavailable", code: error instanceof Error ? error.message : "unknown" }));
    return json({ ok: false, code: "SECURITY_CHECK_UNAVAILABLE", error: "Sign-in security checks are temporarily unavailable. Please try again shortly." }, 503, origin);
  }

  const signInClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await signInClient.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    const identity = await resolveIdentity(email);
    const { error: auditError } = await admin.from("audit_events").insert({
      ...identity,
      action: "auth.login_failed",
      resource_type: "authentication",
      outcome: "failure",
      request_id: req.headers.get("cf-ray") || crypto.randomUUID(),
      ip_hash: ipHash,
      metadata: {
        email_hash: emailHash,
        user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
        reason: "invalid_credentials",
      },
    });
    if (auditError) console.error(JSON.stringify({ event: "login_failure_audit_failed", code: auditError.code }));
    return json({ ok: false, code: "INVALID_CREDENTIALS", error: "Email or password is incorrect." }, 200, origin);
  }

  return json({
    ok: true,
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_in: data.session.expires_in,
      token_type: data.session.token_type,
    },
  }, 200, origin);
});
