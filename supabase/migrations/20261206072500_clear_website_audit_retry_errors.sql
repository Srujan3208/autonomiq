CREATE OR REPLACE FUNCTION public.claim_website_audit_job(p_runner_id text)
 RETURNS SETOF public.website_audit_jobs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault', 'pg_temp'
AS $function$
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
          and c.revoked_at is null
          and c.vault_secret_id is not null
          and (c.sharing_scope = 'workspace' or c.owner_user_id = j.user_id)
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
      lease_expires_at = now() + interval '5 minutes',
      error = null,
      updated_at = now()
  where id = claimed.id
  returning * into claimed;

  return next claimed;
end;
$function$;