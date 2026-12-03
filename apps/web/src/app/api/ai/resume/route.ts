import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (typeof body?.jobId !== "string" || typeof body?.answer !== "string") return jsonError("jobId and clarification answer are required.");
  const answer = body.answer.trim();
  if (!answer || answer.length > 8000) return jsonError("Clarification answer must contain 1–8,000 characters.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionError || !accessToken) return jsonError("Your session expired. Sign in again.", 401);
  const response = await fetch(`${(process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "")}/functions/v1/ai-workflow-builder`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, apikey: (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""), "Content-Type": "application/json" },
    body: JSON.stringify({ workspaceId, resumeJobId: body.jobId, answer }),
    cache: "no-store",
    signal: AbortSignal.timeout(12000)
  }).catch(() => null);
  if (!response) return Response.json({ error: { code: "RESUME_NETWORK_ERROR", message: "Could not reach the AI Builder. Your original request is still saved." } }, { status: 504 });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.ok || !data?.job?.id) {
    const detail = data?.error;
    return Response.json({ error: { code: detail?.code || "RESUME_FAILED", message: detail?.message || "Could not resume this request." } }, { status: response.status || 502 });
  }
  return Response.json({ accepted: true, resumed: true, jobId: data.job.id, job: data.job }, { status: 202, headers: { "Cache-Control": "no-store" } });
}
