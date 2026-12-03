-- Prevent unsafe dead-letter retries until workflow definitions and user-owned
-- provider credentials are valid for the original run actor.
create or replace function private.retry_workflow_run_impl(p_run_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
 v_user uuid := auth.uid();
 v_run public.workflow_runs%rowtype;
 v_definition jsonb;
 v_validation jsonb;
 v_node jsonb;
 v_integration_id uuid;
 v_action text;
 v_integration public.integrations%rowtype;
 v_credential public.integration_credentials%rowtype;
 v_required_scope text;
 v_rows integer;
begin
 if v_user is null then raise exception 'authentication required' using errcode='42501'; end if;
 select * into v_run from public.workflow_runs where id=p_run_id;
 if not found then raise exception 'run not found' using errcode='P0002'; end if;
 if not private.has_workspace_role(v_run.workspace_id,array['owner'::public.workspace_role,'admin'::public.workspace_role,'editor'::public.workspace_role]) then
  raise exception 'workspace editor permission required' using errcode='42501';
 end if;
 if v_run.status::text not in ('failed','cancelled') then
  raise exception 'only failed or cancelled runs can be retried (run is %)',v_run.status using errcode='22023';
 end if;
 select definition into v_definition from public.workflow_versions where workflow_id=v_run.workflow_id and version=v_run.workflow_version;
 if v_definition is null then select definition into v_definition from public.workflows where id=v_run.workflow_id and workspace_id=v_run.workspace_id; end if;
 if v_definition is null or case when jsonb_typeof(v_definition->'nodes')='array' then jsonb_array_length(v_definition->'nodes')=0 else true end then
  raise exception 'workflow cannot be retried: it has no nodes; repair and publish a valid workflow first' using errcode='22023';
 end if;
 v_validation:=private.validate_workflow_definition_impl(v_definition);
 if coalesce((v_validation->>'valid')::boolean,false) is not true then
  raise exception 'workflow cannot be retried until validation passes: %',left(coalesce(v_validation->>'errors','invalid workflow'),500) using errcode='22023';
 end if;
 for v_node in select value from jsonb_array_elements(v_definition->'nodes')
  where coalesce(value->'data'->>'category',value->>'type','')='integration' or coalesce(value->>'type','')='integration'
 loop
  v_integration_id:=nullif(v_node->'data'->'config'->>'integrationId','')::uuid;
  v_action:=coalesce(v_node->'data'->'config'->>'action','');
  if v_integration_id is null then raise exception 'workflow cannot be retried: integration node % has no integration selected',coalesce(v_node->>'id','unknown') using errcode='22023'; end if;
  select * into v_integration from public.integrations where id=v_integration_id and workspace_id=v_run.workspace_id and status='connected';
  if not found then raise exception 'workflow cannot be retried: integration % is not connected in this workspace',v_integration_id using errcode='22023'; end if;
  select * into v_credential from public.integration_credentials
   where integration_id=v_integration_id and workspace_id=v_run.workspace_id and revoked_at is null
   and (sharing_scope='workspace' or (v_run.requested_by is not null and owner_user_id=v_run.requested_by))
   order by created_at desc limit 1;
  if not found then raise exception 'workflow cannot be retried: no credential is available to the run owner for integration %',v_integration.provider using errcode='22023'; end if;
  v_required_scope:=case
   when v_integration.provider='google' and v_action in ('gmail.search','gmail.get','gmail.digest','gmail.reply') then 'https://www.googleapis.com/auth/gmail.readonly'
   when v_integration.provider='google' and v_action in ('gmail.send','gmail.reply') then 'https://www.googleapis.com/auth/gmail.send'
   when v_integration.provider='google' and v_action='drive.search' then 'https://www.googleapis.com/auth/drive.metadata.readonly'
   when v_integration.provider='google' and v_action='drive.upload' then 'https://www.googleapis.com/auth/drive.file'
   when v_integration.provider='google' and v_action in ('calendar.list','calendar.create') then 'https://www.googleapis.com/auth/calendar.events'
   when v_integration.provider='microsoft' and v_action in ('outlook.search','outlook.get') then 'Mail.Read'
   when v_integration.provider='microsoft' and v_action='mail.send' then 'Mail.Send'
   when v_integration.provider='microsoft' and v_action='outlook.reply' then 'Mail.ReadWrite'
   when v_integration.provider='microsoft' and v_action in ('outlook.calendar.list','outlook.calendar.create') then 'Calendars.ReadWrite'
   when v_integration.provider='microsoft' and v_action in ('onedrive.search','onedrive.upload') then 'Files.ReadWrite'
   else null end;
  if v_required_scope is not null and not (v_credential.scopes @> array[v_required_scope]::text[]) then
   raise exception 'workflow cannot be retried: reconnect % and grant % before retrying',v_integration.provider,v_required_scope using errcode='22023';
  end if;
  if v_integration.provider='google' and v_action='gmail.reply' and not (v_credential.scopes @> array['https://www.googleapis.com/auth/gmail.send']::text[]) then
   raise exception 'workflow cannot be retried: reconnect Google and grant Gmail send before retrying' using errcode='22023';
  end if;
 end loop;
 perform 1 from public.workflow_jobs where run_id=p_run_id and job_type='workflow_execution' for update;
 select * into v_run from public.workflow_runs where id=p_run_id for update;
 update public.workflow_jobs set status='queued',attempts=0,available_at=now(),locked_at=null,locked_by=null,heartbeat_at=null,lease_expires_at=null,last_error=null,updated_at=now()
  where run_id=v_run.id and job_type='workflow_execution';
 get diagnostics v_rows=row_count;
 if v_rows=0 then raise exception 'no job found for this run' using errcode='P0002'; end if;
 update public.workflow_runs set status='queued',error=null,finished_at=null where id=v_run.id;
 update public.workflow_dead_letters set replayed_at=now(),replayed_by=v_user where run_id=v_run.id and replayed_at is null;
 insert into public.audit_events(workspace_id,actor_id,action,resource_type,resource_id,metadata)
 values(v_run.workspace_id,v_user,'workflow_run.retry','workflow_run',v_run.id::text,jsonb_build_object('preflight','passed','resumes_from_checkpoints',true));
 return jsonb_build_object('id',v_run.id,'status','queued','resumes_from_checkpoints',true,'preflight','passed');
end
$function$;
