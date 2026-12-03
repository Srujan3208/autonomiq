import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);

  const body = await request.json().catch(() => null);
  if (!body || typeof body.draftId !== "string" || !body.draftId.trim()) {
    return jsonError("draftId is required");
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionError || !accessToken) return jsonError("Your session expired. Sign in again.", 401);

  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Supabase publishable keys are the current client-key format. Keep the legacy
  // anon variable as a compatibility fallback for existing deployments.
  const apiKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!baseUrl || !apiKey) {
    console.error("AI acceptance configuration missing", {
      supabaseUrlConfigured: Boolean(baseUrl),
      publishableKeyConfigured: Boolean(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
      legacyAnonKeyConfigured: Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    });
    return jsonError("AUTONOMIQ backend configuration is incomplete. Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in Vercel.", 503);
  }

  const payload = {
    draftId: body.draftId,
    workspaceId,
    planId: typeof body.planId === "string" ? body.planId : null,
    name: typeof body.name === "string" ? body.name.slice(0, 120) : undefined,
    activate: body.activate === true,
  };

  let response: Response | null = null;
  let lastNetworkError: unknown = null;
  // Retry only transport failures. Never retry an application response, because
  // activation and external workflow effects must remain explicitly user-driven.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await fetch(`${baseUrl.replace(/\/$/, "")}/functions/v1/ai-workflow-accept`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          apikey: apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
      break;
    } catch (error) {
      lastNetworkError = error;
    }
  }

  if (!response) {
    console.error("AI workflow acceptance transport failed", lastNetworkError);
    return Response.json(
      { error: { code: "WORKFLOW_ACCEPT_NETWORK_ERROR", message: "AUTONOMIQ could not reach the workflow acceptance service after a retry. Your draft remains saved; check Workflows before trying again." } },
      { status: 504, headers: { "Cache-Control": "no-store" } },
    );
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data || data.error) {
    const detail = data?.error;
    const message = typeof detail === "string" ? detail : detail?.message || "Could not accept workflow draft.";
    const code = typeof detail === "object" ? detail?.code : undefined;
    return Response.json(
      { error: { code: code || "WORKFLOW_ACCEPT_FAILED", message, details: data?.details } },
      { status: response.status || 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  return Response.json({ ...data, accepted: true }, { headers: { "Cache-Control": "no-store" } });
}
