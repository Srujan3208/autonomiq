create or replace function public.lookup_auth_user_workspace(p_email text)
returns table(user_id uuid, workspace_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select
    u.id as user_id,
    coalesce(owner_workspace.id, member_workspace.workspace_id) as workspace_id
  from auth.users as u
  left join lateral (
    select w.id
    from public.workspaces as w
    where w.owner_id = u.id
    order by w.created_at asc
    limit 1
  ) as owner_workspace on true
  left join lateral (
    select wm.workspace_id
    from public.workspace_members as wm
    where wm.user_id = u.id
      and wm.accepted_at is not null
    order by wm.accepted_at desc
    limit 1
  ) as member_workspace on owner_workspace.id is null
  where lower(u.email) = lower(btrim(p_email))
  limit 1;
$$;

revoke all on function public.lookup_auth_user_workspace(text) from public;
revoke all on function public.lookup_auth_user_workspace(text) from anon, authenticated;
grant execute on function public.lookup_auth_user_workspace(text) to service_role;
