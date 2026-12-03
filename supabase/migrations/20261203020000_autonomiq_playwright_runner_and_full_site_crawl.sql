-- Route Website Lab jobs to the real Playwright/Chromium runner.
-- The previous 15-second Edge Function poll performed HTTP-only checks and
-- could incorrectly report a browser audit as completed.
do $$
declare existing_id bigint;
begin
  select jobid into existing_id
  from cron.job
  where jobname = 'autonomiq-website-audit-dispatch';
  if existing_id is not null then
    perform cron.unschedule(existing_id);
  end if;
end $$;

create or replace function public.claim_website_audit_job()
returns setof public.website_audit_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  claimed public.website_audit_jobs;
begin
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
      lease_expires_at = now() + interval '30 minutes',
      updated_at = now()
  where id = claimed.id
  returning * into claimed;

  return next claimed;
end;
$$;

revoke all on function public.claim_website_audit_job() from public, anon, authenticated;
grant execute on function public.claim_website_audit_job() to service_role;
