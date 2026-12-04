create or replace function public.claim_website_audit_job(p_runner_id text)
returns setof public.website_audit_jobs
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $function$
declare
  claimed public.website_audit_jobs;
begin
  if p_runner_id <> 'github-actions' then
    raise exception 'Unsupported browser runner' using errcode = '42501';
  end if;

  select * into claimed
  from public.website_audit_jobs
  where attempt_count < max_attempts
    and next_attempt_at <= now()
    and (status = 'queued' or (status = 'running' and lease_expires_at < now()))
  order by created_at asc
  for update skip locked
  limit 1;

  if not found then
    return;
  end if;

  update public.website_audit_jobs
  set status = 'running',
      stage = 'launching_browser',
      progress = 5,
      attempt_count = attempt_count + 1,
      started_at = coalesce(started_at, now()),
      lease_expires_at = now() + interval '15 minutes',
      updated_at = now()
  where id = claimed.id
  returning * into claimed;

  return next claimed;
end;
$function$;

revoke all on function public.claim_website_audit_job(text) from public, anon, authenticated;
grant execute on function public.claim_website_audit_job(text) to service_role;
