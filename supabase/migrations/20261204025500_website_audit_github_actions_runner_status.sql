drop policy if exists website_audit_runner_status_authenticated_read on public.website_audit_runner_status;
create policy website_audit_runner_status_authenticated_read
on public.website_audit_runner_status
for select
to authenticated
using (id in ('primary', 'github-actions'));

create or replace function public.get_website_audit_runner_status()
returns table(is_online boolean, last_seen_at timestamptz, runner_version text)
language sql
stable
set search_path = 'public', 'pg_temp'
as $function$
  select coalesce(s.last_seen_at > now() - interval '10 minutes', false), s.last_seen_at, s.runner_version
  from (select 1) as singleton
  left join public.website_audit_runner_status s on s.id = 'github-actions';
$function$;
