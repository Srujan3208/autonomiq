import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const MAX_PARALLEL_NODES = 5;

type GraphNode = { id: string | number; type?: string; data?: Record<string, any>; position?: { x?: number; y?: number } };
type GraphEdge = { source: string | number; target: string | number; sourceHandle?: string | null };
type StepState = { status: string; output: any; error?: any };

function topologicalLevels(nodes: GraphNode[], edges: GraphEdge[]) {
  const ids = new Set(nodes.map(n => String(n.id)));
  const indegree = new Map([...ids].map(id => [id, 0]));
  const outgoing = new Map([...ids].map(id => [id, [] as string[]]));
  const incoming = new Map([...ids].map(id => [id, [] as GraphEdge[]]));
  for (const edge of edges) {
    const source = String(edge.source), target = String(edge.target);
    if (!ids.has(source) || !ids.has(target) || source === target) throw new Error("Workflow contains an invalid connection");
    outgoing.get(source)!.push(target);
    incoming.get(target)!.push(edge);
    indegree.set(target, indegree.get(target)! + 1);
  }
  const levels: GraphNode[][] = [];
  let ready = nodes.filter(n => indegree.get(String(n.id)) === 0);
  let visited = 0;
  while (ready.length) {
    ready.sort((a, b) => Number(a.position?.y ?? 0) - Number(b.position?.y ?? 0) || Number(a.position?.x ?? 0) - Number(b.position?.x ?? 0) || String(a.id).localeCompare(String(b.id)));
    const current = ready;
    levels.push(current);
    visited += current.length;
    const next: GraphNode[] = [];
    for (const node of current) for (const id of outgoing.get(String(node.id))!) {
      const degree = indegree.get(id)! - 1;
      indegree.set(id, degree);
      if (degree === 0) next.push(nodes.find(n => String(n.id) === id)!);
    }
    ready = next;
  }
  if (visited !== nodes.length) throw new Error("Workflow graph contains a cycle");
  return { levels, incoming };
}

