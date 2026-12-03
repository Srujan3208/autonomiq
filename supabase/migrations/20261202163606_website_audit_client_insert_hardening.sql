-- Clients may enqueue audits, but only the service worker may write execution results.
drop policy if exists website_audit_jobs_insert_own on public.website_audit_jobs;
create policy website_audit_jobs_insert_own
on public.website_audit_jobs for insert to authenticated
with check (
  user_id = (select auth.uid())
  and status = 'queued'
  and progress = 0
  and stage = 'queued'
  and result is null
  and error is null
  and report_path is null
  and report_file_name is null
  and attempt_count = 0
  and max_attempts = 2
  and lease_expires_at is null
  and started_at is null
  and finished_at is null
  and (
    exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = (select auth.uid()))
    or private.has_workspace_role(workspace_id, array['owner','admin','editor']::public.workspace_role[])
  )
);
