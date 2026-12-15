-- AUTONOMIQ universal artifact and upload foundation.
create table if not exists public.workspace_artifacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('generated','upload','research_image','video')),
  file_name text not null,
  mime_type text not null,
  storage_path text,
  byte_size bigint not null default 0 check (byte_size >= 0),
  status text not null default 'ready' check (status in ('queued','processing','ready','failed','delivered')),
  provider text,
  provider_job_id text,
  source_url text,
  metadata jsonb not null default '{}'::jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists workspace_artifacts_workspace_created_idx
  on public.workspace_artifacts(workspace_id, created_at desc);
create index if not exists workspace_artifacts_provider_job_idx
  on public.workspace_artifacts(provider_job_id) where provider_job_id is not null;
alter table public.workspace_artifacts enable row level security;
drop policy if exists workspace_artifacts_select on public.workspace_artifacts;
create policy workspace_artifacts_select on public.workspace_artifacts for select to authenticated
using (exists (select 1 from public.workspaces w where w.id = workspace_artifacts.workspace_id and w.owner_id = auth.uid()) or exists (select 1 from public.workspace_members wm where wm.workspace_id = workspace_artifacts.workspace_id and wm.user_id = auth.uid() and wm.accepted_at is not null));
drop policy if exists workspace_artifacts_insert on public.workspace_artifacts;
create policy workspace_artifacts_insert on public.workspace_artifacts for insert to authenticated
with check (created_by = auth.uid() and (exists (select 1 from public.workspaces w where w.id = workspace_artifacts.workspace_id and w.owner_id = auth.uid()) or exists (select 1 from public.workspace_members wm where wm.workspace_id = workspace_artifacts.workspace_id and wm.user_id = auth.uid() and wm.accepted_at is not null)));
drop policy if exists workspace_artifacts_update on public.workspace_artifacts;
create policy workspace_artifacts_update on public.workspace_artifacts for update to authenticated
using (exists (select 1 from public.workspaces w where w.id = workspace_artifacts.workspace_id and w.owner_id = auth.uid()) or exists (select 1 from public.workspace_members wm where wm.workspace_id = workspace_artifacts.workspace_id and wm.user_id = auth.uid() and wm.accepted_at is not null))
with check (exists (select 1 from public.workspaces w where w.id = workspace_artifacts.workspace_id and w.owner_id = auth.uid()) or exists (select 1 from public.workspace_members wm where wm.workspace_id = workspace_artifacts.workspace_id and wm.user_id = auth.uid() and wm.accepted_at is not null));
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('autonomiq-artifacts','autonomiq-artifacts',false,52428800,
  array['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm','video/quicktime','application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation','text/plain','text/csv','application/json'])
on conflict (id) do update set public=false, file_size_limit=52428800;
drop policy if exists autonomiq_artifacts_read on storage.objects;
create policy autonomiq_artifacts_read on storage.objects for select to authenticated
using (bucket_id='autonomiq-artifacts' and ((storage.foldername(name))[1] in (select w.id::text from public.workspaces w where w.owner_id=auth.uid()) or (storage.foldername(name))[1] in (select wm.workspace_id::text from public.workspace_members wm where wm.user_id=auth.uid() and wm.accepted_at is not null)));
drop policy if exists autonomiq_artifacts_insert on storage.objects;
create policy autonomiq_artifacts_insert on storage.objects for insert to authenticated
with check (bucket_id='autonomiq-artifacts' and ((storage.foldername(name))[1] in (select w.id::text from public.workspaces w where w.owner_id=auth.uid()) or (storage.foldername(name))[1] in (select wm.workspace_id::text from public.workspace_members wm where wm.user_id=auth.uid() and wm.accepted_at is not null)));
drop policy if exists autonomiq_artifacts_delete on storage.objects;
create policy autonomiq_artifacts_delete on storage.objects for delete to authenticated
using (bucket_id='autonomiq-artifacts' and ((storage.foldername(name))[1] in (select w.id::text from public.workspaces w where w.owner_id=auth.uid()) or (storage.foldername(name))[1] in (select wm.workspace_id::text from public.workspace_members wm where wm.user_id=auth.uid() and wm.accepted_at is not null)));

-- New public-schema tables are not automatically exposed through the Data API.
grant select, insert, update on public.workspace_artifacts to authenticated;
drop policy if exists autonomiq_artifacts_update on storage.objects;
create policy autonomiq_artifacts_update on storage.objects for update to authenticated
using (bucket_id='autonomiq-artifacts' and ((storage.foldername(name))[1] in (select w.id::text from public.workspaces w where w.owner_id=auth.uid()) or (storage.foldername(name))[1] in (select wm.workspace_id::text from public.workspace_members wm where wm.user_id=auth.uid() and wm.accepted_at is not null)))
with check (bucket_id='autonomiq-artifacts' and ((storage.foldername(name))[1] in (select w.id::text from public.workspaces w where w.owner_id=auth.uid()) or (storage.foldername(name))[1] in (select wm.workspace_id::text from public.workspace_members wm where wm.user_id=auth.uid() and wm.accepted_at is not null)));

-- Atomic per-user/workspace media rate limiter (service-role only).
create table if not exists public.media_studio_rate_limits (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0,
  primary key (workspace_id,user_id,action)
);
alter table public.media_studio_rate_limits enable row level security;
revoke all on public.media_studio_rate_limits from anon, authenticated;
grant select,insert,update,delete on public.media_studio_rate_limits to service_role;
create or replace function public.consume_media_studio_rate_limit(
  p_workspace_id uuid,p_user_id uuid,p_action text,p_limit integer,p_window_seconds integer
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare current_row public.media_studio_rate_limits%rowtype;
begin
  insert into public.media_studio_rate_limits(workspace_id,user_id,action,window_started_at,request_count)
  values(p_workspace_id,p_user_id,p_action,now(),1)
  on conflict(workspace_id,user_id,action) do update
    set window_started_at=case when media_studio_rate_limits.window_started_at <= now()-make_interval(secs=>greatest(1,p_window_seconds)) then now() else media_studio_rate_limits.window_started_at end,
        request_count=case when media_studio_rate_limits.window_started_at <= now()-make_interval(secs=>greatest(1,p_window_seconds)) then 1 else media_studio_rate_limits.request_count+1 end
  returning * into current_row;
  return jsonb_build_object(
    'allowed',current_row.request_count <= greatest(1,p_limit),
    'request_count',current_row.request_count,
    'limit',greatest(1,p_limit),
    'reset_at',current_row.window_started_at+make_interval(secs=>greatest(1,p_window_seconds))
  );
end;
$$;
revoke all on function public.consume_media_studio_rate_limit(uuid,uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.consume_media_studio_rate_limit(uuid,uuid,text,integer,integer) to service_role;
