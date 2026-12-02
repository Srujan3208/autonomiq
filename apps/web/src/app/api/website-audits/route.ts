import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const dynamic = "force-dynamic";

function validateUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname) return null;
    if (url.username || url.password || (url.port && !["80", "443"].includes(url.port))) return null;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
        host.endsWith(".internal") || host.endsWith(".test") || host.endsWith(".invalid") ||
        host === "169.254.169.254" || host === "metadata.google.internal") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (id) {
    const { data, error } = await supabase.from("website_audit_jobs")
      .select("id,target_url,status,progress,stage,options,result,error,report_path,report_file_name,created_at,updated_at,started_at,finished_at")
      .eq("id", id).eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
    if (error) return jsonError("Could not load this website audit.", 500);
    if (!data) return jsonError("Website audit not found.", 404);
    return Response.json({ job: data }, { headers: { "Cache-Control": "no-store" } });
  }
  const { data, error } = await supabase.from("website_audit_jobs")
    .select("id,target_url,status,progress,stage,result,error,report_path,report_file_name,created_at,updated_at,finished_at")
    .eq("workspace_id", workspaceId).eq("user_id", user.id)
    .order("created_at", { ascending: false }).limit(25);
  if (error) return jsonError("Could not load website audit history.", 500);
  return Response.json({ jobs: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  const targetUrl = validateUrl(body?.targetUrl);
  if (!targetUrl) return jsonError("Enter a public website URL using HTTPS or HTTP and a standard port.", 400);
  const rawPages = Number(body?.options?.maxPages ?? 8);
  const maxPages = Number.isFinite(rawPages) ? Math.max(1, Math.min(12, Math.floor(rawPages))) : 8;
  const rawViewport = body?.options?.viewport;
  const width = Number(rawViewport?.width);
  const height = Number(rawViewport?.height);
  const validViewport = Number.isInteger(width) && Number.isInteger(height) && width >= 320 && width <= 1920 && height >= 568 && height <= 1200;
  const allowedDevices = new Set(["iPhone 15", "Pixel 8", "Galaxy S24", "iPad", "Laptop", "Desktop"]);
  const device = typeof body?.options?.device === "string" && allowedDevices.has(body.options.device) ? body.options.device : "iPhone 15";
  const viewport = validViewport ? { width, height } : { width: 393, height: 852 };
  const options = { maxPages, mobile: body?.options?.mobile !== false, viewport, device };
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
  // Dispatch into Supabase Edge Functions. The durable database queue remains the
  // source of truth; a missed dispatch is recovered by the Supabase cron poller.
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  const apiKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  if (accessToken && apiKey && supabaseUrl) {
    const dispatch = await fetch(`${supabaseUrl}/functions/v1/website-audit-worker`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, apikey: apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: data.id }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!dispatch?.ok) console.warn("website audit immediate dispatch deferred; Supabase queue will retry", dispatch?.status);
  }
  return Response.json({ accepted: true, job: data }, { status: 202, headers: { "Cache-Control": "no-store" } });
}
