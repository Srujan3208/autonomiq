import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in again to continue." }, 401);
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return json({ error: "Your sign-in session is invalid or expired." }, 401);
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 8192) return json({ error: "Request is too large." }, 413);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "Invalid request." }, 400);
  const action = typeof body.action === "string" ? body.action : "";
  const jobId = typeof body.jobId === "string" ? body.jobId : "";
  if (!UUID.test(jobId)) return json({ error: "A valid website audit id is required." }, 400);
  const { data: job, error: jobError } = await admin.from("website_audit_jobs").select("id,user_id,target_url,status,options,progress").eq("id", jobId).eq("user_id", user.id).maybeSingle();
  if (jobError) return json({ error: "Could not verify website audit ownership." }, 500);
  if (!job) return json({ error: "Website audit not found." }, 404);
  if (action === "delete") {
    const { error } = await admin.rpc("delete_website_audit_auth_session", { p_job_id: jobId });
    if (error) return json({ error: "Could not remove the encrypted website login session." }, 500);
    return json({ ok: true });
  }
  if (action !== "create") return json({ error: "Unsupported credential action." }, 400);
  if (job.status !== "awaiting_credentials") return json({ error: "This audit is no longer waiting for sign-in details. Refresh the audit and try again." }, 409);
  const loginUrl = typeof body.loginUrl === "string" ? body.loginUrl.trim() : "";
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!loginUrl || loginUrl.length > 2048) return json({ error: "Enter the website's login URL." }, 400);
  if (!username || username.length > 320) return json({ error: "Enter the website username or email." }, 400);
  if (!password || password.length > 256) return json({ error: "Enter the website password." }, 400);
  let parsed: URL;
  try { parsed = new URL(loginUrl); } catch { return json({ error: "Enter a valid HTTP or HTTPS login URL." }, 400); }
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password ||
      (parsed.protocol === "https:" && parsed.port && parsed.port !== "443") ||
      (parsed.protocol === "http:" && parsed.port && parsed.port !== "80")) {
    return json({ error: "Use a public HTTP or HTTPS login URL without embedded credentials or a custom port." }, 400);
  }
  const targetHost = new URL(job.target_url).hostname.toLowerCase();
  const loginHost = parsed.hostname.toLowerCase();
  const sameSite = loginHost === targetHost || loginHost.endsWith("." + targetHost) || targetHost.endsWith("." + loginHost);
  if (!sameSite) return json({ error: "For safety, the login page must belong to the same website as the audit target." }, 400);
  parsed.hash = "";
  const jobOptions = job.options && typeof job.options === "object" && !Array.isArray(job.options)
    ? { ...(job.options as Record<string, unknown>) }
    : {};
  const preserveCheckpoint = jobOptions._resumeExistingAuditAfterAuth === true
    && typeof jobOptions._auditCursor === "object"
    && jobOptions._auditCursor !== null
    && Array.isArray(jobOptions._partialPages);
  delete jobOptions._resumeExistingAuditAfterAuth;
  const { data, error } = await admin.rpc("create_website_audit_auth_session_internal", {
    p_job_id: jobId, p_user_id: user.id, p_login_url: parsed.toString(), p_username: username, p_password: password,
  });
  if (error) {
    if (error.code === "P0002") return json({ error: "Website audit not found." }, 404);
    if (error.code === "55000") return json({ error: "This audit is no longer waiting for sign-in details." }, 409);
    if (error.code === "22023") return json({ error: error.message || "Invalid website sign-in details." }, 400);
    return json({ error: "The secure sign-in handoff could not be saved. Please retry." }, 500);
  }
  if (!data?.ok) return json({ error: "The secure sign-in handoff could not be saved." }, 500);
  if (preserveCheckpoint) {
    const resumedAt = Date.now();
    const previousCursor = jobOptions._auditCursor as Record<string, unknown>;
    const nextOptions = {
      ...jobOptions,
      _auditStartedAt: resumedAt,
      _auditCursor: { ...previousCursor, auditStartedAt: resumedAt },
      _progressTokenHash: null,
    };
    const { data: queuedJob, error: resumeError } = await admin
      .from("website_audit_jobs")
      .select("events")
      .eq("id", jobId)
      .eq("user_id", user.id)
      .eq("status", "queued")
      .maybeSingle();
    if (resumeError || !queuedJob) return json({ error: "Credentials were saved, but the responsive checkpoint could not be restored. Refresh the audit before retrying." }, 500);
    const events = Array.isArray(queuedJob.events) ? queuedJob.events : [];
    events.push({
      at: new Date(resumedAt).toISOString(),
      label: "Resuming saved desktop evidence",
      detail: "The existing desktop crawl and screenshots are preserved. Chromium will now capture the 56-profile homepage matrix, then tablet screenshots, then mobile screenshots.",
      status: "done",
    });
    const { error: restoreError } = await admin
      .from("website_audit_jobs")
      .update({
        options: nextOptions,
        stage: "checking_responsive",
        progress: 75,
        next_attempt_at: new Date(resumedAt + 10000).toISOString(),
        result: null,
        report_path: null,
        finished_at: null,
        events,
        live_action: "Secure sign-in received · resuming saved desktop evidence",
        live_updated_at: new Date(resumedAt).toISOString(),
        updated_at: new Date(resumedAt).toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", user.id)
      .eq("status", "queued");
    if (restoreError) return json({ error: "Credentials were saved, but the responsive checkpoint could not be restored. Refresh the audit before retrying." }, 500);
  }
  return json({
    ok: true,
    message: preserveCheckpoint
      ? "Credentials encrypted in Supabase Vault. Chromium will resume the saved desktop evidence and continue tablet and mobile sweeps."
      : "Credentials encrypted in Supabase Vault. The isolated Chromium runner will resume this audit.",
    expiresAt: data.expiresAt,
  }, 202);
});
