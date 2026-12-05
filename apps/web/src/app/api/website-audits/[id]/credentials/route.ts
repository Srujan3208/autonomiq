import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);

  const segments = new URL(request.url).pathname.split("/").filter(Boolean);
  const jobId = segments.at(-2) || "";
  if (!UUID.test(jobId)) return jsonError("A valid website audit id is required.", 400);

  const body = await request.json().catch(() => null);
  const loginUrl = typeof body?.loginUrl === "string" ? body.loginUrl.trim() : "";
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!loginUrl || loginUrl.length > 2048) return jsonError("Enter the website's login URL.", 400);
  if (!username || username.length > 320) return jsonError("Enter the website username or email.", 400);
  if (!password || password.length > 256) return jsonError("Enter the website password.", 400);

  let parsed: URL;
  try {
    parsed = new URL(loginUrl);
  } catch {
    return jsonError("Enter a valid HTTP or HTTPS login URL.", 400);
  }
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password ||
      (parsed.port && !["80", "443"].includes(parsed.port))) {
    return jsonError("Use a public HTTP or HTTPS login URL without embedded credentials or a custom port.", 400);
  }

  // The RPC verifies job ownership and host matching, then stores the credentials
  // directly in Supabase Vault. The password is never written to job options,
  // browser-visible records, AI prompts or application logs.
  const { data, error } = await supabase.functions.invoke("website-audit-auth-session", {
    body: {
      action: "create",
      jobId,
      loginUrl: parsed.toString(),
      username,
      password,
    },
  });

  if (error) {
    let message = "The secure sign-in handoff could not be saved. Please retry.";
    let status = 500;
    const context = (error as { context?: Response }).context;
    if (context instanceof Response) {
      status = context.status || 500;
      const payload = await context.clone().json().catch(() => null);
      if (typeof payload?.error === "string") message = payload.error;
    } else if (context && typeof context === "object") {
      const payload = context as { status?: unknown; error?: unknown; message?: unknown };
      if (typeof payload.status === "number") status = payload.status;
      if (typeof payload.error === "string") message = payload.error;
      else if (typeof payload.message === "string") message = payload.message;
    }
    return jsonError(message, status);
  }

  if (!data?.ok) return jsonError("The secure sign-in handoff could not be saved.", 500);
  return Response.json({
    accepted: true,
    message: "Credentials encrypted in Supabase Vault. The isolated Chromium runner will resume this audit.",
  }, { status: 202, headers: { "Cache-Control": "no-store" } });
}
