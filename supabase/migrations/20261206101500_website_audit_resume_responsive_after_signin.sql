CREATE OR REPLACE FUNCTION public.create_website_audit_auth_session_internal(
  p_job_id uuid,
  p_user_id uuid,
  p_login_url text,
  p_username text,
  p_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_job public.website_audit_jobs;
  v_target_host text;
  v_login_host text;
  v_secret_id uuid;
  v_now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_preserve_checkpoint boolean := false;
  v_expires_at timestamptz := now() + interval '60 minutes';
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'User identity is required' USING errcode = '22023';
  END IF;
  IF p_username IS NULL OR length(trim(p_username)) = 0 OR length(p_username) > 320 THEN
    RAISE EXCEPTION 'Enter a valid username or email address' USING errcode = '22023';
  END IF;
  IF p_password IS NULL OR length(p_password) = 0 OR length(p_password) > 256 THEN
    RAISE EXCEPTION 'Enter a valid password' USING errcode = '22023';
  END IF;
  IF p_login_url IS NULL OR length(p_login_url) > 2048
     OR p_login_url !~* '^https?://[^/?#]+(:80|:443)?(/|$)'
     OR p_login_url ~ '@' THEN
    RAISE EXCEPTION 'Enter a valid public website login URL' USING errcode = '22023';
  END IF;

  SELECT * INTO v_job
  FROM public.website_audit_jobs
  WHERE id = p_job_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Website audit not found' USING errcode = 'P0002';
  END IF;
  IF v_job.status <> 'awaiting_credentials' THEN
    RAISE EXCEPTION 'This audit is not waiting for sign-in details' USING errcode = '55000';
  END IF;

  v_target_host := lower(split_part(split_part(regexp_replace(v_job.target_url, '^https?://', '', 'i'), '/', 1), ':', 1));
  v_login_host := lower(split_part(split_part(regexp_replace(p_login_url, '^https?://', '', 'i'), '/', 1), ':', 1));
  IF v_target_host = '' OR v_login_host = '' OR NOT (
    v_target_host = v_login_host
    OR v_target_host LIKE '%.' || v_login_host
    OR v_login_host LIKE '%.' || v_target_host
  ) THEN
    RAISE EXCEPTION 'For safety, the login page must belong to the same website host as the audit target' USING errcode = '22023';
  END IF;

  v_preserve_checkpoint := coalesce((v_job.options->>'_resumeExistingAuditAfterAuth')::boolean, false)
    AND jsonb_typeof(v_job.options->'_auditCursor') = 'object'
    AND jsonb_typeof(v_job.options->'_partialPages') = 'array';

  IF v_job.auth_session_id IS NOT NULL THEN
    DELETE FROM vault.secrets WHERE id = v_job.auth_session_id;
  END IF;

  v_secret_id := vault.create_secret(
    jsonb_build_object(
      'username', trim(p_username),
      'password', p_password,
      'loginUrl', p_login_url
    )::text,
    'website-audit-auth-' || v_job.id::text,
    'Single-use encrypted Website Lab login for job ' || v_job.id::text
  );

  UPDATE public.website_audit_jobs
  SET auth_session_id = v_secret_id,
      auth_session_expires_at = v_expires_at,
      status = 'queued',
      stage = CASE WHEN v_preserve_checkpoint THEN 'checking_responsive' ELSE 'queued' END,
      progress = CASE WHEN v_preserve_checkpoint THEN greatest(progress, 75) ELSE 0 END,
      error = NULL,
      attempt_count = 0,
      next_attempt_at = now(),
      lease_expires_at = NULL,
      started_at = NULL,
      finished_at = NULL,
      report_path = NULL,
      result = NULL,
      options = CASE
        WHEN v_preserve_checkpoint THEN
          jsonb_set(
            jsonb_set(
              coalesce(options, '{}'::jsonb) - '_resumeExistingAuditAfterAuth' - '_progressTokenHash',
              '{_auditStartedAt}',
              to_jsonb(v_now_ms),
              true
            ),
            '{_auditCursor}',
            jsonb_set(coalesce(options->'_auditCursor', '{}'::jsonb), '{auditStartedAt}', to_jsonb(v_now_ms), true),
            true
          )
        ELSE coalesce(options, '{}'::jsonb)
          - '_auditCursor'
          - '_partialPages'
          - '_partialElapsedMs'
          - '_auditStartedAt'
          - '_partialErrors'
          - '_partialFailedRequests'
          - '_partialAbortedRequests'
          - '_progressTokenHash'
          - '_progressScreenshotPaths'
          - '_resumeExistingAuditAfterAuth'
      END,
      updated_at = now(),
      events = coalesce(events, '[]'::jsonb) || jsonb_build_array(
        jsonb_build_object(
          'at', now(),
          'label', 'Secure sign-in received',
          'detail', CASE
            WHEN v_preserve_checkpoint THEN 'Encrypted sign-in details were accepted. Chromium is resuming the saved desktop evidence and continuing tablet and mobile screenshots.'
            ELSE 'Encrypted sign-in details were accepted. Chromium is resuming the audit from a clean checkpoint.'
          END,
          'status', 'done'
        )
      )
  WHERE id = v_job.id;

  RETURN jsonb_build_object('ok', true, 'expiresAt', v_expires_at, 'resumedExistingCheckpoint', v_preserve_checkpoint);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_website_audit_auth_session_internal(uuid, uuid, text, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_website_audit_auth_session_internal(uuid, uuid, text, text, text) TO service_role;
