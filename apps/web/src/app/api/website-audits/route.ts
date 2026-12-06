import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const dynamic = "force-dynamic";

type RequestSupabase = Awaited<ReturnType<typeof getRequestContext>>["supabase"];

type WebsiteAuditRequestBody = {
  targetUrl?: unknown;
  options?: {
    viewport?: { width?: unknown; height?: unknown };
    viewportProfiles?: unknown;
    maxPages?: unknown;
    mobile?: unknown;
  };
};

async function readJsonBody(request: Request, maxBytes = 64 * 1024): Promise<unknown> {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw Object.assign(new Error("Request body is too large."), { status: 413 });
  }
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw Object.assign(new Error("Request body is too large."), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw Object.assign(new Error("Request body must contain valid JSON."), { status: 400 });
  }
}

async function hasUsableBrowserlessConnection(supabase: RequestSupabase, workspaceId: string, userId: string): Promise<boolean> {
  const { data: integrations, error: integrationError } = await supabase
    .from("integrations").select("id")
    .eq("workspace_id", workspaceId).eq("provider", "browserless").eq("status", "connected");
  if (integrationError) throw integrationError;
  const ids = (integrations ?? []).map((row: { id: string }) => row.id).filter(Boolean);
  if (!ids.length) return false;
  const { data: credentials, error: credentialError } = await supabase
    .from("integration_credentials").select("integration_id")
    .in("integration_id", ids).is("revoked_at", null).not("vault_secret_id", "is", null)
    .or("sharing_scope.eq.workspace,owner_user_id.eq." + userId);
  if (credentialError) throw credentialError;
  return Boolean(credentials?.length);
}

function isPublicIPv4(host: string): boolean {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) || (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113));
}

function validateUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname) return null;
    if (url.username || url.password || (url.port && !["80", "443"].includes(url.port))) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
        host.endsWith(".internal") || host.endsWith(".test") || host.endsWith(".invalid") ||
        host === "metadata.google.internal" || host.includes(":")) return null;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) && !isPublicIPv4(host)) return null;
    return url.toString();
  } catch { return null; }
}

