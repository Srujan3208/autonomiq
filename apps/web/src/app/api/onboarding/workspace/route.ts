import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureDefaultWorkspace } from "@/lib/supabase/workspace";

export async function POST() {
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const workspaceId = await ensureDefaultWorkspace(supabase, user);
    return NextResponse.json({ workspaceId }, { status: 200 });
  } catch (error) {
    console.error("Workspace onboarding failed:", error);
    return NextResponse.json({ error: "Workspace setup failed" }, { status: 500 });
  }
}
