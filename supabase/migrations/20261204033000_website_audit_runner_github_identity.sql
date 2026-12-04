alter table public.website_audit_runner_status
  drop constraint if exists website_audit_runner_status_id_check;

alter table public.website_audit_runner_status
  add constraint website_audit_runner_status_id_check
  check (id = any (array['primary', 'github-actions']::text[]));
