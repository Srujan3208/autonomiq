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
    response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/ai-workflow-builder`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${accessToken}`, "apikey": process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, workspaceId }),
      cache: "no-store",
      signal: AbortSignal.timeout(60000)
    });
  } catch (cause) {
    const message = cause instanceof Error && cause.name === "TimeoutError"
      ? "AI planning took too long. Retry once; provider failover is enabled."
      : "Could not reach the AI workflow service. Check your connection and retry.";
    return Response.json({ error: { code: "AI_BUILDER_NETWORK_ERROR", message } }, { status: 504, headers: { "Cache-Control": "no-store" } });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.ok) {
    const detail = data?.error;
    const message = typeof detail === "string" ? detail : detail?.message || "AI workflow generation failed.";
    return Response.json({ error: { code: detail?.code || data?.code || "AI_WORKFLOW_GENERATION_FAILED", message, attempts: detail?.attempts || [] } }, { status: response.status, headers: { "Cache-Control": "no-store" } });
  }
  if (data.setupRequired) {
    const requirements = Array.isArray(data.requirements) ? data.requirements : [];
    return Response.json({
      plan: {
        title: "Connection required",
        summary: data.message || "Connect the required service before this workflow can run.",
        steps: [],
        integrations: requirements.map((item: { provider?: string; reason?: string; action?: string }) => ({
          name: String(item.provider || "Required service"),
          reason: String(item.reason || item.action || "Connection required"),
          connected: false
        })),
        questions: Array.isArray(data.questions) ? data.questions : [],
        status: "setup_required"
      },
      setupRequired: true,
      requirements
    }, { headers: { "Cache-Control": "no-store" } });
  }
  const draft = data.draft ?? data.workflowDraft ?? data;
  const graph = draft.proposed_definition ?? draft.definition ?? draft.workflow ?? data.workflow ?? {};
  const nodes = Array.isArray(graph.nodes) ? graph.nodes as Array<{id?:string;name?:string;label?:string;type?:string;description?:string;kind?:string;data?:{title?:string;subtitle?:string;category?:string}}> : [];
  const edges = Array.isArray(graph.edges) ? graph.edges : [];
  const steps = nodes.map((node, index: number) => ({
    id: String(node.id ?? index),
    title: String(node.data?.title ?? node.name ?? node.label ?? node.type ?? `Step ${index + 1}`),
    description: String(node.data?.subtitle ?? node.description ?? node.type ?? "Workflow action"),
    kind: String(node.data?.category ?? node.type ?? node.kind ?? "action")
  }));
  const plan = {
    title: draft.name ?? data.name ?? "AI generated workflow",
    summary: draft.description ?? data.summary ?? "Review the generated workflow structure and save it as a draft when ready.",
    steps,
    integrations: Array.isArray(data.integrations) ? data.integrations : [],
    workflow: { nodes, edges },
    draftId: data.draftId ?? draft.id ?? data.id,
    status: "draft"
  };
  return Response.json({ plan, draftId: plan.draftId, editable: true }, { headers: { "Cache-Control": "no-store" } });
}
