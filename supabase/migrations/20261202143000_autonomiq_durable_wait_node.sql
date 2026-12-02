-- AUTONOMIQ durable Wait/Delay node.
-- The worker checkpoints the wait node, atomically releases its lease, and requeues
-- the run for the requested resume time. It never sleeps inside an Edge Function.

insert into public.node_definitions(key,label,category,description,aliases,enabled,config_schema,output_schema,side_effect_class,retry_safe,timeout_ms,sort_order)
values(
 'wait','Wait / Delay','wait','Pause this workflow and resume it later using the durable queue.',
 array['wait','delay'],true,
 '{"type":"object","required":["seconds"],"properties":{"seconds":{"type":"integer","minimum":1,"maximum":2592000}}}'::jsonb,
 '{"type":"object","properties":{"resumed":{"type":"boolean"}}}'::jsonb,
 'none',true,30000,75
)
on conflict(key) do update set
 label=excluded.label,category=excluded.category,description=excluded.description,aliases=excluded.aliases,
 enabled=true,disabled_reason=null,config_schema=excluded.config_schema,output_schema=excluded.output_schema,
 side_effect_class='none',retry_safe=true,timeout_ms=30000,sort_order=75,updated_at=now();

create or replace function public.defer_workflow_run_owned(
 p_job_id uuid,
 p_worker_id text,
 p_resume_at timestamptz
) returns text
language plpgsql
security definer
set search_path=''
as $function$
declare v_job public.workflow_jobs%rowtype;
begin
 if p_worker_id is null or length(p_worker_id)<8 or length(p_worker_id)>128 then
  raise exception 'invalid worker id' using errcode='22023';
 end if;
 if p_resume_at is null or p_resume_at<=now() or p_resume_at>now()+interval '30 days' then
  raise exception 'wait resume time must be in the next 30 days' using errcode='22023';
 end if;
 select * into v_job from public.workflow_jobs where id=p_job_id for update;
 if not found then return 'missing'; end if;
 if v_job.status<>'processing' or v_job.locked_by<>p_worker_id or v_job.lease_expires_at<=now() then
  return 'lease_lost';
 end if;
 update public.workflow_jobs
 set status='queued',available_at=p_resume_at,attempts=greatest(0,attempts-1),
     locked_at=null,locked_by=null,heartbeat_at=null,lease_expires_at=null,updated_at=now()
 where id=p_job_id and locked_by=p_worker_id and status='processing';
 if not found then return 'lease_lost'; end if;
 update public.workflow_runs
 set status='queued',error=null,finished_at=null
 where id=v_job.run_id and workspace_id=v_job.workspace_id and status='running';
 if not found then raise exception 'workflow run state conflict while deferring'; end if;
 return 'deferred';
end
$function$;

revoke all on function public.defer_workflow_run_owned(uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.defer_workflow_run_owned(uuid,text,timestamptz) to service_role;

do $patch$
declare v_def text; v_original text;
begin
 v_def:=pg_get_functiondef('private.validate_workflow_definition_impl(jsonb)'::regprocedure);
 v_original:=v_def;
 v_def:=replace(v_def,
 $old$      if v_def.key = 'document' then$old$,
 $new$      if v_def.key = 'wait' then
        if not (case
          when coalesce(v_cfg->>'seconds','') ~ '^[0-9]+$' then
            case when (v_cfg->>'seconds')::numeric between 1 and 2592000 then true else false end
          else false
        end) then
          v_errors := v_errors || format('Node "%s" wait seconds must be an integer between 1 and 2592000',v_id);
        end if;
      end if;
      if v_def.key = 'document' then$new$);
 if v_def=v_original then raise exception 'Wait validator insertion point not found'; end if;
 execute v_def;
end
$patch$;
