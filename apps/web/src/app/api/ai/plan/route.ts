import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) return jsonError("Describe the automation you want to build.");
  if (prompt.length > 12000) return jsonError("Prompt is too long (maximum 12,000 characters).");
  const { data, error } = await supabase.functions.invoke("ai-workflow-builder", {
    body: { prompt, workspaceId, model: typeof body.model === "string" ? body.model : "auto" }
  });
  if (error) return jsonError(error.message || "AI workflow generation failed", 502);
  if (!data || data.error) return jsonError(data?.error || "AI workflow generation failed", 502);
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
