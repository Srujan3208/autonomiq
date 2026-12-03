import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const hash = async (value: string) => Array.from(new Uint8Array(
  await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
)).map((v) => v.toString(16).padStart(2, "0")).join("");

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!bearer) return json({ error: "Sign in required" }, 401);
  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: "Bearer " + bearer } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth, error: authError } = await userClient.auth.getUser(bearer);
  if (authError || !auth.user) return json({ error: "Session expired" }, 401);
  const body = await req.json().catch(() => null);
  const workspaceId = String(body?.workspaceId ?? "");
  const appId = String(body?.appId ?? "").trim();
  const appSecret = String(body?.appSecret ?? "").trim();
  const verifyToken = String(body?.verifyToken ?? "").trim();
  const workflowIds = Array.isArray(body?.workflowIds)
    ? [...new Set(body.workflowIds.filter((v: unknown) => typeof v === "string").map((v: string) => v).slice(0, 25))]
    : [];
  if (!/^[0-9]{5,30}$/.test(appId) || appSecret.length < 16 || appSecret.length > 256 ||
      !/^[A-Za-z0-9_-]{24,128}$/.test(verifyToken) || !workspaceId) {
    return json({ error: "Valid Meta App ID, App Secret, Verify Token and workspace are required. Verify Token must be 24–128 URL-safe characters." }, 400);
  }
  const { data: workspace, error: workspaceError } = await admin.from("workspaces")
    .select("id,owner_id").eq("id", workspaceId).maybeSingle();
  if (workspaceError) return json({ error: "Workspace lookup failed" }, 500);
  const { data: membership, error: memberError } = await admin.from("workspace_members")
    .select("role").eq("workspace_id", workspaceId).eq("user_id", auth.user.id)
    .not("accepted_at", "is", null).maybeSingle();
  if (memberError) return json({ error: "Workspace membership lookup failed" }, 500);
  if (!workspace || (workspace.owner_id !== auth.user.id && !["owner", "admin"].includes(String(membership?.role)))) {
    return json({ error: "Workspace owner or administrator access required" }, 403);
  }
  const { data: wa, error: waError } = await admin.from("integrations")
    .select("id,external_account_id").eq("workspace_id", workspaceId)
    .eq("provider", "whatsapp").eq("status", "connected").eq("connected_by", auth.user.id)
    .order("connected_at", { ascending: false }).limit(1).maybeSingle();
  if (waError) return json({ error: "WhatsApp connection lookup failed" }, 500);
  if (!wa?.external_account_id) return json({ error: "Connect and verify WhatsApp Cloud API using this same account first. The webhook workflow runs with the connection owner’s private credentials." }, 409);

  if (workflowIds.length) {
    const { data: workflows, error: workflowError } = await admin.from("workflows")
      .select("id,name,current_version,status").eq("workspace_id", workspaceId).in("id", workflowIds);
    if (workflowError) return json({ error: "Could not validate selected workflows" }, 500);
    if (!workflows || workflows.length !== workflowIds.length ||
        workflows.some((w: any) => String(w.status) !== "active")) {
      return json({ error: "Every selected WhatsApp workflow must exist in this workspace and be active/published" }, 400);
    }
  } else {
    return json({ error: "Select at least one active workflow to receive incoming WhatsApp messages" }, 400);
  }

  const secretName = "autonomiq_whatsapp_meta_app_secret_" + workspaceId + "_" + crypto.randomUUID().slice(0, 8);
  const { data: secretId, error: vaultError } = await admin.rpc("store_provider_secret", {
    p_secret: appSecret, p_name: secretName,
    p_description: "Meta WhatsApp webhook app secret for workspace " + workspaceId,
  });
  if (vaultError || !secretId) return json({ error: "Meta App Secret could not be stored in Supabase Vault" }, 500);

  const { error: saveError } = await admin.from("whatsapp_webhook_configs").upsert({
    workspace_id: workspaceId, app_id: appId, app_secret_vault_id: secretId,
    verify_token_hash: await hash(verifyToken), enabled: true, created_by: auth.user.id,
    updated_at: new Date().toISOString(),
  }, { onConflict: "workspace_id" });
  if (saveError) return json({ error: "Webhook configuration could not be saved" }, 500);

  let triggersCreated = 0;
  for (const workflowId of workflowIds) {
    const { data: existing, error: existingError } = await admin.from("workflow_triggers")
      .select("id").eq("workspace_id", workspaceId).eq("workflow_id", workflowId)
      .eq("trigger_type", "webhook").eq("event_name", "whatsapp.message.received")
      .maybeSingle();
    if (existingError) return json({ error: "Could not inspect existing WhatsApp workflow trigger" }, 500);
    const trigger = {
      workspace_id: workspaceId, workflow_id: workflowId, trigger_type: "webhook",
      enabled: true, webhook_secret_id: secretId, event_name: "whatsapp.message.received",
      created_by: auth.user.id, updated_at: new Date().toISOString(),
      config: { provider: "whatsapp", event: "message.received", phoneNumberId: wa.external_account_id },
    };
    const result = existing
      ? await admin.from("workflow_triggers").update(trigger).eq("id", existing.id).select("id").single()
      : await admin.from("workflow_triggers").insert(trigger).select("id").single();
    if (result.error || !result.data) return json({ error: "Could not activate WhatsApp trigger for a selected workflow" }, 500);
    triggersCreated++;
  }

  await admin.from("audit_events").insert({
    workspace_id: workspaceId, actor_id: auth.user.id, action: "integration.whatsapp_webhook_configured",
    resource_type: "integration", resource_id: wa.id, outcome: "success",
    metadata: { appId, phoneNumberId: wa.external_account_id, workflowCount: triggersCreated },
  });
  return json({
    ok: true, configured: true, triggersCreated,
    webhookUrl: url + "/functions/v1/whatsapp-meta-webhook",
    verifyTokenConfigured: true,
    note: "Add this callback URL and the Verify Token you entered to Meta Developer App → WhatsApp → Configuration, then subscribe to the messages webhook field.",
  });
});
