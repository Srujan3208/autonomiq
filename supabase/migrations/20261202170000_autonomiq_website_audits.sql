-- Website audit jobs are owned by the requesting user and workspace.
create table if not exists public.website_audit_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  target_url text not null check (char_length(target_url) between 8 and 2048),
  status text not null default 'queued'
    check (status in ('queued','running','completed','failed','cancelled')),
  progress integer not null default 0 check (progress between 0 and 100),
  stage text not null default 'queued',
  options jsonb not null default '{}'::jsonb,
  result jsonb,
  error jsonb,
  report_path text,
  report_file_name text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists website_audit_jobs_user_created_idx
  on public.website_audit_jobs (user_id, created_at desc);
create index if not exists website_audit_jobs_queue_idx
  on public.website_audit_jobs (status, created_at)
  where status in ('queued','running');

alter table public.website_audit_jobs enable row level security;
grant select, insert on public.website_audit_jobs to authenticated;

drop policy if exists website_audit_jobs_select_own on public.website_audit_jobs;
create policy website_audit_jobs_select_own
  on public.website_audit_jobs for select to authenticated
  using (
    user_id = (select auth.uid())
    and (
      exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = (select auth.uid()))
      or private.has_workspace_role(workspace_id, array['owner','admin','editor','viewer']::public.workspace_role[])
    )
  );

drop policy if exists website_audit_jobs_insert_own on public.website_audit_jobs;
create policy website_audit_jobs_insert_own
  on public.website_audit_jobs for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (
      exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = (select auth.uid()))
      or private.has_workspace_role(workspace_id, array['owner','admin','editor']::public.workspace_role[])
    )
  );

drop policy if exists autonomiq_audit_report_owner_read on storage.objects;
create policy autonomiq_audit_report_owner_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'autonomiq-artifacts'
    and (storage.foldername(name))[2] = 'audits'
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and (
      exists (
        select 1 from public.workspaces w
        where w.id::text = (storage.foldername(name))[1]
          and w.owner_id = (select auth.uid())
      )
      or exists (
        select 1 from public.workspace_members m
        where m.workspace_id::text = (storage.foldername(name))[1]
          and m.user_id = (select auth.uid())
          and m.accepted_at is not null
      )
    )
  );