export async function GET(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (id) {
    const { data, error } = await supabase.from("website_audit_jobs")
      .select("id,target_url,status,progress,stage,options,result,error,report_path,report_file_name,events,live_screenshot_path,live_page_url,live_action,live_updated_at,created_at,updated_at,started_at,finished_at")
      .eq("id", id).eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
    if (error) return jsonError("Could not load this website audit.", 500);
    if (!data) return jsonError("Website audit not found.", 404);
    let liveScreenshotUrl: string | null = null;
    if (data.live_screenshot_path) {
      const { data: signed } = await supabase.storage.from("autonomiq-artifacts")
        .createSignedUrl(data.live_screenshot_path, 3600);
      liveScreenshotUrl = signed?.signedUrl ?? null;
    }
    const screenshotPaths = data.status === "completed" && data.result && typeof data.result === "object" &&
      data.result.screenshots && typeof data.result.screenshots === "object"
      ? Object.entries(data.result.screenshots as Record<string, unknown>)
          .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].length > 0)
          .slice(0, 1500)
      : [];
    const screenshotPairs: (readonly [string, string] | null)[] = [];
    // Sign completed evidence in small batches. During a live run only the
    // frequently refreshed live screenshot is signed, avoiding hundreds of
    // redundant storage requests on every progress poll.
    for (let offset = 0; offset < screenshotPaths.length; offset += 25) {
      const batch = await Promise.all(screenshotPaths.slice(offset, offset + 25).map(async ([name, path]) => {
        const { data: signed } = await supabase.storage.from("autonomiq-artifacts").createSignedUrl(path, 3600);
        return signed?.signedUrl ? [name, signed.signedUrl] as const : null;
      }));
      screenshotPairs.push(...batch);
    }
    const screenshotUrls = Object.fromEntries(screenshotPairs.filter(
      (entry): entry is readonly [string, string] => entry !== null
    ));
    const result = data.result && typeof data.result === "object"
      ? { ...data.result, screenshotUrls }
      : data.result;
    const safeOptions = data.options && typeof data.options === "object"
      ? { ...data.options } as Record<string, unknown>
      : data.options;
    if (safeOptions && typeof safeOptions === "object") { delete safeOptions._progressTokenHash; delete safeOptions._progressScreenshotPaths; }
    const job = {
      ...data,
      options: safeOptions,
      result,
      liveScreenshotUrl,
      liveAction: data.live_action,
      livePageUrl: data.live_page_url,
      liveUpdatedAt: data.live_updated_at,
    };
    return Response.json({ job }, { headers: { "Cache-Control": "no-store" } });
  }
  if (url.searchParams.get("runner") === "1") {
    try {
      const [{ data: runnerRows }, browserlessConfigured] = await Promise.all([
        supabase.rpc("get_website_audit_runner_status"),
        hasUsableBrowserlessConnection(supabase, workspaceId, user.id),
      ]);
      const runnerStatus = Array.isArray(runnerRows) ? runnerRows[0] ?? null : runnerRows ?? null;
      return Response.json({ runnerStatus, browserlessConfigured }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return jsonError("Could not verify the Browserless workspace connection.", 500);
    }
  }

  const { data, error } = await supabase.from("website_audit_jobs")
    .select("id,target_url,status,progress,stage,result,error,report_path,report_file_name,events,created_at,updated_at,finished_at")
    .eq("workspace_id", workspaceId).eq("user_id", user.id)
    .order("created_at", { ascending: false }).limit(100);
  if (error) return jsonError("Could not load website audit history.", 500);
  try {
    const [{ data: runnerRows }, browserlessConfigured] = await Promise.all([
      supabase.rpc("get_website_audit_runner_status"),
      hasUsableBrowserlessConnection(supabase, workspaceId, user.id),
    ]);
    const runnerStatus = Array.isArray(runnerRows) ? runnerRows[0] ?? null : runnerRows ?? null;
    return Response.json({ jobs: data ?? [], runnerStatus, browserlessConfigured }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError("Could not verify the Browserless workspace connection.", 500);
  }
}


export async function DELETE(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("An audit id is required.", 400);

  const { data: job, error: lookupError } = await supabase.from("website_audit_jobs")
    .select("id,report_path,live_screenshot_path,result,auth_session_id")
    .eq("id", id).eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
  if (lookupError) return jsonError("Could not load the audit history entry.", 500);
  if (!job) return jsonError("Website audit not found.", 404);

  if (job.auth_session_id) {
    const { data: cleanupData, error: authCleanupError } = await supabase.functions.invoke("website-audit-auth-session", {
      body: { action: "delete", jobId: id },
    });
    if (authCleanupError || !cleanupData?.ok) return jsonError("Could not remove the encrypted website sign-in details. Audit history was kept.", 500);
  }

  const result = job.result && typeof job.result === "object" ? job.result as { screenshots?: Record<string, string> } : {};
  const paths = [...new Set([
    job.report_path,
    job.live_screenshot_path,
    ...Object.values(result.screenshots || {}),
  ].filter((value): value is string => typeof value === "string" && value.length > 0))];

  if (paths.length) {
    const { error: storageError } = await supabase.storage.from("autonomiq-artifacts").remove(paths);
    if (storageError) return jsonError("Could not remove the stored report and screenshots. Audit history was kept.", 502);
  }
  const { error: deleteError } = await supabase.from("website_audit_jobs")
    .delete().eq("id", id).eq("workspace_id", workspaceId).eq("user_id", user.id);
  if (deleteError) return jsonError("Could not delete this audit history entry.", 500);
  return Response.json({ deleted: true, id }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) return jsonError("Send the audit request as application/json.", 415);
  let body: WebsiteAuditRequestBody | null;
  try {
    const parsed = await readJsonBody(request);
    body = parsed && typeof parsed === "object" ? parsed as WebsiteAuditRequestBody : null;
  } catch (error) {
    const status = Number((error as { status?: number })?.status) || 400;
    return jsonError(status === 413 ? "The audit request is too large." : "The audit request must contain valid JSON.", status);
  }
  const targetUrl = validateUrl(body?.targetUrl);
  if (!targetUrl) return jsonError("Enter a public website URL using HTTPS or HTTP and a standard port.", 400);
  const rawViewport = body?.options?.viewport;
  const width = Number(rawViewport?.width);
  const height = Number(rawViewport?.height);
  const validViewport = Number.isInteger(width) && Number.isInteger(height) && width >= 320 && width <= 2560 && height >= 568 && height <= 1800;
  const viewport = validViewport ? { width, height } : { width: 402, height: 874 };
  const rawProfiles = Array.isArray(body?.options?.viewportProfiles) ? body.options.viewportProfiles.slice(0, 64) : [];
  const viewportProfiles = rawProfiles.flatMap((profile: unknown) => {
    const candidate = profile && typeof profile === "object" ? profile as Record<string, unknown> : {};
    const w = Number(candidate.width), h = Number(candidate.height);
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 320 || w > 2560 || h < 568 || h > 3000) return [];
    return [{
      device: String(candidate.device || "Custom device").slice(0, 60),
      maker: String(candidate.maker || "Generic").slice(0, 30),
      group: String(candidate.group || "Other").slice(0, 30),
      width: w, height: h
    }];
  });
  const requestedMaxPages = Number(body?.options?.maxPages);
  const maxPages = Number.isInteger(requestedMaxPages) && requestedMaxPages >= 1 && requestedMaxPages <= 100 ? requestedMaxPages : 100;
  const options = {
    maxPages,
    mobile: body?.options?.mobile !== false,
    viewport,
    viewportProfiles,
    device: "AUTONOMIQ multi-device matrix",
    interactionMode: "safe"
  };
  const { data, error } = await supabase.from("website_audit_jobs").insert({
    workspace_id: workspaceId,
    user_id: user.id,
    target_url: targetUrl,
    status: "queued",
    progress: 0,
    stage: "queued",
    options,
  }).select("id,target_url,status,progress,stage,options,created_at").single();
  if (error || !data) {
    if (error?.code === "P0001") return jsonError(error.message || "Website audit limit reached. Try again later.", 429);
    console.error("website audit insert failed", error?.code);
    return jsonError("Could not queue the website audit. Check workspace access and try again.", 500);
  }
  // Keep the durable Supabase queue as the source of truth. A dedicated
  // Playwright/Chromium runner claims this job; Edge Functions must not mark an
  // HTTP-only fallback as a completed browser audit.
  return Response.json({
    accepted: true,
    message: "Queued for full Chromium browser testing across up to 100 discoverable same-origin pages, with desktop-first then tablet and mobile evidence.",
    job: data
  }, { status: 202, headers: { "Cache-Control": "no-store" } });
}
