import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const hookSecretId = "ec6837eb-19dc-4878-bba2-9a67c38f2b77";
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const allowedOrigin = Deno.env.get("APP_ORIGIN") ?? "https://autonomiq-nu.vercel.app";
const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": allowedOrigin ? (origin === allowedOrigin ? allowedOrigin : "null") : "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
});
const reply = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json" } });

async function digest(value: string, algorithm: "SHA-1" | "SHA-256") {
  const bytes = await crypto.subtle.digest(algorithm, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function validatePassword(password: string): Promise<{ ok: boolean; code?: string }> {
  const length = Array.from(password).length;
  if (length < 12) return { ok: false, code: "PASSWORD_TOO_SHORT" };
  if (length > 128) return { ok: false, code: "PASSWORD_TOO_LONG" };
  if (/[\u0000-\u001f\u007f]/.test(password)) return { ok: false, code: "PASSWORD_INVALID_CHARACTERS" };

  const sha256 = await digest(password, "SHA-256");
  const { data: blocked, error: blockError } = await admin.rpc("password_guard_is_blocklisted", { p_hash: sha256 });
  if (blockError) throw new Error("LOCAL_BLOCKLIST_UNAVAILABLE");
  if (blocked === true) return { ok: false, code: "PASSWORD_COMMON_OR_WEAK" };

  const sha1 = (await digest(password, "SHA-1")).toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  let response: Response;
  try {
    response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true", "User-Agent": "AUTONOMIQ-Password-Guard/1.0" },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new Error("HIBP_UNAVAILABLE");
  }
  if (!response.ok) throw new Error("HIBP_UNAVAILABLE");
  const body = await response.text();
  if (body.length > 1_000_000) throw new Error("HIBP_INVALID_RESPONSE");
  const compromised = body.split("\n").some((line) => {
    const [candidate, count] = line.trim().split(":");
    return candidate?.toUpperCase() === suffix && Number(count) > 0;
  });
  if (compromised) return { ok: false, code: "PASSWORD_COMPROMISED" };
  return { ok: true };
}
async function getHookSecret(): Promise<string> {
  const { data, error } = await admin.rpc("read_vault_secret", { p_secret_id: hookSecretId });
  if (error || typeof data !== "string" || !data) throw new Error("PASSWORD_GUARD_SIGNING_KEY_UNAVAILABLE");
  return data;
}
async function signSignup(email: string): Promise<{ ts: number; sig: string }> {
  const ts = Math.floor(Date.now() / 1000);
  const secret = await getHookSecret();
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${email.toLowerCase().trim()}:${ts}`));
  const sig = Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return { ts, sig };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405, origin);
  if (allowedOrigin && origin !== allowedOrigin) return reply({ error: "Origin not allowed" }, 403, origin);

  const raw = await req.text();
  if (raw.length > 12_000) return reply({ error: "Request too large" }, 413, origin);
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return reply({ error: "Invalid request" }, 400, origin);
    body = parsed as Record<string, unknown>;
  } catch { return reply({ error: "Invalid JSON" }, 400, origin); }

  const action = String(body.action ?? "");
  const password = typeof body.password === "string" ? body.password : "";
  if (!password) return reply({ error: "Password is required" }, 400, origin);

  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rateKey = await digest(ip, "SHA-256");
  const { data: allowed, error: rateError } = await admin.rpc("password_guard_consume_rate_limit", {
    p_key_hash: rateKey, p_max: 8, p_window_seconds: 600,
  });
  if (rateError) return reply({ error: "Security controls unavailable" }, 503, origin);
  if (allowed !== true) return reply({ error: "Too many password security attempts. Try again later." }, 429, origin);

  let verdict: { ok: boolean; code?: string };
  try { verdict = await validatePassword(password); }
  catch (error) {
    const code = error instanceof Error ? error.message : "PASSWORD_CHECK_UNAVAILABLE";
    return reply({ error: "Password security verification is temporarily unavailable. Please try again." }, 503, origin);
  }
  if (!verdict.ok) {
    const messages: Record<string, string> = {
      PASSWORD_TOO_SHORT: "Use at least 12 characters.",
      PASSWORD_TOO_LONG: "Use no more than 128 characters.",
      PASSWORD_INVALID_CHARACTERS: "Password contains unsupported control characters.",
      PASSWORD_COMMON_OR_WEAK: "Choose a less common password.",
      PASSWORD_COMPROMISED: "This password appears in known data breaches. Choose another password.",
    };
    return reply({ error: messages[verdict.code ?? ""] ?? "Choose a different password.", code: verdict.code }, 422, origin);
  }

  if (action === "signup") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const name = String(body.displayName ?? "").trim().slice(0, 48);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Enter a valid email address." }, 400, origin);
    if (!name) return reply({ error: "Full name is required." }, 400, origin);
    let marker: { ts: number; sig: string };
    try { marker = await signSignup(email); }
    catch { return reply({ error: "Signup security is not configured yet." }, 503, origin); }

    const signupClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await signupClient.auth.signUp({
      email, password,
      options: {
        data: { display_name: name, _autonomiq_pg_ts: marker.ts, _autonomiq_pg_sig: marker.sig },
        emailRedirectTo: String(body.emailRedirectTo ?? ""),
      },
    });
    if (error) return reply({ error: error.message }, 400, origin);
    return reply({ ok: true, confirmationRequired: !data.session, message: "Check your inbox to confirm your email address." }, 200, origin);
  }

  if (action === "update-password") {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Authentication required." }, 401, origin);
    const authClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) return reply({ error: "Your session is invalid or expired. Request a new reset link." }, 401, origin);
    const { error: updateError } = await admin.auth.admin.updateUserById(user.id, { password });
    if (updateError) return reply({ error: updateError.message }, 400, origin);
    return reply({ ok: true, message: "Your password has been updated securely." }, 200, origin);
  }
  return reply({ error: "Unsupported action." }, 400, origin);
});
