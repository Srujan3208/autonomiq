import type { SupabaseClient, User } from "@supabase/supabase-js";

const starterDefinition = {
  nodes: [
    { id: "demo-trigger", type: "workflow", position: { x: 430, y: 40 }, data: { title: "Incoming lead", subtitle: "Demo input event", category: "TRIGGER", icon: "trigger", accent: "mint" } },
    { id: "demo-enrich", type: "workflow", position: { x: 180, y: 220 }, data: { title: "Enrich customer", subtitle: "Normalize customer data", category: "DATA", icon: "transform", accent: "cyan", config: { mapping: { customer: "$.customer", email: "$.email", segment: "Enterprise" } } } },
    { id: "demo-priority", type: "workflow", position: { x: 680, y: 220 }, data: { title: "Assign priority", subtitle: "Score incoming request", category: "DATA", icon: "transform", accent: "violet", config: { mapping: { priority: "high", source: "website", sla_hours: 4 } } } },
    { id: "demo-merge", type: "workflow", position: { x: 430, y: 430 }, data: { title: "Create lead record", subtitle: "Combine parallel results", category: "DATA", icon: "transform", accent: "blue", config: { mapping: { customer: "$.demo-enrich.customer", email: "$.demo-enrich.email", segment: "$.demo-enrich.segment", priority: "$.demo-priority.priority", source: "$.demo-priority.source", sla_hours: "$.demo-priority.sla_hours", pipeline: "AUTONOMIQ live demo" } } } }
  ],
  edges: [
    { id: "demo-e1", source: "demo-trigger", target: "demo-enrich", animated: true },
    { id: "demo-e2", source: "demo-trigger", target: "demo-priority", animated: true },
    { id: "demo-e3", source: "demo-enrich", target: "demo-merge", animated: true },
    { id: "demo-e4", source: "demo-priority", target: "demo-merge", animated: true }
  ]
};

export async function ensureDefaultWorkspace(supabase: SupabaseClient, user: User) {
  const { data: existing, error: lookupError } = await supabase
    .from("workspaces")
    .select("id")
    .eq("owner_id", user.id)
    .limit(1)
    .maybeSingle();

  if (lookupError) throw lookupError;
  if (existing) return existing.id;

  const metadataName = typeof user.user_metadata?.display_name === "string"
    ? user.user_metadata.display_name.trim()
    : "";
  const emailName = user.email?.split("@")[0] ?? "My";
  const displayName = (metadataName || emailName || "My").slice(0, 48);
  const baseSlug = displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace";
  const slug = `${baseSlug}-${user.id.slice(0, 8)}`;

  const { data, error } = await supabase
    .from("workspaces")
    .insert({ name: `${displayName}'s Workspace`, slug, owner_id: user.id })
    .select("id")
    .single();

  if (error) throw error;
  const { error: starterError } = await supabase.rpc("save_workflow", {
    p_workflow_id: null,
    p_workspace_id: data.id,
    p_name: "Client Demo — Parallel Lead Automation",
    p_description: "A ready-to-run example showing parallel workflow branches and merged outputs.",
    p_status: "active",
    p_definition: starterDefinition,
    p_change_note: "Default client demo workflow"
  });
  if (starterError) console.warn("Starter workflow creation deferred:", starterError.message);
  return data.id;
}
