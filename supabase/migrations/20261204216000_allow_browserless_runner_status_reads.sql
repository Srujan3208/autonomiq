drop policy if exists website_audit_runner_status_authenticated_read on public.website_audit_runner_status;
create policy website_audit_runner_status_authenticated_read
on public.website_audit_runner_status
for select
to authenticated
using (id = any (array['primary'::text, 'github-actions'::text, 'browserless'::text]));
