import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const hookSecretId = "ec6837eb-19dc-4878-bba2-9a67c38f2b77";
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const allowedOrigin = Deno.env.get("APP_ORIGIN") ?? "https://autonomiq-nu.vercel.app";
const allowedOrigins = new Set([allowedOrigin, "https://autonomiq-nu.vercel.app"]);
const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "null",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
});
const reply = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json" } });


type SafeAuthFailure = { code: string; message: string; status: number };
function mapAuthFailure(error: { code?: string; status?: number } | null, action: "signup" | "update-password"): SafeAuthFailure {
  const providerCode = String(error?.code ?? "").toLowerCase();
  if (providerCode === "weak_password") return { code: "PASSWORD_POLICY_REJECTED", message: "Choose a stronger password that meets the password requirements.", status: 422 };
  if (providerCode === "user_already_exists" || providerCode === "email_exists" || providerCode === "email_address_exists") {
    return action === "signup"
      ? { code: "SIGNUP_CHECK_EMAIL", message: "If an account can be created with this email, you’ll receive the next steps. Try signing in or resetting your password.", status: 200 }
      : { code: "AUTH_REQUEST_FAILED", message: "We couldn’t complete that request. Please try again.", status: 400 };
  }
  if (providerCode === "signup_disabled") return { code: "SIGNUP_UNAVAILABLE", message: "New account registration is temporarily unavailable. Please try again later.", status: 503 };
  if (providerCode === "email_address_invalid" || providerCode === "validation_failed") return { code: "INVALID_EMAIL", message: "Check your email address and try again.", status: 400 };
  if (providerCode === "session_not_found" || providerCode === "user_not_found" || providerCode === "bad_jwt") return { code: "SESSION_EXPIRED", message: "Your session has expired. Please sign in again or request a new reset link.", status: 401 };
  if (error?.status === 429 || providerCode.includes("rate_limit") || providerCode.includes("too_many")) return { code: "AUTH_RATE_LIMITED", message: "Too many attempts. Please wait a few minutes before trying again.", status: 429 };
  return { code: action === "signup" ? "SIGNUP_FAILED" : "PASSWORD_UPDATE_FAILED", message: action === "signup" ? "We couldn’t create your account right now. Please try again shortly." : "We couldn’t update your password right now. Please try again shortly.", status: 503 };
}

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
async function hmacRateLimitKey(ip: string) {
  const secret = await getHookSecret();
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("autonomiq-password-guard-ip-rate-limit-v1:" + ip));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEmailRedirect(value: unknown, origin: string) {
  const fallback = origin + "/auth/callback";
  if (typeof value !== "string" || value.length > 2048) return fallback;
  try {
    const redirect = new URL(value);
    if (redirect.origin !== origin || redirect.pathname !== "/auth/callback") return fallback;
    const next = redirect.searchParams.get("next");
    if (next && (!next.startsWith("/") || next.startsWith("//") || next.includes("\\"))) {
      redirect.searchParams.delete("next");
    }
    return redirect.toString();
  } catch {
    return fallback;
  }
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
  if (req.method !== "POST") return reply({ ok: false, code: "METHOD_NOT_ALLOWED", error: "This request method isn’t supported." }, 405, origin);
  if (!origin || !allowedOrigins.has(origin)) return reply({ ok: false, code: "ORIGIN_NOT_ALLOWED", error: "This request couldn’t be completed from this website." }, 403, origin);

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

  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? "unknown";
  let rateKey: string;
  try { rateKey = await hmacRateLimitKey(ip); }
  catch {
    console.error(JSON.stringify({ event: "password_guard_rate_key_unavailable" }));
    return reply({ ok: false, code: "SECURITY_CHECK_UNAVAILABLE", error: "We can’t verify password security right now. Please try again shortly." }, 503, origin);
  }
  const { data: allowed, error: rateError } = await admin.rpc("password_guard_consume_rate_limit", {
    p_key_hash: rateKey, p_max: 8, p_window_seconds: 600,
  });
  if (rateError) { console.error(JSON.stringify({ event: "password_guard_rate_limit_unavailable" })); return reply({ ok: false, code: "SECURITY_CHECK_UNAVAILABLE", error: "We can’t verify password security right now. Please try again shortly." }, 503, origin); }
  if (allowed !== true) return reply({ ok: false, code: "TOO_MANY_ATTEMPTS", error: "Too many attempts. Please wait a few minutes and try again." }, 429, origin);

  let verdict: { ok: boolean; code?: string };
  try { verdict = await validatePassword(password); }
  catch (error) {
    const internalCode = error instanceof Error ? error.message : "PASSWORD_CHECK_UNAVAILABLE";
    console.error(JSON.stringify({ event: "password_guard_validation_failed", code: internalCode }));
    return reply({ ok: false, code: "PASSWORD_CHECK_UNAVAILABLE", error: "We can’t verify this password right now. Please try again shortly." }, 503, origin);
  }
  if (!verdict.ok) {
    const messages: Record<string, string> = {
      PASSWORD_TOO_SHORT: "Use at least 12 characters.",
      PASSWORD_TOO_LONG: "Use no more than 128 characters.",
      PASSWORD_INVALID_CHARACTERS: "Password contains unsupported control characters.",
      PASSWORD_COMMON_OR_WEAK: "Choose a less common password.",
      PASSWORD_COMPROMISED: "This password appears in known data breaches. Choose another password.",
    };
    return reply({ ok: false, code: verdict.code ?? "PASSWORD_REJECTED", error: messages[verdict.code ?? ""] ?? "Choose a different password." }, 422, origin);
  }

  if (action === "signup") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const name = String(body.displayName ?? "").trim().slice(0, 48);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Enter a valid email address." }, 400, origin);
    if (!name) return reply({ ok: false, code: "NAME_REQUIRED", error: "Please enter your full name." }, 400, origin);
    let marker: { ts: number; sig: string };
    try { marker = await signSignup(email); }
    catch { console.error(JSON.stringify({ event: "password_guard_signup_signing_unavailable" })); return reply({ ok: false, code: "SIGNUP_SECURITY_UNAVAILABLE", error: "Account security checks are temporarily unavailable. Please try again later." }, 503, origin); }

    const signupClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await signupClient.auth.signUp({
      email, password,
      options: {
        data: { display_name: name, _autonomiq_pg_ts: marker.ts, _autonomiq_pg_sig: marker.sig },
        emailRedirectTo: safeEmailRedirect(body.emailRedirectTo, origin),
      },
    });
    if (error) {
      const mapped = mapAuthFailure(error, "signup");
      if (mapped.status !== 200) console.error(JSON.stringify({ event: "password_guard_signup_failed", code: mapped.code, providerCode: error.code ?? "unknown" }));
      return reply({ ok: mapped.status === 200, code: mapped.code, error: mapped.status === 200 ? undefined : mapped.message, message: mapped.status === 200 ? mapped.message : undefined }, mapped.status, origin);
    }
    return reply({ ok: true, code: "SIGNUP_CONFIRMATION_REQUIRED", confirmationRequired: !data.session, message: "Your account request was received. Check your inbox for a verification email." }, 200, origin);
  }

  if (action === "update-password") {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ ok: false, code: "AUTH_REQUIRED", error: "Please sign in again or request a new password reset link." }, 401, origin);
    const authClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) return reply({ ok: false, code: "SESSION_EXPIRED", error: "Your session has expired. Please request a new password reset link." }, 401, origin);
    const { error: updateError } = await admin.auth.admin.updateUserById(user.id, { password });
    if (updateError) {
      const mapped = mapAuthFailure(updateError, "update-password");
      console.error(JSON.stringify({ event: "password_guard_update_failed", code: mapped.code, providerCode: updateError.code ?? "unknown" }));
      return reply({ ok: false, code: mapped.code, error: mapped.message }, mapped.status, origin);
    }
    return reply({ ok: true, code: "PASSWORD_UPDATED", message: "Your password has been changed successfully." }, 200, origin);
  }
  return reply({ ok: false, code: "UNSUPPORTED_ACTION", error: "We couldn’t complete that request. Please try again." }, 400, origin);
});
