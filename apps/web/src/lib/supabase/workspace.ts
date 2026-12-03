import type { SupabaseClient, User } from "@supabase/supabase-js";

export async function ensureDefaultWorkspace(supabase: SupabaseClient, user: User) {
  const { data: existing, error: lookupError } = await supabase
    .from("workspaces")
    .select("id")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (lookupError) throw lookupError;
  if (existing) return existing.id;

  const metadataName = typeof user.user_metadata?.display_name === "string"
    ? user.user_metadata.display_name.trim()
    : typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim()
      : "";
  const emailName = user.email?.split("@")[0] ?? "My";
  const displayName = (metadataName || emailName || "My").slice(0, 48);
  const baseSlug = displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace";
  const slug = `${baseSlug}-${user.id.slice(0, 8)}`;

  const { data, error } = await supabase
    .from("workspaces")
    .insert({ name: `${displayName}'s Workspace`, slug, owner_id: user.id })
    .select("id")
    .single();

  if (!error && data) return data.id;

  // A concurrent OAuth callback may have created the workspace after the first lookup.
  const { data: concurrent, error: retryError } = await supabase
    .from("workspaces")
    .select("id")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (retryError) throw retryError;
  if (concurrent) return concurrent.id;
  throw error ?? new Error("Unable to create the default workspace.");
}

export async function getDefaultWorkspace(supabase: SupabaseClient, user: User) {
  // Prefer the user's owned workspace; this preserves the existing single-workspace experience.
  const { data: owned, error: ownedError } = await supabase
    .from("workspaces")
    .select("id")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (ownedError) throw ownedError;
  if (owned) return owned.id;

  // An invited user should use an accepted membership instead of creating an unrelated workspace.
  const { data: membership, error: membershipError } = await supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", user.id)
    .not("accepted_at", "is", null)
    .order("accepted_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (membershipError) throw membershipError;
  if (membership?.workspace_id) return membership.workspace_id;

  return ensureDefaultWorkspace(supabase, user);
}
