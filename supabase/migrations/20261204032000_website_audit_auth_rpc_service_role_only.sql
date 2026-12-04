revoke all on function public.create_website_audit_auth_session(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.delete_own_website_audit_auth_session(uuid) from public, anon, authenticated;

create or replace function public.create_website_audit_auth_session_internal(
  p_job_id uuid,
  p_user_id uuid,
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
  if p_user_id is null then
    raise exception 'User identity is required' using errcode = '22023';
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
  where id = p_job_id and user_id = p_user_id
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

revoke all on function public.create_website_audit_auth_session_internal(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.create_website_audit_auth_session_internal(uuid, uuid, text, text, text) to service_role;
