import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const allowedOrigins = new Set([
  "https://autonomiq-nu.vercel.app",
  "https://autonomiq.vercel.app",
  "http://localhost:3000",
]);
function corsHeaders(origin: string | null) {
  const allowed = origin && allowedOrigins.has(origin) ? origin : "https://autonomiq-nu.vercel.app";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function json(data: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function safeName(value: string) {
  const clean = value.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
  return clean || "voice-input.webm";
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);

  const authorization = req.headers.get("Authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in before using voice input." }, 401, origin);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return json({ error: "Your session expired. Sign in again and retry voice input." }, 401, origin);

  let form: FormData;
  try {
    const length = Number(req.headers.get("content-length") ?? 0);
    if (length > 26 * 1024 * 1024) return json({ error: "Voice recording is too large. Keep recordings under 25 MB." }, 413, origin);
    form = await req.formData();
  } catch {
    return json({ error: "The voice recording could not be read. Record again and retry." }, 400, origin);
  }

  const audio = form.get("file");
  if (!(audio instanceof File) || audio.size < 256) return json({ error: "No usable audio recording was received." }, 400, origin);
  if (audio.size > 25 * 1024 * 1024) return json({ error: "Voice recording is too large. Keep recordings under 25 MB." }, 413, origin);
  const mime = (audio.type || "").toLowerCase().split(";")[0].trim();
  const allowedMime = new Set(["audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg", "audio/mpga", "audio/flac", "video/mp4"]);
  if (mime && !allowedMime.has(mime)) return json({ error: "This browser audio format is not supported. Try Chrome or another supported browser." }, 415, origin);

  const { data: providers, error: providerError } = await admin
    .from("model_providers")
    .select("workspace_id,credential_secret_id")
    .eq("owner_user_id", user.id)
    .eq("provider", "groq")
    .eq("enabled", true)
    .order("updated_at", { ascending: false })
    .limit(5);
  if (providerError) return json({ error: "Voice transcription provider lookup failed. Retry shortly." }, 503, origin);
  if (!providers?.length) {
    return json({ error: "Connect your Groq provider in Settings → Integrations to enable voice transcription." }, 409, origin);
  }

  let selected: { workspaceId: string; secretId: string } | null = null;
  for (const provider of providers) {
    const { data: workspace } = await admin.from("workspaces").select("id,owner_id").eq("id", provider.workspace_id).maybeSingle();
    if (!workspace) continue;
    let permitted = workspace.owner_id === user.id;
    if (!permitted) {
      const { data: membership } = await admin.from("workspace_members")
        .select("role").eq("workspace_id", workspace.id).eq("user_id", user.id)
        .not("accepted_at", "is", null).maybeSingle();
      permitted = Boolean(membership);
    }
    if (permitted && provider.credential_secret_id) {
      selected = { workspaceId: workspace.id, secretId: provider.credential_secret_id };
      break;
    }
  }
  if (!selected) return json({ error: "No authorised Groq voice credential is available in this workspace." }, 403, origin);

  const { data: rate, error: rateError } = await admin.rpc("consume_api_rate_limit", {
    p_workspace_id: selected.workspaceId,
    p_user_id: user.id,
    p_route_key: "voice-transcription",
    p_limit: 20,
    p_window_seconds: 60,
  });
  if (rateError || !rate?.allowed) {
    return json({ error: "Voice input rate limit reached. Wait a minute and try again.", retryAt: rate?.reset_at ?? null }, 429, origin);
  }

  const { data: apiKey, error: secretError } = await admin.rpc("read_vault_secret", { p_secret_id: selected.secretId });
  if (secretError || typeof apiKey !== "string" || !apiKey) {
    return json({ error: "The connected Groq credential could not be read. Reconnect Groq in Settings." }, 503, origin);
  }

  const upstreamForm = new FormData();
  upstreamForm.append("file", audio, safeName(audio.name));
  upstreamForm.append("model", "whisper-large-v3");
  upstreamForm.append("response_format", "json");
  upstreamForm.append("temperature", "0");

  let upstream: Response;
  try {
    upstream = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey },
      body: upstreamForm,
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    return json({ error: "The transcription service could not be reached. Check your connection and retry." }, 502, origin);
  }

  if (!upstream.ok) {
    if (upstream.status === 429) return json({ error: "Groq voice transcription is rate limited. Wait briefly and retry." }, 429, origin);
    if (upstream.status === 401 || upstream.status === 403) return json({ error: "The connected Groq key was rejected. Reconnect Groq in Settings." }, 503, origin);
    return json({ error: "Groq could not transcribe this recording. Try a shorter recording." }, 502, origin);
  }

  const result = await upstream.json().catch(() => ({}));
  const transcript = String(result?.text ?? "").trim().slice(0, 12000);
  if (!transcript) return json({ error: "No speech was detected. Speak clearly and record again." }, 422, origin);

  await admin.from("audit_events").insert({
    workspace_id: selected.workspaceId,
    actor_id: user.id,
    action: "voice.transcription",
    resource_type: "voice_input",
    outcome: "success",
    metadata: { provider: "groq", model: "whisper-large-v3", audioBytes: audio.size },
  });

  return json({ ok: true, text: transcript, provider: "groq", model: "whisper-large-v3" }, 200, origin);
});
