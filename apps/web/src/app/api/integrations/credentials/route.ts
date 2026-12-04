import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const functions: Record<string, string> = {
  telegram: "telegram-credentials",
  discord: "discord-credentials",
  twilio: "twilio-credentials",
  tavily: "tavily-credentials",
  browserless: "browserless-credentials",
};

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) return jsonError("Session expired. Sign in again.", 401);
  if (!base || !anon) return jsonError("Supabase environment is not configured", 503);

  const body = await request.json().catch(() => null);
  const provider = typeof body?.provider === "string" ? body.provider.toLowerCase() : "";
  const functionName = functions[provider];
  if (!functionName) return jsonError("Unsupported credential-based integration", 400);

  const payload: Record<string, string> = { workspaceId, action: "connect" };
  if (provider === "telegram") {
    if (typeof body?.botToken !== "string" || body.botToken.length < 30 || body.botToken.length > 128) {
      return jsonError("A valid Telegram BotFather token is required", 400);
    }
    payload.botToken = body.botToken;
  } else if (provider === "discord") {
    if (typeof body?.webhookUrl !== "string" || body.webhookUrl.length > 512) {
      return jsonError("A Discord webhook URL is required", 400);
    }
    payload.webhookUrl = body.webhookUrl;
  } else if (provider === "browserless") {
    if (typeof body?.apiKey !== "string" || body.apiKey.trim().length < 20 || body.apiKey.length > 256) return jsonError("A valid Browserless API token is required", 400);
    payload.apiKey = body.apiKey.trim();
  } else if (provider === "tavily") {
    if (typeof body?.apiKey !== "string" || body.apiKey.trim().length < 20 || body.apiKey.length > 256) return jsonError("A valid Tavily API key is required", 400);
    payload.apiKey = body.apiKey.trim();
  } else if (provider === "twilio") {
    if (typeof body?.accountSid !== "string" || typeof body?.authToken !== "string" || typeof body?.fromNumber !== "string") {
      return jsonError("Twilio Account SID, Auth Token and sender number are required", 400);
    }
    if (body.accountSid.length > 34 || body.authToken.length > 128 || body.fromNumber.length > 16) {
      return jsonError("Twilio credential input is too large", 413);
    }
    payload.accountSid = body.accountSid;
    payload.authToken = body.authToken;
    payload.fromNumber = body.fromNumber;
  }

  try {
    const response = await fetch(base + "/functions/v1/" + functionName, {
      method: "POST",
      headers: {
        apikey: anon,
        Authorization: "Bearer " + data.session.access_token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = typeof result?.error?.message === "string"
        ? result.error.message
        : typeof result?.error === "string" ? result.error : "Provider verification failed";
      return jsonError(message, response.status);
    }
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError("Integration verification service is temporarily unavailable. Retry shortly.", 502);
  }
}