function conditionValue(output: any): boolean | undefined {
  return typeof output?.condition === "boolean" ? output.condition : undefined;
}
function edgeAllowed(edge: GraphEdge, source: StepState): boolean {
  if (source.status === "skipped") return false;
  const branch = conditionValue(source.output);
  const handle = String(edge.sourceHandle ?? "").toLowerCase();
  if (branch === undefined || !handle) return true;
  if (["true", "yes", "passed", "success"].includes(handle)) return branch;
  if (["false", "no", "failed", "failure"].includes(handle)) return !branch;
  return true;
}
function nodeType(node: GraphNode) {
  return String(node.data?.icon || node.data?.category || node.type || "").toLowerCase();
}
async function runAgent(node: GraphNode, input: any, workspaceId: string, runId: string) {
  const agentId = node.data?.agentId || node.data?.config?.agentId;
  if (!agentId) throw new Error("AI Agent node requires a configured agent");
  const { data: agent, error: agentError } = await admin.from("agents").select("*").eq("id", agentId).eq("workspace_id", workspaceId).eq("is_active", true).single();
  if (agentError || !agent) throw new Error("Configured agent is unavailable");
  const { data: provider, error: providerError } = await admin.from("model_providers").select("*").eq("workspace_id", workspaceId).eq("provider", agent.model_provider).eq("enabled", true).single();
  if (providerError || !provider?.credential_secret_id) throw new Error("Configure an API key for this model provider first");
  const { data: key, error: keyError } = await admin.rpc("read_vault_secret", { p_secret_id: provider.credential_secret_id });
  if (keyError || !key) throw new Error("Provider credential could not be read from Vault");
  const base = (provider.base_url || "https://api.openai.com/v1").replace(/\/$/, "");
  const response = await fetch(base + "/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: agent.model_name || provider.default_model, messages: [{ role: "system", content: agent.system_prompt || "You are an automation agent. Return concise results." }, { role: "user", content: JSON.stringify(input) }], temperature: Number(agent.configuration?.temperature ?? 0.2), max_tokens: Math.min(4000, Number(agent.configuration?.maxTokens ?? 1200)) }),
    signal: AbortSignal.timeout(45000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Provider HTTP ${response.status}: ${JSON.stringify(result).slice(0, 300)}`);
  const usage = result.usage || {};
  const { error: usageError } = await admin.from("usage_events").insert({ workspace_id: workspaceId, run_id: runId, agent_id: agent.id, provider: provider.provider, model: agent.model_name || provider.default_model, event_type: "llm_completion", quantity: 1, unit: "request", input_tokens: usage.prompt_tokens ?? null, output_tokens: usage.completion_tokens ?? null, metadata: { total_tokens: usage.total_tokens ?? null } });
  if (usageError) console.error("Usage event insert failed", usageError.message);
  return { text: result.choices?.[0]?.message?.content ?? "", usage };
}
async function executeNode(node: GraphNode, input: any, workspaceId: string, runId: string) {
  const type = nodeType(node), cfg = node.data?.config || {};
  if (type.includes("agent") || type.includes("ai")) return await runAgent(node, input, workspaceId, runId);
  if (type.includes("condition")) {
    const actual = String(cfg.path || "value").split(".").reduce((v: any, k: string) => v?.[k], input);
    const expected = cfg.value, op = cfg.operator || "equals";
    const pass = op === "not_equals" ? actual !== expected : op === "contains" ? String(actual ?? "").includes(String(expected ?? "")) : op === "greater_than" ? Number(actual) > Number(expected) : op === "less_than" ? Number(actual) < Number(expected) : actual === expected;
    return { ...(input && typeof input === "object" ? input : { value: input }), condition: pass };
  }
  if (type.includes("transform") || type.includes("database")) {
    const mapping = cfg.mapping && typeof cfg.mapping === "object" ? cfg.mapping : {};
    const output: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(mapping)) output[key] = typeof value === "string" && value.startsWith("$.") ? value.slice(2).split(".").reduce((v: any, k: string) => v?.[k], input) : value;
    return Object.keys(output).length ? output : input;
  }
  if (type.includes("http") || type.includes("integration") || type.includes("code")) throw new Error("HTTP and arbitrary code nodes remain disabled until connector allowlists and sandboxing are configured");
  return input;
}

async function persistSkipped(runId: string, node: GraphNode, attempt: number) {
  const { error } = await admin.from("workflow_run_steps").upsert({
    run_id: runId, node_id: String(node.id), node_type: String(node.data?.category || node.type || "node"),
    status: "skipped", input: null, output: null, error: null, attempt, finished_at: new Date().toISOString()
  }, { onConflict: "run_id,node_id" });
  if (error) throw error;
}
async function executeAndCheckpoint(runId: string, node: GraphNode, input: any, workspaceId: string, attempt: number) {
  const nodeId = String(node.id);
  const { data: step, error: startError } = await admin.from("workflow_run_steps").upsert({
    run_id: runId, node_id: nodeId, node_type: String(node.data?.category || node.type || "node"),
    status: "running", input, output: null, error: null, attempt, started_at: new Date().toISOString(), finished_at: null
  }, { onConflict: "run_id,node_id" }).select("id").single();
  if (startError || !step) throw startError || new Error("Could not create execution checkpoint");
  try {
    const output = await executeNode(node, input, workspaceId, runId);
    const { error } = await admin.from("workflow_run_steps").update({ status: "succeeded", output, error: null, finished_at: new Date().toISOString() }).eq("id", step.id);
    if (error) throw error;
    return output;
  } catch (error) {
    await admin.from("workflow_run_steps").update({ status: "failed", error: { message: String(error) }, finished_at: new Date().toISOString() }).eq("id", step.id);
    throw error;
  }
}

async function processRun(job: any, workerId: string, workspaceIds: string[]) {
  const { data: run, error: runError } = await admin.from("workflow_runs").select("*").eq("id", job.run_id).single();
  if (runError || !run) throw new Error("Execution record not found");
  if (!workspaceIds.includes(run.workspace_id) || run.workspace_id !== job.workspace_id) throw new Error("Workspace access denied for this execution");
  const { data: version, error: versionError } = await admin.from("workflow_versions").select("definition").eq("workflow_id", run.workflow_id).eq("version", run.workflow_version).single();
  if (versionError || !version) throw new Error("Pinned workflow version not found");
  const definition = version.definition || {};
  const nodes: GraphNode[] = Array.isArray(definition.nodes) ? definition.nodes : [];
  const edges: GraphEdge[] = Array.isArray(definition.edges) ? definition.edges : [];
  if (!nodes.length) throw new Error("Workflow has no nodes");
  const { levels, incoming } = topologicalLevels(nodes, edges);
  const { data: priorSteps, error: checkpointError } = await admin.from("workflow_run_steps").select("node_id,status,output,error,attempt").eq("run_id", run.id);
  if (checkpointError) throw checkpointError;
  const states = new Map<string, StepState>();
  for (const step of priorSteps || []) {
    if (["succeeded", "skipped"].includes(step.status)) states.set(String(step.node_id), { status: step.status, output: step.output, error: step.error });
  }
  const attempt = Number(run.attempt || 0) + 1;
  const { error: runUpdateError } = await admin.from("workflow_runs").update({ status: "running", started_at: run.started_at || new Date().toISOString(), attempt, error: null, finished_at: null }).eq("id", run.id);
  if (runUpdateError) throw runUpdateError;

  for (const level of levels) {
    const pending = level.filter(node => !states.has(String(node.id)));
    const runnable: Array<{ node: GraphNode; input: any }> = [];
    const skipped: GraphNode[] = [];
    for (const node of pending) {
      const nodeEdges = incoming.get(String(node.id)) || [];
      if (nodeEdges.some(edge => !states.has(String(edge.source)))) continue;
      if (!nodeEdges.length) { runnable.push({ node, input: run.input || {} }); continue; }
      const eligible = nodeEdges.filter(edge => edgeAllowed(edge, states.get(String(edge.source))!));
      if (!eligible.length) { skipped.push(node); continue; }
      const inputs = eligible.map(edge => ({ source: String(edge.source), output: states.get(String(edge.source))!.output }));
      const input = inputs.length === 1 ? (inputs[0].output ?? {}) : Object.fromEntries(inputs.map(item => [item.source, item.output]));
      runnable.push({ node, input });
    }
    for (const node of skipped) {
      await persistSkipped(run.id, node, attempt);
      states.set(String(node.id), { status: "skipped", output: null });
    }
    for (let i = 0; i < runnable.length; i += MAX_PARALLEL_NODES) {
      const batch = runnable.slice(i, i + MAX_PARALLEL_NODES);
      const results = await Promise.allSettled(batch.map(({ node, input }) => executeAndCheckpoint(run.id, node, input, run.workspace_id, attempt)));
      let failure: any = null;
      results.forEach((result, index) => {
        const node = batch[index].node, id = String(node.id);
        if (result.status === "fulfilled") states.set(id, { status: "succeeded", output: result.value });
        else { states.set(id, { status: "failed", output: null, error: String(result.reason) }); failure ||= result.reason; }
      });
      if (failure) throw failure;
    }
  }
  const incomplete = nodes.filter(node => !states.has(String(node.id)));
  if (incomplete.length) throw new Error("Workflow graph contains unresolved dependencies: " + incomplete.map(n => String(n.id)).join(", "));
  const leafIds = new Set(edges.map(edge => String(edge.source)));
  const outputs = nodes.filter(node => !leafIds.has(String(node.id)) && states.get(String(node.id))?.status === "succeeded")
    .map(node => ({ nodeId: String(node.id), output: states.get(String(node.id))!.output }));
  const finalOutput = outputs.length === 1 ? outputs[0].output : { outputs };
  const { error: finishError } = await admin.from("workflow_runs").update({ status: "succeeded", output: finalOutput, error: null, finished_at: new Date().toISOString() }).eq("id", run.id);
  if (finishError) throw finishError;
  const { error: usageError } = await admin.from("usage_events").insert({ workspace_id: run.workspace_id, user_id: run.requested_by, run_id: run.id, event_type: "workflow_execution", quantity: 1, unit: "run", metadata: { completed_steps: [...states.values()].filter(s => s.status === "succeeded").length, skipped_steps: [...states.values()].filter(s => s.status === "skipped").length, worker_id: workerId } });
  if (usageError) console.error("Workflow usage event insert failed", usageError.message);
  return { runId: run.id, status: "succeeded", completedSteps: [...states.values()].filter(s => s.status === "succeeded").length, skippedSteps: [...states.values()].filter(s => s.status === "skipped").length };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!bearer) return json({ error: "Unauthorized" }, 401);
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return json({ error: "Unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  const limit = Math.max(1, Math.min(5, Number(body.limit || 1)));
  const [owned, memberships] = await Promise.all([
    admin.from("workspaces").select("id").eq("owner_id", user.id),
    admin.from("workspace_members").select("workspace_id").eq("user_id", user.id).not("accepted_at", "is", null)
  ]);
  if (owned.error || memberships.error) return json({ error: "Could not resolve workspace access" }, 500);
  const workspaceIds = [...new Set([...(owned.data || []).map((x: any) => x.id), ...(memberships.data || []).map((x: any) => x.workspace_id)])];
  if (!workspaceIds.length) return json({ processed: 0, results: [] });
  const workerId = crypto.randomUUID();
  const { data: jobs, error: claimError } = await admin.rpc("claim_workflow_jobs_scoped", { p_worker_id: workerId, p_limit: limit, p_workspace_ids: workspaceIds });
  if (claimError) return json({ error: "Could not claim workspace jobs" }, 500);
  const results: any[] = [];
  for (const job of jobs || []) {
    try {
      const result = await processRun(job, workerId, workspaceIds);
      const { error } = await admin.rpc("complete_workflow_job", { p_job_id: job.id, p_success: true });
      if (error) throw error;
      results.push(result);
    } catch (error) {
      const message = String(error);
      const retry = Number(job.attempts) < Number(job.max_attempts);
      await admin.from("workflow_runs").update({ status: retry ? "queued" : "failed", error: { message, retryable: retry, attempt: job.attempts, maxAttempts: job.max_attempts }, finished_at: retry ? null : new Date().toISOString() }).eq("id", job.run_id);
      const { error: completionError } = await admin.rpc("complete_workflow_job", { p_job_id: job.id, p_success: false, p_error: { message }, p_retry_seconds: Math.min(900, 15 * Math.max(1, Number(job.attempts) || 1)) });
      if (completionError) console.error("Could not complete failed workflow job", completionError.message);
      results.push({ runId: job.run_id, status: retry ? "retry_queued" : "failed", error: message });
    }
  }
  return json({ processed: results.length, results });
});