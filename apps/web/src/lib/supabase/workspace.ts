import type { SupabaseClient, User } from "@supabase/supabase-js";

export async function ensureDefaultWorkspace(supabase: SupabaseClient, user: User) {
  const { data: existing, error: lookupError } = await supabase
    .from("workspaces")
    .select("id")
    .eq("owner_id", user.id)
    .limit(1)
    .maybeSingle();

  if (lookupError) throw lookupError;
  if (existing) return existing.id;

  const metadataName = typeof user.user_metadata?.display_name === "string"
    ? user.user_metadata.display_name.trim()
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

  if (error) throw error;
  return data.id;
}
