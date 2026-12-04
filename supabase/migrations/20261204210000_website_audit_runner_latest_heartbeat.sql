create or replace function public.get_website_audit_runner_status()
returns table(is_online boolean, last_seen_at timestamptz, runner_version text)
language sql
stable
set search_path = 'public', 'pg_temp'
as $function$
  select
    coalesce(s.last_seen_at > now() - interval '2 minutes', false),
    s.last_seen_at,
    s.runner_version
  from (
    select status.last_seen_at, status.runner_version
    from public.website_audit_runner_status as status
    where status.id in ('primary', 'github-actions')
    order by status.last_seen_at desc nulls last
    limit 1
  ) as s;
$function$;
