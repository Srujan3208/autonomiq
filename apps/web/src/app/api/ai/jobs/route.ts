import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const jobId = new URL(request.url).searchParams.get("jobId");
  if (!jobId) return jsonError("jobId is required", 400);
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionError || !accessToken) return jsonError("Your session expired. Sign in again.", 401);
  const response = await fetch(`${(process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "")}/functions/v1/ai-workflow-job-status`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, apikey: (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""), "Content-Type": "application/json" },
    body: JSON.stringify({ jobId, workspaceId }),
    cache: "no-store",
    signal: AbortSignal.timeout(12000)
  }).catch(() => null);
  if (!response) return Response.json({ error: { code: "JOB_STATUS_UNAVAILABLE", message: "Could not reach the AI Builder job service." } }, { status: 504 });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return Response.json({ error: data.error || { code: "JOB_STATUS_FAILED", message: "Could not retrieve job status." } }, { status: response.status });
  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
}
