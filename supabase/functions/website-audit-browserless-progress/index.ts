import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

async function sha256(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(digest).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  const length = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > 4_000_000) return json({ error: "PAYLOAD_TOO_LARGE" }, 413);

  const body = await request.json().catch(() => null);
  const jobId = typeof body?.jobId === "string" ? body.jobId : "";
  const token = typeof body?.token === "string" ? body.token : "";
  if (!/^[0-9a-f-]{36}$/i.test(jobId) || token.length < 48 || token.length > 128) {
    return json({ error: "INVALID_PROGRESS_TOKEN" }, 401);
  }

  const { data: job, error } = await admin.from("website_audit_jobs")
    .select("id,workspace_id,user_id,target_url,status,progress,options,events")
    .eq("id", jobId).maybeSingle();
  if (error || !job) return json({ error: "AUDIT_NOT_FOUND" }, 404);
  if (!["running", "queued"].includes(String(job.status))) return json({ error: "AUDIT_NOT_ACTIVE" }, 409);

  const options = job.options && typeof job.options === "object" ? job.options as Record<string, unknown> : {};
  const expectedHash = typeof options._progressTokenHash === "string" ? options._progressTokenHash : "";
  const suppliedHash = await sha256(token);
  if (!expectedHash || !constantTimeEqual(expectedHash, suppliedHash)) return json({ error: "INVALID_PROGRESS_TOKEN" }, 401);

  let pageUrl = job.target_url;
  if (typeof body.pageUrl === "string") {
    try {
      const candidate = new URL(body.pageUrl);
      const target = new URL(job.target_url);
      if (candidate.origin !== target.origin || !["http:", "https:"].includes(candidate.protocol)) {
        return json({ error: "PAGE_ORIGIN_MISMATCH" }, 400);
      }
      pageUrl = candidate.toString().slice(0, 1800);
    } catch {
      return json({ error: "INVALID_PAGE_URL" }, 400);
    }
  }

  const label = typeof body.label === "string" ? body.label.replace(/[\\r\\n\\t]+/g, " ").trim().slice(0, 120) : "Browser activity";
  const detail = typeof body.detail === "string" ? body.detail.replace(/[\\r\\n\\t]+/g, " ").trim().slice(0, 500) : "";
  const stage = typeof body.stage === "string" && /^[a-z_]{2,40}$/.test(body.stage) ? body.stage : "discovering_pages";
  const requestedProgress = Number(body.progress);
  const progress = Number.isFinite(requestedProgress) ? Math.max(Number(job.progress) || 0, Math.min(94, Math.max(1, Math.round(requestedProgress)))) : Number(job.progress) || 1;

  let screenshotPath: string | null = null;
  const nextOptions = { ...options };
  const screenshotPaths = nextOptions._progressScreenshotPaths && typeof nextOptions._progressScreenshotPaths === "object"
    ? { ...(nextOptions._progressScreenshotPaths as Record<string, string>) }
    : {};
  const encoded = typeof body.screenshotBase64 === "string" ? body.screenshotBase64 : "";
  if (encoded) {
    if (encoded.length > 3_200_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return json({ error: "INVALID_SCREENSHOT" }, 413);
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    if (bytes.length < 100 || bytes.length > 2_400_000) return json({ error: "INVALID_SCREENSHOT_SIZE" }, 413);
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {
      return json({ error: "SCREENSHOT_MUST_BE_JPEG" }, 415);
    }
    const screenshotName = typeof body.screenshotName === "string" ? body.screenshotName : "";
    if (screenshotName && !/^[a-z0-9][a-z0-9._-]{0,100}$/i.test(screenshotName)) return json({ error: "INVALID_SCREENSHOT_NAME" }, 400);
    const fileName = (screenshotName || "live-current") + ".jpg";
    screenshotPath = job.workspace_id + "/audits/" + job.user_id + "/" + job.id + "/screenshots/" + fileName;
    const { error: uploadError } = await admin.storage.from("autonomiq-artifacts").upload(
      screenshotPath, bytes, { contentType: "image/jpeg", upsert: true, cacheControl: "0" },
    );
    if (uploadError) return json({ error: "SCREENSHOT_UPLOAD_FAILED" }, 502);
    if (screenshotName) screenshotPaths[fileName] = screenshotPath;
    nextOptions._progressScreenshotPaths = screenshotPaths;
  }

  const now = new Date().toISOString();
  const existingEvents = Array.isArray(job.events) ? job.events : [];
  const event = { at: now, label, detail, status: "done", pageUrl };
  const update: Record<string, unknown> = {
    progress,
    stage,
    events: [...existingEvents.slice(-119), event],
    live_page_url: pageUrl,
    live_action: label,
    live_updated_at: now,
    lease_expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    updated_at: now,
  };
  if (encoded) update.options = nextOptions;
  if (screenshotPath) update.live_screenshot_path = screenshotPath;

  const { error: updateError } = await admin.from("website_audit_jobs").update(update)
    .eq("id", job.id).eq("workspace_id", job.workspace_id).eq("status", job.status);
  if (updateError) return json({ error: "PROGRESS_UPDATE_FAILED" }, 502);
  return json({ ok: true, progress, screenshotUpdated: Boolean(screenshotPath) });
});
