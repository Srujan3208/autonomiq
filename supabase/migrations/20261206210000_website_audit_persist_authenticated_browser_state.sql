CREATE OR REPLACE FUNCTION public.persist_website_audit_browser_state_internal(
  p_job_id uuid,
  p_user_id uuid,
  p_auth_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_job public.website_audit_jobs;
  v_old_secret_id uuid;
  v_new_secret_id uuid;
BEGIN
  IF p_job_id IS NULL OR p_user_id IS NULL
     OR p_auth_payload IS NULL
     OR jsonb_typeof(p_auth_payload) <> 'object'
     OR jsonb_typeof(p_auth_payload->'browserState') <> 'object' THEN
    RAISE EXCEPTION 'A valid authenticated browser state is required' USING errcode = '22023';
  END IF;

  IF length(coalesce(p_auth_payload->>'username', '')) = 0
     OR length(coalesce(p_auth_payload->>'password', '')) = 0
     OR length(coalesce(p_auth_payload->>'loginUrl', '')) = 0 THEN
    RAISE EXCEPTION 'The encrypted sign-in handoff is incomplete' USING errcode = '22023';
  END IF;

  IF octet_length(p_auth_payload::text) > 131072 THEN
    RAISE EXCEPTION 'The authenticated browser state is too large to store safely' USING errcode = '22023';
  END IF;

  SELECT *
  INTO v_job
  FROM public.website_audit_jobs
  WHERE id = p_job_id
    AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Website audit not found' USING errcode = 'P0002';
  END IF;

  IF v_job.status <> 'running'
     OR v_job.auth_session_id IS NULL
     OR v_job.auth_session_expires_at IS NULL
     OR v_job.auth_session_expires_at <= now() THEN
    RAISE EXCEPTION 'The secure browser session is no longer active' USING errcode = '55000';
  END IF;

  v_old_secret_id := v_job.auth_session_id;
  v_new_secret_id := vault.create_secret(
    p_auth_payload::text,
    'website-audit-auth-' || v_job.id::text,
    'Encrypted authenticated browser state for Website Lab job ' || v_job.id::text
  );

  UPDATE public.website_audit_jobs
  SET auth_session_id = v_new_secret_id,
      updated_at = now()
  WHERE id = v_job.id
    AND user_id = p_user_id
    AND status = 'running';

  DELETE FROM vault.secrets
  WHERE id = v_old_secret_id;

  RETURN jsonb_build_object('ok', true, 'stored', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.persist_website_audit_browser_state_internal(uuid, uuid, jsonb)
  FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.persist_website_audit_browser_state_internal(uuid, uuid, jsonb)
  TO service_role;
