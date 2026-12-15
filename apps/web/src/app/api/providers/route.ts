import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

type ProviderError = { provider?: string; model?: string; code?: string; status?: number; message?: string };
type ProviderRow = {
  id: string;
  provider: string;
  display_name: string;
  enabled: boolean;
  default_model: string | null;
  credential_secret_id: string | null;
  configuration: Record<string, unknown> | null;
  updated_at: string;
};
type HealthRow = {
  provider_id: string;
  status: string;
  consecutive_failures: number;
  last_error_code: string | null;
  last_latency_ms: number | null;
  last_checked_at: string | null;
  cooldown_until: string | null;
};
type RoutingEvent = { created_at: string; outcome: string; metadata: { errors?: ProviderError[] } | null };

function classifyIssue(error: ProviderError, occurredAt: string) {
  const status = Number(error.status || 0);
  const message = String(error.message || "").slice(0, 220);
  const lower = message.toLowerCase();
  const model = String(error.model || "No model identifier returned");
  if (error.code === "CREDENTIAL_UNAVAILABLE" || error.code === "PROVIDER_INCOMPLETE") return { model, code: "CREDENTIAL_MISSING", status: status || undefined, message: "AUTONOMIQ could not read the saved credential from Supabase Vault.", action: "Add or replace this provider's API key.", severity: "error" as const, nextStep: "credential" as const, occurredAt };
  if (status === 401 || status === 403 || error.code === "PROVIDER_AUTH_FAILED") return { model, code: "INVALID_CREDENTIAL", status: status || undefined, message: "The provider rejected the saved credential.", action: "Create a new API key in the provider dashboard, then replace the saved key.", severity: "error" as const, nextStep: "credential" as const, occurredAt };
  if (status === 402 || /insufficient.*credit|available credits|add credits|payment required/.test(lower)) return { model, code: "CREDITS_REQUIRED", status: status || undefined, message, action: "Add provider credits or reduce the request's maximum output tokens and prompt size. The API key does not need replacing.", severity: "warning" as const, nextStep: "billing" as const, occurredAt };
  if (status === 429 && /quota|billing|exceeded your current quota/.test(lower)) return { model, code: "QUOTA_EXCEEDED", status, message: "The provider's quota has been reached.", action: "Wait for the quota reset or increase the provider's quota/billing limit. Replacing the API key alone will not fix this.", severity: "warning" as const, nextStep: "quota" as const, occurredAt };
  if (status === 429 || error.code === "RATE_LIMITED" || (status === 413 && /token|rate|quota/i.test(lower))) return { model, code: "RATE_LIMITED", status: status || undefined, message: "The provider is rate-limiting this model or account.", action: "Wait for the limit window, reduce request frequency/output tokens, or use another compatible provider.", severity: "warning" as const, nextStep: "quota" as const, occurredAt };
  if (status === 404 || /model.*not found|unknown model|does not exist/.test(lower)) return { model, code: "MODEL_UNAVAILABLE", status: status || undefined, message: "The selected model is not available on this provider.", action: "Choose a model listed in the provider's current catalogue and sync models again.", severity: "warning" as const, nextStep: "model" as const, occurredAt };
  if (status === 503 || /maintenance_mode|temporarily unavailable|maintenance/.test(lower)) return { model, code: "PROVIDER_MAINTENANCE", status: status || undefined, message: "The provider is temporarily unavailable or under maintenance.", action: "No credential change is required. Route to another compatible provider and retry later.", severity: "warning" as const, nextStep: "retry" as const, occurredAt };
  if (status === 408 || /abort|timed? ?out|signal has been aborted|network/.test(lower) || error.code === "PROVIDER_NETWORK_ERROR") return { model, code: "PROVIDER_TIMEOUT", status: status || undefined, message: "The inference request timed out or the provider could not be reached.", action: "No API-key change is indicated. Retry or route to another healthy provider.", severity: "warning" as const, nextStep: "retry" as const, occurredAt };
  return { model, code: error.code || "PROVIDER_ERROR", status: status || undefined, message: message || "Provider request failed.", action: "Inspect provider status and retry. Only replace the key if the provider reports an authentication error.", severity: "warning" as const, nextStep: "retry" as const, occurredAt };
}

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const [providerResult, healthResult, eventsResult] = await Promise.all([
    supabase.from("model_providers").select("id,provider,display_name,enabled,default_model,credential_secret_id,configuration,updated_at").eq("workspace_id", workspaceId).order("provider"),
    supabase.from("provider_health").select("provider_id,status,consecutive_failures,last_error_code,last_latency_ms,last_checked_at,cooldown_until").eq("workspace_id", workspaceId),
    supabase.from("model_routing_events").select("created_at,outcome,metadata").eq("workspace_id", workspaceId).eq("outcome", "failed").order("created_at", { ascending: false }).limit(30),
  ]);
  if (providerResult.error) return jsonError("Could not load model providers", 500);
  if (healthResult.error) return jsonError("Could not load provider health", 500);
  if (eventsResult.error) return jsonError("Could not load provider diagnostics", 500);

  const providers = (providerResult.data || []) as ProviderRow[];
  const health = new Map(((healthResult.data || []) as HealthRow[]).map(row => [row.provider_id, row]));
  const lastIssues = new Map<string, ReturnType<typeof classifyIssue>>();
  for (const event of (eventsResult.data || []) as RoutingEvent[]) {
    const errors = Array.isArray(event.metadata?.errors) ? event.metadata.errors : [];
    for (const error of errors) if (error.provider && !lastIssues.has(error.provider)) lastIssues.set(error.provider, classifyIssue(error, event.created_at));
  }

  const diagnostics = providers.map(provider => {
    const providerHealth = health.get(provider.id);
    const latestRecordedIssue = lastIssues.get(provider.provider);
    const issue = latestRecordedIssue && (
      !providerHealth?.last_checked_at ||
      new Date(latestRecordedIssue.occurredAt).getTime() >= new Date(providerHealth.last_checked_at).getTime()
    ) ? latestRecordedIssue : null;
    const credentialConfigured = Boolean(provider.credential_secret_id);
    const credentialValidated = provider.configuration?.credential_validated === true;
    const coolingDown = Boolean(providerHealth?.cooldown_until && new Date(providerHealth.cooldown_until).getTime() > Date.now());
    let status: "healthy" | "degraded" | "down" | "not_configured" | "unknown" = "unknown";
    if (!provider.enabled) status = "down";
    else if (!credentialConfigured) status = "not_configured";
    else if (issue?.nextStep === "credential") status = "down";
    else if (providerHealth?.status === "healthy" && !issue) status = "healthy";
    else if (providerHealth?.status === "down") status = "down";
    else if (providerHealth?.status === "degraded" || coolingDown || issue) status = "degraded";
    return { provider: provider.provider, displayName: provider.display_name, enabled: provider.enabled, defaultModel: provider.default_model, credentialConfigured, credentialValidated, status, consecutiveFailures: providerHealth?.consecutive_failures ?? 0, lastCheckedAt: providerHealth?.last_checked_at ?? null, latencyMs: providerHealth?.last_latency_ms ?? null, cooldownUntil: providerHealth?.cooldown_until ?? null, issue: issue ?? null };
  });

  const connected = new Set(providers.map(provider => provider.provider));
  const missingIntegrations = [
    ["openrouter", "OpenRouter", "OpenRouter API key"], ["groq", "Groq", "Groq API key"],
    ["gemini", "Google Gemini", "Google AI Studio API key"], ["nvidia", "NVIDIA NIM", "NVIDIA NIM API key"],
    ["coarena", "Coarena", "Coarena API key"], ["openai", "OpenAI", "OpenAI API key"],
    ["xai", "xAI", "xAI API key"], ["deepseek", "DeepSeek", "DeepSeek API key"],
    ["mistral", "Mistral AI", "Mistral API key"], ["together", "Together AI", "Together AI API key"],
    ["fireworks", "Fireworks AI", "Fireworks AI API key"], ["cerebras", "Cerebras", "Cerebras API key"],
    ["sambanova", "SambaNova", "SambaNova API key"], ["cohere", "Cohere", "Cohere API key"],
    ["deepinfra", "DeepInfra", "DeepInfra API key"], ["qwen", "Qwen / DashScope", "Qwen / DashScope API key"],
    ["moonshot", "Moonshot AI", "Moonshot API key"],\n    ["replicate", "Replicate", "Replicate API token"], ["brave", "Brave Search", "Brave Search API key"],
  ] as const;
  return Response.json({
    providers: providers.map(({ credential_secret_id: _secretId, ...safe }) => safe),
    diagnostics,
    missingIntegrations: missingIntegrations.filter(([provider]) => !connected.has(provider)).map(([provider, displayName, requiredCredential]) => ({ provider, displayName, requiredCredential, status: "not_configured" })),
    generatedAt: new Date().toISOString(),
  }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.provider !== "string" || typeof body.apiKey !== "string") return jsonError("Provider and API key are required");
  const provider = body.provider.toLowerCase().trim();
  const supported = ["openrouter","groq","gemini","nvidia","coarena","openai","xai","deepseek","mistral","together","fireworks","cerebras","sambanova","cohere","deepinfra","qwen","moonshot","replicate","brave"];
  if (!supported.includes(provider)) return jsonError("Choose a supported model provider");
  if (provider === "coarena" && body.coarenaConsent !== true) return jsonError("Review and acknowledge Coarena's data-use terms before connecting this provider", 400);
  if (body.apiKey.length < 12 || body.apiKey.length > 512) return jsonError("Invalid API key length");
  const { data, error } = await supabase.functions.invoke("provider-credentials", { body: { workspaceId, provider, apiKey: body.apiKey, coarenaConsent: body.coarenaConsent === true } });
  if (error || !data?.ok) return jsonError(data?.error || error?.message || "Provider credential registration failed", 400);
  const { data: catalogue, error: catalogueError } = await supabase.functions.invoke("model-catalogue-sync", { body: { workspaceId } });
  return Response.json({ provider: data.provider, validated: data.validated, secretStoredInVault: data.secretStoredInVault, catalogueSync: catalogueError ? { status: "pending", message: catalogueError.message } : catalogue }, { status: 201 });
}
