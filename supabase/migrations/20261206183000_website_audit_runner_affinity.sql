ALTER TABLE public.website_audit_jobs
  ADD COLUMN IF NOT EXISTS runner_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.website_audit_jobs'::regclass
      AND conname = 'website_audit_jobs_runner_id_check'
  ) THEN
    ALTER TABLE public.website_audit_jobs
      ADD CONSTRAINT website_audit_jobs_runner_id_check
      CHECK (runner_id IS NULL OR runner_id IN ('github-actions', 'browserless'));
  END IF;
END
$$;

COMMENT ON COLUMN public.website_audit_jobs.runner_id IS
  'Pins a website audit to the browser runner that first claimed it, preventing cross-runner cursor and report corruption.';

CREATE INDEX IF NOT EXISTS idx_website_audit_jobs_runner_queue
  ON public.website_audit_jobs (runner_id, status, next_attempt_at, created_at);

UPDATE public.website_audit_jobs
SET runner_id = 'browserless'
WHERE runner_id IS NULL
  AND status IN ('queued', 'running')
  AND jsonb_typeof(options->'_auditCursor') = 'object';

CREATE OR REPLACE FUNCTION public.claim_website_audit_job(p_runner_id text)
RETURNS SETOF public.website_audit_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'vault', 'pg_temp'
AS $function$
DECLARE
  claimed public.website_audit_jobs;
BEGIN
  IF p_runner_id NOT IN ('github-actions', 'browserless') THEN
    RAISE EXCEPTION 'Unsupported browser runner' USING errcode = '42501';
  END IF;

  DELETE FROM vault.secrets s
  USING public.website_audit_jobs j
  WHERE j.auth_session_id = s.id
    AND j.auth_session_expires_at <= now()
    AND (j.status = 'queued' OR (j.status = 'running' AND j.lease_expires_at < now()));

  UPDATE public.website_audit_jobs
  SET auth_session_id = NULL,
      auth_session_expires_at = NULL,
      status = 'awaiting_credentials',
      stage = 'awaiting_credentials',
      progress = 20,
      attempt_count = 0,
      lease_expires_at = NULL,
      error = jsonb_build_object(
        'code', 'AUTH_SESSION_EXPIRED',
        'message', 'The secure login handoff expired. Please enter your website credentials again.'
      ),
      updated_at = now()
  WHERE auth_session_id IS NOT NULL
    AND auth_session_expires_at <= now()
    AND (status = 'queued' OR (status = 'running' AND lease_expires_at < now()));

  SELECT j.* INTO claimed
  FROM public.website_audit_jobs j
  WHERE j.attempt_count < j.max_attempts
    AND j.next_attempt_at <= now()
    AND (j.status = 'queued' OR (j.status = 'running' AND j.lease_expires_at < now()))
    AND (
      (
        p_runner_id = 'browserless'
        AND (
          j.runner_id = 'browserless'
          OR (
            j.runner_id IS NULL
            AND EXISTS (
              SELECT 1
              FROM public.integrations i
              JOIN public.integration_credentials c ON c.integration_id = i.id
              JOIN public.website_audit_runner_status rs ON rs.id = 'browserless'
              WHERE i.workspace_id = j.workspace_id
                AND i.provider = 'browserless'
                AND i.status = 'connected'
                AND c.revoked_at IS NULL
                AND c.vault_secret_id IS NOT NULL
                AND (c.sharing_scope = 'workspace' OR c.owner_user_id = j.user_id)
                AND rs.last_seen_at > now() - interval '5 minutes'
            )
          )
        )
      )
      OR (
        p_runner_id = 'github-actions'
        AND (
          j.runner_id = 'github-actions'
          OR (
            j.runner_id IS NULL
            AND NOT EXISTS (
              SELECT 1
              FROM public.integrations i
              JOIN public.integration_credentials c ON c.integration_id = i.id
              JOIN public.website_audit_runner_status rs ON rs.id = 'browserless'
              WHERE i.workspace_id = j.workspace_id
                AND i.provider = 'browserless'
                AND i.status = 'connected'
                AND c.revoked_at IS NULL
                AND c.vault_secret_id IS NOT NULL
                AND (c.sharing_scope = 'workspace' OR c.owner_user_id = j.user_id)
                AND rs.last_seen_at > now() - interval '5 minutes'
            )
          )
        )
      )
    )
  ORDER BY j.created_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.website_audit_jobs
  SET runner_id = COALESCE(runner_id, p_runner_id),
      status = 'running',
      stage = CASE
        WHEN jsonb_typeof(options->'_auditCursor') = 'object'
          AND options->'_auditCursor'->>'phase' IN ('tablet', 'mobile')
          THEN 'checking_responsive'
        WHEN jsonb_typeof(options->'_auditCursor') = 'object'
          THEN 'discovering_pages'
        ELSE 'launching_browser'
      END,
      progress = CASE
        WHEN jsonb_typeof(options->'_auditCursor') = 'object'
          THEN greatest(coalesce(progress, 0), 5)
        ELSE 5
      END,
      attempt_count = attempt_count + 1,
      started_at = coalesce(started_at, now()),
      lease_expires_at = now() + interval '5 minutes',
      updated_at = now()
  WHERE id = claimed.id
  RETURNING * INTO claimed;

  RETURN NEXT claimed;
END;
$function$;
