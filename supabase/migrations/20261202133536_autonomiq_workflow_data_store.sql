-- Workspace-isolated JSONB data store for automation workflows.
create table if not exists public.workflow_data_records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  collection text not null check (collection ~ '^[a-z][a-z0-9_-]{0,62}$'),
  data jsonb not null check (jsonb_typeof(data)='object') check (pg_column_size(data)<=65536),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists workflow_data_records_workspace_collection_created_idx on public.workflow_data_records(workspace_id,collection,created_at desc);
create index if not exists workflow_data_records_data_gin_idx on public.workflow_data_records using gin(data jsonb_path_ops);
create index if not exists workflow_data_records_created_by_idx on public.workflow_data_records(created_by) where created_by is not null;

do $constraint$
begin
 if not exists(select 1 from pg_constraint where conrelid='public.workflow_data_records'::regclass and conname='workflow_data_records_data_size_check') then
  alter table public.workflow_data_records add constraint workflow_data_records_data_size_check check (pg_column_size(data)<=65536);
 end if;
end
$constraint$;

alter table public.workflow_data_records enable row level security;
drop policy if exists workflow_data_records_read_members on public.workflow_data_records;
create policy workflow_data_records_read_members on public.workflow_data_records for select to authenticated
 using (private.has_workspace_role(workspace_id,array['owner','admin','editor','viewer']::public.workspace_role[]));
drop policy if exists workflow_data_records_insert_editors on public.workflow_data_records;
create policy workflow_data_records_insert_editors on public.workflow_data_records for insert to authenticated
 with check (private.has_workspace_role(workspace_id,array['owner','admin','editor']::public.workspace_role[]) and (created_by is null or created_by=(select auth.uid())));
drop policy if exists workflow_data_records_update_editors on public.workflow_data_records;
create policy workflow_data_records_update_editors on public.workflow_data_records for update to authenticated
 using (private.has_workspace_role(workspace_id,array['owner','admin','editor']::public.workspace_role[]))
 with check (private.has_workspace_role(workspace_id,array['owner','admin','editor']::public.workspace_role[]));
drop policy if exists workflow_data_records_delete_admins on public.workflow_data_records;
create policy workflow_data_records_delete_admins on public.workflow_data_records for delete to authenticated
 using (private.has_workspace_role(workspace_id,array['owner','admin']::public.workspace_role[]));
grant select,insert,update,delete on public.workflow_data_records to authenticated;

create or replace function private.set_workflow_data_record_updated_at()
returns trigger language plpgsql set search_path=''
as $function$
begin new.updated_at:=now(); return new; end
$function$;
drop trigger if exists workflow_data_records_updated_at on public.workflow_data_records;
create trigger workflow_data_records_updated_at before update on public.workflow_data_records
for each row execute function private.set_workflow_data_record_updated_at();

update public.node_definitions
set config_schema='{
 "type":"object",
 "properties":{
  "operation":{"type":"string","enum":["select","insert","update","delete"]},
  "collection":{"type":"string","pattern":"^[a-z][a-z0-9_-]{0,62}$","maxLength":63},
  "mapping":{"type":"object"},"data":{"type":"object"},"records":{"type":"array","maxItems":100},
  "filters":{"type":"object"},"id":{"type":"string","format":"uuid"},
  "limit":{"type":"integer","minimum":1,"maximum":500}
 }
}'::jsonb,updated_at=now()
where key='database';

do $patch$
declare v_def text;
begin
 v_def:=pg_get_functiondef('private.validate_workflow_definition_impl(jsonb)'::regprocedure);
 if position($needle$coalesce(jsonb_typeof(v_cfg->'filters'),'')='object'$needle$ in v_def)=0 then
  v_def:=replace(v_def,
   $old$if v_cfg->>'operation' in ('update','delete') and not (v_cfg ? 'id' or (jsonb_typeof(v_cfg->'filters')='object' and v_cfg->'filters'<>'{}'::jsonb)) then$old$,
   $new$if v_cfg->>'operation' in ('update','delete') and not (v_cfg ? 'id' or (coalesce(jsonb_typeof(v_cfg->'filters'),'')='object' and v_cfg->'filters'<>'{}'::jsonb)) then$new$);
  execute v_def;
 end if;
end
$patch$;
