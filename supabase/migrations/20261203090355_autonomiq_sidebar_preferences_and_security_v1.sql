-- Workspace-scoped preferences and least-privilege Website Lab status access.
create table if not exists public.workspace_preferences (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb check (jsonb_typeof(preferences) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);
create index if not exists workspace_preferences_user_workspace_idx on public.workspace_preferences (user_id, workspace_id);
alter table public.workspace_preferences enable row level security;
alter table public.workspace_preferences force row level security;
drop policy if exists workspace_preferences_select_own on public.workspace_preferences;
drop policy if exists workspace_preferences_insert_own on public.workspace_preferences;
drop policy if exists workspace_preferences_update_own on public.workspace_preferences;
drop policy if exists workspace_preferences_delete_own on public.workspace_preferences;
create policy workspace_preferences_select_own on public.workspace_preferences for select to authenticated
  using (user_id = (select auth.uid()) and private.has_workspace_role(workspace_id, array['owner','admin','editor','viewer']::workspace_role[]));
create policy workspace_preferences_insert_own on public.workspace_preferences for insert to authenticated
  with check (user_id = (select auth.uid()) and private.has_workspace_role(workspace_id, array['owner','admin','editor','viewer']::workspace_role[]));
create policy workspace_preferences_update_own on public.workspace_preferences for update to authenticated
  using (user_id = (select auth.uid()) and private.has_workspace_role(workspace_id, array['owner','admin','editor','viewer']::workspace_role[]))
  with check (user_id = (select auth.uid()) and private.has_workspace_role(workspace_id, array['owner','admin','editor','viewer']::workspace_role[]));
create policy workspace_preferences_delete_own on public.workspace_preferences for delete to authenticated
  using (user_id = (select auth.uid()) and private.has_workspace_role(workspace_id, array['owner','admin','editor','viewer']::workspace_role[]));
revoke all on public.workspace_preferences from anon;
grant select, insert, update, delete on public.workspace_preferences to authenticated;

drop policy if exists website_audit_runner_status_authenticated_read on public.website_audit_runner_status;
create policy website_audit_runner_status_authenticated_read on public.website_audit_runner_status
  for select to authenticated using (id = 'primary');
grant select on public.website_audit_runner_status to authenticated;
create or replace function public.get_website_audit_runner_status()
returns table(is_online boolean, last_seen_at timestamptz, runner_version text)
language sql stable security invoker set search_path = public, pg_temp
as $function$
  select coalesce(s.last_seen_at > now() - interval '10 minutes', false), s.last_seen_at, s.runner_version
  from (select 1) as singleton
  left join public.website_audit_runner_status s on s.id = 'primary';
$function$;
revoke all on function public.get_website_audit_runner_status() from public, anon;
grant execute on function public.get_website_audit_runner_status() to authenticated;

create index if not exists integration_credentials_owner_user_id_idx on public.integration_credentials (owner_user_id);
create index if not exists model_providers_owner_user_id_idx on public.model_providers (owner_user_id);
create index if not exists website_audit_jobs_workspace_id_idx on public.website_audit_jobs (workspace_id);
