import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET() {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { data, error } = await supabase.from("model_providers")
    .select("id,provider,display_name,base_url,enabled,default_model,configuration,created_at,updated_at")
    .eq("workspace_id", workspaceId).order("provider");
  if (error) return jsonError("Could not load model providers", 500);
  return Response.json({ providers: data });
}

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.provider !== "string" || typeof body.apiKey !== "string") {
    return jsonError("Provider and API key are required");
  }

  const provider = body.provider.toLowerCase().trim();
  const supported = ["openrouter","groq","gemini","nvidia","coarena","openai","xai","deepseek","mistral","together","fireworks","cerebras","sambanova","cohere","deepinfra","qwen","moonshot"];
  if (!supported.includes(provider)) return jsonError("Choose a supported model provider");
  if (provider === "coarena" && body.coarenaConsent !== true) return jsonError("Review and acknowledge Coarena's data-use terms before connecting this provider", 400);
  if (body.apiKey.length < 12 || body.apiKey.length > 512) return jsonError("Invalid API key length");

  const { data, error } = await supabase.functions.invoke("provider-credentials", {
    body: { workspaceId, provider, apiKey: body.apiKey, coarenaConsent: body.coarenaConsent === true }
  });
  if (error || !data?.ok) {
    return jsonError(data?.error || error?.message || "Provider credential registration failed", 400);
  }

  const { data: catalogue, error: catalogueError } = await supabase.functions.invoke("model-catalogue-sync", {
    body: { workspaceId }
  });
  return Response.json({
    provider: data.provider,
    validated: data.validated,
    secretStoredInVault: data.secretStoredInVault,
    catalogueSync: catalogueError ? { status: "pending", message: catalogueError.message } : catalogue
  }, { status: 201 });
}
