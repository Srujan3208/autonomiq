create or replace function public.claim_website_audit_job(p_runner_id text)
returns setof public.website_audit_jobs
language plpgsql
security definer
set search_path = 'public', 'vault', 'pg_temp'
as $function$
declare
  claimed public.website_audit_jobs;
begin
  if p_runner_id not in ('github-actions', 'browserless') then
    raise exception 'Unsupported browser runner' using errcode = '42501';
  end if;

  delete from vault.secrets s
  using public.website_audit_jobs j
  where j.auth_session_id = s.id
    and j.auth_session_expires_at <= now()
    and (j.status = 'queued' or (j.status = 'running' and j.lease_expires_at < now()));

  update public.website_audit_jobs
  set auth_session_id = null,
      auth_session_expires_at = null,
      status = 'awaiting_credentials',
      stage = 'awaiting_credentials',
      progress = 20,
      attempt_count = 0,
      lease_expires_at = null,
      error = jsonb_build_object('code','AUTH_SESSION_EXPIRED','message','The secure login handoff expired. Please enter your website credentials again.'),
      updated_at = now()
  where auth_session_id is not null
    and auth_session_expires_at <= now()
    and (status = 'queued' or (status = 'running' and lease_expires_at < now()));

  select * into claimed
  from public.website_audit_jobs j
  where j.attempt_count < j.max_attempts
    and j.next_attempt_at <= now()
    and (j.status = 'queued' or (j.status = 'running' and j.lease_expires_at < now()))
    and (
      p_runner_id <> 'browserless'
      or exists (
        select 1
        from public.integrations i
        join public.integration_credentials c on c.integration_id = i.id
        where i.workspace_id = j.workspace_id
          and i.provider = 'browserless'
          and i.status = 'connected'
          and i.connected_by = j.user_id
          and c.owner_user_id = j.user_id
          and c.revoked_at is null
          and c.vault_secret_id is not null
      )
    )
  order by j.created_at asc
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
    where status.id in ('browserless', 'github-actions', 'primary')
    order by status.last_seen_at desc nulls last
    limit 1
  ) as s;
$function$;

do $schedule$
declare
  existing_job bigint;
begin
  select jobid into existing_job from cron.job where jobname = 'website-audit-browserless-worker' limit 1;
  if existing_job is not null then
    perform cron.unschedule(existing_job);
  end if;
  perform cron.schedule(
    'website-audit-browserless-worker',
    '* * * * *',
    $command$
      select net.http_post(
        url := 'https://bfcqbiewvpngscjybosp.supabase.co/functions/v1/website-audit-browserless-worker',
        headers := jsonb_build_object(
          'Content-Type','application/json',
          'apikey','sb_publishable_4q9PhWMD1x1goQ91z5oynA_RFLjSc8F',
          'Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where id='ab51afaf-2692-4e47-ac85-60de2e9dad45')
        ),
        body := jsonb_build_object('limit',1),
        timeout_milliseconds := 110000
      );
    $command$
  );
end;
$schedule$;
