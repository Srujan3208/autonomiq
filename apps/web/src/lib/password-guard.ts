const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

function endpoint() {
  if (!supabaseUrl || !publishableKey) throw new Error("Authentication is not configured.");
  return `${supabaseUrl.replace(/\/$/, "")}/functions/v1/password-guard`;
}

async function parseResponse(response: Response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Password security check failed.");
  return body as { ok: boolean; confirmationRequired?: boolean; message?: string };
}

export async function passwordGuardSignup(input: {
  email: string;
  password: string;
  displayName: string;
  emailRedirectTo: string;
}) {
  const response = await fetch(endpoint(), {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: publishableKey! },
    body: JSON.stringify({ action: "signup", ...input }),
  });
  return parseResponse(response);
}

export async function passwordGuardUpdate(input: { password: string; accessToken: string }) {
  const response = await fetch(endpoint(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: publishableKey!,
      Authorization: `Bearer ${input.accessToken}`,
    },
    body: JSON.stringify({ action: "update-password", password: input.password }),
  });
  return parseResponse(response);
}
