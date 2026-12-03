import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getDefaultWorkspace } from "@/lib/supabase/workspace";

function safeNextPath(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  try {
    const resolved = new URL(value, "https://autonomiq.invalid");
    return resolved.origin === "https://autonomiq.invalid" ? resolved.pathname + resolved.search + resolved.hash : "/";
  } catch {
    return "/";
  }
}

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const next = safeNextPath(requestUrl.searchParams.get("next"));

  if (!code) {
    return NextResponse.redirect(new URL("/login?error=auth_callback", request.url));
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.error("Supabase OAuth code exchange failed:", error.message);
    return NextResponse.redirect(new URL("/login?error=auth_callback", request.url));
  }

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.redirect(new URL("/login?error=session_restore", request.url));
  }

  // Record the successful OAuth/email-confirmation session without persisting a raw IP address.
  const { error: auditError } = await supabase.functions.invoke("session-audit", { body: { source: "oauth_or_email_callback" } });
  if (auditError) console.warn("Session audit could not be recorded:", auditError.message);

  // Password recovery redirects to the reset form and should not create a workspace as a side effect.
  if (next !== "/reset-password") {
    try {
      await getDefaultWorkspace(supabase, user);
    } catch (workspaceError) {
      console.error("Workspace onboarding failed:", workspaceError);
      return NextResponse.redirect(new URL("/login?error=workspace", request.url));
    }
  }

  return NextResponse.redirect(new URL(next, request.url));
}
