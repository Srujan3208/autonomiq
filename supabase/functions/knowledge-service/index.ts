import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const cors = { "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "*", "Access-Control-Allow-Headers": "authorization,apikey,content-type", "Access-Control-Allow-Methods": "POST,OPTIONS", Vary: "Origin" };
const out = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { ...cors, "Content-Type": "application/json" } });
const MODEL_ID = "Supabase/gte-small";
const DIMENSIONS = 384;
const embeddingModel = new Supabase.ai.Session("gte-small");

function chunkText(text: string, size = 9000, overlap = 500) {
  const chunks: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + size);
    if (end < text.length) {
      const cut = text.lastIndexOf("\n", end);
      if (cut > i + size * 0.65) end = cut;
    }
    const part = text.slice(i, end).trim();
    if (part) chunks.push(part);
    if (end >= text.length) break;
    i = Math.max(i + 1, end - overlap);
  }
  return chunks;
}
async function embed(text: string): Promise<number[]> {
  const result = await embeddingModel.run(text, { mean_pool: true, normalize: true });
  const vector = Array.from(result as ArrayLike<number>, Number);
  if (vector.length !== DIMENSIONS || vector.some(value => !Number.isFinite(value))) throw new Error("Embedding model returned an unexpected vector shape");
  return vector;
}
async function embedSourceBatch(workspaceId: string, sourceId: string, batchSize: number) {
  const { data: pending, error } = await admin.from("knowledge_chunks").select("id,content,chunk_index,metadata").eq("workspace_id", workspaceId).eq("source_id", sourceId).is("embedding_vector", null).order("chunk_index").limit(batchSize);
  if (error) throw error;
  let embedded = 0;
  for (const chunk of pending || []) {
    const vector = await embed(chunk.content);
    const { error: updateError } = await admin.from("knowledge_chunks").update({
      embedding: vector, embedding_vector: JSON.stringify(vector), embedding_model: MODEL_ID, embedding_dimensions: DIMENSIONS,
      metadata: { ...(chunk.metadata || {}), embedding_model: MODEL_ID, embedding_dimensions: DIMENSIONS, embedding_status: "ready" }
    }).eq("id", chunk.id).eq("workspace_id", workspaceId);
    if (updateError) throw updateError;
    embedded++;
  }
  const { count, error: countError } = await admin.from("knowledge_chunks").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("source_id", sourceId).is("embedding_vector", null);
  if (countError) throw countError;
  const pendingCount = count ?? 0;
  const { data: source } = await admin.from("knowledge_sources").select("metadata").eq("id", sourceId).eq("workspace_id", workspaceId).maybeSingle();
  await admin.from("knowledge_sources").update({ status: pendingCount === 0 ? "ready" : "embedding_pending", error: null, metadata: { ...(source?.metadata || {}), embedding_model: MODEL_ID, embedding_dimensions: DIMENSIONS, embedding_pending: pendingCount } }).eq("id", sourceId).eq("workspace_id", workspaceId);
  return { embedded, pending: pendingCount };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "Method not allowed" }, 405);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return out({ error: "Unauthorized" }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await userClient.auth.getUser(token);
  if (authError || !user) return out({ error: "Unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  const workspaceId = String(body.workspaceId ?? ""), action = String(body.action ?? "ingest");
  if (!workspaceId) return out({ error: "workspaceId required" }, 400);
  const [workspace, membership] = await Promise.all([
    admin.from("workspaces").select("id").eq("id", workspaceId).eq("owner_id", user.id).maybeSingle(),
    admin.from("workspace_members").select("role").eq("workspace_id", workspaceId).eq("user_id", user.id).not("accepted_at", "is", null).limit(1)
  ]);
  if (workspace.error || membership.error) return out({ error: "Could not resolve workspace access" }, 500);
  const role = workspace.data ? "owner" : String(membership.data?.[0]?.role ?? "");
  if (!["owner", "admin", "editor", "viewer"].includes(role)) return out({ error: "Workspace access denied" }, 403);

  if (action === "ingest") {
    if (!["owner", "admin", "editor"].includes(role)) return out({ error: "Editor permission required" }, 403);
    const name = String(body.name ?? "Untitled source").slice(0, 180), content = String(body.content ?? "");
    if (!content.trim() || content.length > 2000000) return out({ error: "Content must be 1..2,000,000 characters" }, 400);
    const parts = chunkText(content);
    const checksum = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content)))).map(x => x.toString(16).padStart(2, "0")).join("");
    const { data: source, error: sourceError } = await admin.from("knowledge_sources").insert({
      workspace_id: workspaceId, created_by: user.id, name, source_type: "text", status: "processing", checksum,
      metadata: { characters: content.length, chunks: parts.length, embedding_model: MODEL_ID, embedding_dimensions: DIMENSIONS }
    }).select("id").single();
    if (sourceError || !source) return out({ error: "Source creation failed", detail: sourceError?.message }, 500);
    const rows = parts.map((part, index) => ({
      workspace_id: workspaceId, source_id: source.id, chunk_index: index, content: part, token_count: Math.ceil(part.length / 4),
      embedding_model: MODEL_ID, embedding_dimensions: DIMENSIONS, metadata: { ingestion_version: 2, embedding_model: MODEL_ID, embedding_dimensions: DIMENSIONS, embedding_status: "pending" }
    }));
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await admin.from("knowledge_chunks").insert(rows.slice(i, i + 100));
      if (error) {
        await admin.from("knowledge_sources").update({ status: "failed", error: { message: error.message } }).eq("id", source.id);
        return out({ error: "Chunk persistence failed", sourceId: source.id }, 500);
      }
    }
    try {
      const progress = await embedSourceBatch(workspaceId, source.id, 20);
      await admin.from("audit_events").insert({ workspace_id: workspaceId, actor_id: user.id, action: "knowledge.ingest", resource_type: "knowledge_source", resource_id: source.id, metadata: { chunks: parts.length, characters: content.length, embedding_model: MODEL_ID, embedded_now: progress.embedded, pending: progress.pending } });
      return out({ ok: true, sourceId: source.id, chunks: parts.length, characters: content.length, embeddingModel: MODEL_ID, dimensions: DIMENSIONS, ...progress });
    } catch (error) {
      await admin.from("knowledge_sources").update({ status: "embedding_pending", error: { message: String(error) } }).eq("id", source.id);
      return out({ ok: false, sourceId: source.id, chunks: parts.length, embeddingModel: MODEL_ID, error: "Text was saved, but embedding generation needs retry", detail: String(error) }, 202);
    }
  }

  if (action === "embed") {
    if (!["owner", "admin", "editor"].includes(role)) return out({ error: "Editor permission required" }, 403);
    const sourceId = String(body.sourceId ?? "");
    if (!sourceId) return out({ error: "sourceId required" }, 400);
    const { data: source, error } = await admin.from("knowledge_sources").select("id").eq("id", sourceId).eq("workspace_id", workspaceId).maybeSingle();
    if (error || !source) return out({ error: "Knowledge source not found" }, 404);
    try {
      const progress = await embedSourceBatch(workspaceId, sourceId, Math.max(1, Math.min(20, Number(body.batchSize) || 20)));
      return out({ ok: true, sourceId, embeddingModel: MODEL_ID, dimensions: DIMENSIONS, ...progress });
    } catch (error) {
      return out({ error: "Embedding batch failed; unprocessed chunks remain resumable", detail: String(error) }, 503);
    }
  }

  if (action === "search") {
    const query = String(body.query ?? "").trim();
    if (!query || query.length > 1000) return out({ error: "query required (max 1000 chars)" }, 400);
    const limit = Math.min(20, Math.max(1, Number(body.limit) || 10));
    const vector = await embed(query);
    const [semantic, keyword] = await Promise.all([
      admin.rpc("match_knowledge_chunks", { p_workspace_id: workspaceId, p_query_embedding: JSON.stringify(vector), p_match_threshold: 0.2, p_match_count: limit }),
      (async () => {
        const terms = query.split(/\s+/).filter(x => x.length > 1).slice(0, 4);
        let request = admin.from("knowledge_chunks").select("id,source_id,chunk_index,content,metadata").eq("workspace_id", workspaceId).limit(limit);
        for (const term of terms) request = request.ilike("content", "%" + term.replace(/[%_\\]/g, "\\$&") + "%");
        return await request;
      })()
    ]);
    if (semantic.error && keyword.error) return out({ error: "Knowledge retrieval failed" }, 500);
    const merged = new Map<string, any>();
    for (const row of semantic.data || []) merged.set(row.id, { ...row, semantic_score: row.similarity, keyword_match: false });
    for (const row of keyword.data || []) {
      const previous = merged.get(row.id);
      merged.set(row.id, { ...row, ...(previous || {}), keyword_match: true });
    }
    const results = [...merged.values()].map(row => ({ ...row, score: Number((0.75 * Number(row.semantic_score || 0) + (row.keyword_match ? 0.25 : 0)).toFixed(4)) })).sort((a, b) => b.score - a.score).slice(0, limit);
    return out({ ok: true, results, mode: "hybrid", embeddingModel: MODEL_ID, dimensions: DIMENSIONS, semanticAvailable: !semantic.error });
  }
  return out({ error: "Unsupported action" }, 400);
});