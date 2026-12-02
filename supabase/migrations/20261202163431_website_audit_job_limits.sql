-- Prevent browser-audit queue abuse with per-user transactional limits.
create or replace function private.enforce_website_audit_job_limits()
returns trigger
language plpgsql
set search_path = public, private, pg_temp
as $$
declare
  active_count integer;
  hourly_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));

  select count(*) into active_count
  from public.website_audit_jobs
  where user_id = new.user_id and status in ('queued','running');

  if active_count >= 2 then
    raise exception 'Website audit limit reached: only two active audits are allowed per user.'
      using errcode = 'P0001';
  end if;

  select count(*) into hourly_count
  from public.website_audit_jobs
  where user_id = new.user_id and created_at > now() - interval '1 hour';

  if hourly_count >= 8 then
    raise exception 'Website audit hourly limit reached. Try again later.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_website_audit_job_limits() from public, anon, authenticated;
drop trigger if exists website_audit_job_limits_before_insert on public.website_audit_jobs;
create trigger website_audit_job_limits_before_insert
before insert on public.website_audit_jobs
for each row execute function private.enforce_website_audit_job_limits();
