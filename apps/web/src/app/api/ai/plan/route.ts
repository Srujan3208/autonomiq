import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) return jsonError("Describe the automation you want to build.");
  if (prompt.length > 12000) return jsonError("Prompt is too long (maximum 12,000 characters).");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionError || !accessToken) return jsonError("Your session expired. Sign in again and retry.", 401);
  let response: Response;
  try {
    response = await fetch(`${(process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "")}/functions/v1/ai-workflow-builder`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, apikey: (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, workspaceId, conversationId: typeof body?.conversationId === "string" ? body.conversationId : null }),
      cache: "no-store",
      signal: AbortSignal.timeout(12000)
    });
  } catch {
    return Response.json({ error: { code: "AI_BUILDER_NETWORK_ERROR", message: "Could not queue your request. Check your connection and retry." } }, { status: 504 });
  }
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    type?: string;
    text?: string;
    provider?: string | null;
    model?: string | null;
    job?: { id?: string; [key: string]: unknown };
    error?: { code?: string; message?: string };
  };
  if (!response.ok || !data?.ok) {
    const detail = data?.error;
    const message = typeof detail === "string" ? detail : detail?.message || "AI workflow request could not be queued.";
    return Response.json({ error: { code: detail?.code || "AI_WORKFLOW_QUEUE_FAILED", message } }, { status: response.status || 502 });
  }
  if (data.type === "assistant_answer" && typeof data.text === "string") {
    return Response.json({ type: "assistant_answer", text: data.text, provider: data.provider ?? null, model: data.model ?? null }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
  if (!data?.job?.id) return Response.json({ error: { code: "AI_WORKFLOW_QUEUE_FAILED", message: "AI workflow request could not be queued." } }, { status: 502 });
  return Response.json({ accepted: true, jobId: data.job.id, job: data.job }, { status: 202, headers: { "Cache-Control": "no-store" } });
}
