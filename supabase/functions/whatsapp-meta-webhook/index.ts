import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status, headers: { "Content-Type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json", "Cache-Control": "no-store", ...headers },
  });
const hash = async (value: string) => Array.from(new Uint8Array(
  await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
)).map((v) => v.toString(16).padStart(2, "0")).join("");
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer)).map(v => v.toString(16).padStart(2, "0")).join("");
async function verifySignature(secret: string, raw: string, header: string) {
  const supplied = header.replace(/^sha256=/i, "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(supplied)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  if (expected.length !== supplied.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return diff === 0;
}
function phoneIds(body: any): string[] {
  const values = new Set<string>();
  for (const entry of Array.isArray(body?.entry) ? body.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const id = String(change?.value?.metadata?.phone_number_id ?? "");
      if (/^\d{5,20}$/.test(id)) values.add(id);
    }
  }
  return [...values];
}
function normalizeMessage(message: any, value: any, phoneNumberId: string) {
  const type = String(message?.type ?? "unknown");
  const interactive = message?.interactive?.button_reply?.title ??
    message?.interactive?.list_reply?.title ?? message?.button?.text ?? null;
  const text = type === "text" ? String(message?.text?.body ?? "") : String(interactive ?? "");
  const profileName = Array.isArray(value?.contacts) ? String(value.contacts[0]?.profile?.name ?? "") : "";
  return {
    provider: "whatsapp", event: "message.received",
    messageId: String(message?.id ?? ""), from: String(message?.from ?? ""),
    phoneNumberId, timestamp: String(message?.timestamp ?? ""),
    messageType: type, text: text.slice(0, 4096),
    profileName: profileName.slice(0, 120),
    mediaId: String(message?.[type]?.id ?? "").slice(0, 200) || null,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const mode = q.get("hub.mode") ?? "";
    const token = q.get("hub.verify_token") ?? "";
    const challenge = q.get("hub.challenge") ?? "";
    if (mode !== "subscribe" || !token || !challenge || challenge.length > 256) return reply("Forbidden", 403);
    const tokenHash = await hash(token);
    const { data, error } = await admin.from("whatsapp_webhook_configs")
      .select("workspace_id").eq("verify_token_hash", tokenHash).eq("enabled", true).limit(1).maybeSingle();
    if (error || !data) return reply("Forbidden", 403);
    return reply(challenge, 200);
  }
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const raw = await req.text();
  if (raw.length > 1_048_576) return reply({ error: "Payload too large" }, 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return reply({ error: "Invalid JSON" }, 400); }
  if (body?.object !== "whatsapp_business_account") return reply({ ok: true, ignored: true }, 200);
  const ids = phoneIds(body);
  if (!ids.length) return reply({ ok: true, ignored: true }, 200);

  const firstIntegration = await admin.from("integrations").select("workspace_id,external_account_id")
    .eq("provider", "whatsapp").eq("status", "connected").eq("external_account_id", ids[0]).limit(1).maybeSingle();
  if (firstIntegration.error || !firstIntegration.data) return reply({ error: "WhatsApp account is not connected to AUTONOMIQ" }, 404);
  const firstConfig = await admin.from("whatsapp_webhook_configs").select("app_id,app_secret_vault_id,enabled")
    .eq("workspace_id", firstIntegration.data.workspace_id).eq("enabled", true).maybeSingle();
  if (firstConfig.error || !firstConfig.data) return reply({ error: "Meta webhook is not configured for this workspace" }, 404);
  const signature = req.headers.get("x-hub-signature-256") ?? "";
  const { data: firstSecret, error: secretError } = await admin.rpc("read_vault_secret", { p_secret_id: firstConfig.data.app_secret_vault_id });
  if (secretError || typeof firstSecret !== "string" || !firstSecret) return reply({ error: "Webhook signing secret is unavailable" }, 503);
  if (!await verifySignature(firstSecret, raw, signature)) return reply({ error: "Invalid Meta webhook signature" }, 401);

  let queued = 0, duplicates = 0, ignored = 0;
  for (const entry of Array.isArray(body.entry) ? body.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const value = change?.value ?? {};
      const phoneNumberId = String(value?.metadata?.phone_number_id ?? "");
      if (!ids.includes(phoneNumberId) || change?.field !== "messages") continue;
      const integration = await admin.from("integrations").select("workspace_id,id")
        .eq("provider", "whatsapp").eq("status", "connected").eq("external_account_id", phoneNumberId)
        .limit(1).maybeSingle();
      if (!integration.data) { ignored++; continue; }
      const config = await admin.from("whatsapp_webhook_configs").select("app_id,app_secret_vault_id,enabled")
        .eq("workspace_id", integration.data.workspace_id).eq("enabled", true).maybeSingle();
      if (!config.data || config.data.app_id !== firstConfig.data.app_id) { ignored++; continue; }
      const messages = Array.isArray(value?.messages) ? value.messages : [];
      for (const message of messages) {
        const normalized = normalizeMessage(message, value, phoneNumberId);
        if (!normalized.messageId || !normalized.from) { ignored++; continue; }
        const { data: triggers, error: triggerError } = await admin.from("workflow_triggers")
          .select("id,workflow_id,webhook_secret_id,config")
          .eq("workspace_id", integration.data.workspace_id)
          .eq("trigger_type", "webhook").eq("event_name", "whatsapp.message.received").eq("enabled", true);
        if (triggerError) return reply({ error: "Could not load WhatsApp workflow triggers" }, 500);
        const matching = (triggers ?? []).filter((t: any) =>
          t.config?.provider === "whatsapp" &&
          t.config?.event === "message.received" &&
          (!t.config?.phoneNumberId || String(t.config.phoneNumberId) === phoneNumberId)
        );
        if (!matching.length) { ignored++; continue; }
        for (const trigger of matching) {
          const { data: workflow, error: workflowError } = await admin.from("workflows")
            .select("id,current_version,status").eq("id", trigger.workflow_id)
            .eq("workspace_id", integration.data.workspace_id).maybeSingle();
          if (workflowError) return reply({ error: "Could not validate WhatsApp workflow" }, 500);
          if (!workflow || workflow.status !== "active") { ignored++; continue; }
          const eventId = "wa:" + normalized.messageId + ":" + trigger.id;
          const { data: result, error: enqueueError } = await admin.rpc("record_whatsapp_webhook_delivery_and_enqueue", {
            p_workspace_id: integration.data.workspace_id, p_trigger_id: trigger.id,
            p_event_id: eventId, p_payload: normalized,
            p_workflow_id: workflow.id, p_workflow_version: workflow.current_version,
          });
          if (enqueueError) return reply({ error: "Could not enqueue incoming WhatsApp message" }, 500);
          if (result?.duplicate) duplicates++; else queued++;
        }
      }
    }
  }
  return reply({ ok: true, queued, duplicates, ignored }, 200);
});
