create table if not exists public.website_audit_runner_status (
  id text primary key check (id = 'primary'),
  last_seen_at timestamptz not null default now(),
  runner_version text not null default 'website-audit-playwright-v2'
);

alter table public.website_audit_runner_status enable row level security;
revoke all on public.website_audit_runner_status from public, anon, authenticated;
grant all on public.website_audit_runner_status to service_role;

create or replace function public.get_website_audit_runner_status()
returns table(is_online boolean, last_seen_at timestamptz, runner_version text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(s.last_seen_at > now() - interval '10 minutes', false),
    s.last_seen_at,
    s.runner_version
  from (select 1) as singleton
  left join public.website_audit_runner_status s on s.id = 'primary';
$$;

revoke all on function public.get_website_audit_runner_status() from public, anon;
grant execute on function public.get_website_audit_runner_status() to authenticated;
