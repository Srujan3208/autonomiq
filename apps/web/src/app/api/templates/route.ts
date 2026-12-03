import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

type StarterTemplate = {
  id: string; name: string; category: string; description: string; tags: string[];
  definition: { nodes: Record<string, unknown>[]; edges: Record<string, unknown>[] };
};
const node = (id: string, title: string, category: string, subtitle: string, config: Record<string, unknown>, x: number, icon: string) => ({
  id, type: "workflow", position: { x, y: 180 },
  data: { title, subtitle, category, categoryLabel: category.toUpperCase(), icon, accent: "cyan", config }
});
const catalog: StarterTemplate[] = [
  { id: "data-cleanup", name: "Data cleanup pipeline", category: "AI & data", description: "Start with an event, normalize incoming data and remove duplicate records.", tags: ["transform", "data"], definition: { nodes: [
    node("trigger-1", "Incoming event", "trigger", "Start with a manual or scheduled event", {}, 80, "trigger"),
    node("transform-1", "Normalize records", "transform", "Map and deduplicate incoming data", { operation: "unique", direction: "asc" }, 380, "transform")
  ], edges: [{ id: "e1", source: "trigger-1", target: "transform-1", animated: true }] } },
  { id: "conditional-review", name: "Conditional review", category: "Support", description: "Evaluate a value and route the workflow through a condition before continuing.", tags: ["condition", "approval"], definition: { nodes: [
    node("trigger-1", "New request", "trigger", "Receive a request", {}, 40, "trigger"),
    node("condition-1", "Check request", "condition", "Evaluate the request value", { path: "approved", operator: "equals", value: true }, 340, "condition"),
    node("transform-1", "Prepare result", "transform", "Shape the approved result", { operation: "map", mapping: {} }, 640, "transform")
  ], edges: [{ id: "e1", source: "trigger-1", target: "condition-1" }, { id: "e2", source: "condition-1", target: "transform-1" }] } },
  { id: "delayed-follow-up", name: "Delayed follow-up", category: "Marketing", description: "Pause a workflow for a configured duration before its next step.", tags: ["wait", "scheduling"], definition: { nodes: [
    node("trigger-1", "Start workflow", "trigger", "Begin the follow-up sequence", {}, 80, "trigger"),
    node("wait-1", "Wait before follow-up", "wait", "Configure the delay before activation", { seconds: 3600 }, 380, "wait"),
    node("transform-1", "Prepare follow-up", "transform", "Prepare the follow-up payload", { operation: "map", mapping: {} }, 680, "transform")
  ], edges: [{ id: "e1", source: "trigger-1", target: "wait-1" }, { id: "e2", source: "wait-1", target: "transform-1" }] } },
  { id: "document-starter", name: "Document generation starter", category: "Finance", description: "Create a draft document from structured workflow data. Configure the format and content before running.", tags: ["document", "pdf", "docx"], definition: { nodes: [
    node("trigger-1", "Start document job", "trigger", "Provide the source data", {}, 80, "trigger"),
    node("document-1", "Generate report", "document", "Configure report content and format", { format: "pdf", title: "AUTONOMIQ report", content: "Add your report content here.", fileName: "autonomiq-report.pdf" }, 400, "document")
  ], edges: [{ id: "e1", source: "trigger-1", target: "document-1" }] } }
];

export async function GET() {
  const { user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  return Response.json({ templates: catalog.map(({ definition, ...item }) => ({ ...item, nodeCount: definition.nodes.length })) }, {
    headers: { "Cache-Control": "no-store" }
  });
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.templateId !== "string") return jsonError("templateId is required");
  const template = catalog.find((item) => item.id === body.templateId);
  if (!template) return jsonError("Template not found", 404);
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : template.name;
  const { data, error } = await supabase.rpc("save_workflow", {
    p_workflow_id: null, p_workspace_id: workspaceId, p_name: name,
    p_description: template.description, p_status: "draft", p_definition: template.definition,
    p_change_note: "Created from template: " + template.name
  });
  if (error) return jsonError("Could not create workflow from template", 400);
  return Response.json({ workflow: data, template: { id: template.id, name: template.name }, requiresConfiguration: true }, { status: 201 });
}
