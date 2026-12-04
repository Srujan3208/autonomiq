create or replace function public.create_website_audit_auth_session(
  p_job_id uuid,
  p_login_url text,
  p_username text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_job public.website_audit_jobs;
  v_target_host text;
  v_login_host text;
  v_secret_id uuid;
  v_expires_at timestamptz := now() + interval '60 minutes';
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_username is null or length(trim(p_username)) = 0 or length(p_username) > 320 then
    raise exception 'Enter a valid username or email address' using errcode = '22023';
  end if;
  if p_password is null or length(p_password) = 0 or length(p_password) > 256 then
    raise exception 'Enter a valid password' using errcode = '22023';
  end if;
  if p_login_url is null or length(p_login_url) > 2048
     or p_login_url !~* '^https?://[^/?#]+(:80|:443)?(/|$)'
     or p_login_url ~ '@' then
    raise exception 'Enter a valid public website login URL' using errcode = '22023';
  end if;

  select * into v_job
  from public.website_audit_jobs
  where id = p_job_id and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'Website audit not found' using errcode = 'P0002';
  end if;
  if v_job.status <> 'awaiting_credentials' then
    raise exception 'This audit is not waiting for sign-in details' using errcode = '55000';
  end if;

  v_target_host := lower(split_part(split_part(regexp_replace(v_job.target_url, '^https?://', '', 'i'), '/', 1), ':', 1));
  v_login_host := lower(split_part(split_part(regexp_replace(p_login_url, '^https?://', '', 'i'), '/', 1), ':', 1));
  if v_target_host = '' or v_login_host = '' or not (
    v_target_host = v_login_host
    or v_target_host like '%.' || v_login_host
    or v_login_host like '%.' || v_target_host
  ) then
    raise exception 'For safety, the login page must belong to the same website host as the audit target' using errcode = '22023';
  end if;

  if v_job.auth_session_id is not null then
    delete from vault.secrets where id = v_job.auth_session_id;
  end if;

  v_secret_id := vault.create_secret(
    jsonb_build_object(
      'username', trim(p_username),
      'password', p_password,
      'loginUrl', p_login_url
    )::text,
    'website-audit-auth-' || v_job.id::text,
    'Single-use encrypted Website Lab login for job ' || v_job.id::text
  );

  update public.website_audit_jobs
  set auth_session_id = v_secret_id,
      auth_session_expires_at = v_expires_at,
      status = 'queued',
      stage = 'queued',
      progress = 0,
      error = null,
      attempt_count = 0,
      next_attempt_at = now(),
      lease_expires_at = null,
      started_at = null,
      finished_at = null,
      updated_at = now(),
      events = coalesce(events, '[]'::jsonb) || jsonb_build_array(
        jsonb_build_object(
          'at', now(),
          'label', 'Secure sign-in received',
          'detail', 'Encrypted sign-in details were accepted. Chromium is resuming the audit.',
          'status', 'done'
        )
      )
  where id = v_job.id;

  return jsonb_build_object('ok', true, 'expiresAt', v_expires_at);
end;
$function$;

create or replace function public.delete_own_website_audit_auth_session(p_job_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_secret_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select auth_session_id into v_secret_id
  from public.website_audit_jobs
  where id = p_job_id and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'Website audit not found' using errcode = 'P0002';
  end if;

  if v_secret_id is not null then
    delete from vault.secrets where id = v_secret_id;
  end if;

  update public.website_audit_jobs
  set auth_session_id = null,
      auth_session_expires_at = null,
      updated_at = now()
  where id = p_job_id and user_id = auth.uid();

  return true;
end;
$function$;

revoke all on function public.delete_own_website_audit_auth_session(uuid) from public, anon;
grant execute on function public.delete_own_website_audit_auth_session(uuid) to authenticated;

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
