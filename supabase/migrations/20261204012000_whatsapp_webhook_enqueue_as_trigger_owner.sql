create or replace function private.record_whatsapp_webhook_delivery_and_enqueue(
  p_workspace_id uuid,
  p_trigger_id uuid,
  p_event_id text,
  p_payload jsonb,
  p_workflow_id uuid,
  p_workflow_version integer
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_trigger public.workflow_triggers%rowtype;
  v_delivery public.webhook_deliveries%rowtype;
  v_run public.workflow_runs%rowtype;
begin
  if p_event_id is null or length(p_event_id)=0 or length(p_event_id)>250 then
    raise exception 'Invalid WhatsApp event id' using errcode='22023';
  end if;
  select t.* into v_trigger
  from public.workflow_triggers t
  join public.workflows w on w.id=t.workflow_id and w.workspace_id=t.workspace_id
  where t.id=p_trigger_id and t.workspace_id=p_workspace_id and t.workflow_id=p_workflow_id
    and t.trigger_type='webhook' and t.enabled
    and t.event_name='whatsapp.message.received'
    and t.config->>'provider'='whatsapp' and t.config->>'event'='message.received'
    and w.status::text='active' and w.current_version=p_workflow_version
    and t.created_by is not null
  for update of t;
  if not found then
    raise exception 'WhatsApp workflow trigger is not active or authorized' using errcode='42501';
  end if;
  insert into public.webhook_deliveries(workspace_id,trigger_id,event_id,status,payload)
  values(p_workspace_id,p_trigger_id,p_event_id,'received',coalesce(p_payload,'{}'::jsonb))
  on conflict(workspace_id,event_id) do nothing returning * into v_delivery;
  if v_delivery.id is null then
    select * into v_delivery from public.webhook_deliveries where workspace_id=p_workspace_id and event_id=p_event_id;
    select id,status into v_run.id,v_run.status from public.workflow_runs
    where workspace_id=p_workspace_id and trigger_type='webhook' and input->>'eventId'=p_event_id
    order by created_at desc limit 1;
    return jsonb_build_object('delivery_id',v_delivery.id,'run_id',v_run.id,
      'status',coalesce(v_run.status::text,v_delivery.status),'duplicate',true);
  end if;
  insert into public.workflow_runs(workspace_id,workflow_id,workflow_version,status,trigger_type,input,requested_by)
  values(p_workspace_id,p_workflow_id,p_workflow_version,'queued','webhook',
    coalesce(p_payload,'{}'::jsonb)||jsonb_build_object('eventId',p_event_id),v_trigger.created_by)
  returning * into v_run;
  update public.webhook_deliveries set status='queued',processed_at=now() where id=v_delivery.id;
  return jsonb_build_object('delivery_id',v_delivery.id,'run_id',v_run.id,'status','queued','duplicate',false);
end;
$function$;

create or replace function public.record_whatsapp_webhook_delivery_and_enqueue(
  p_workspace_id uuid,p_trigger_id uuid,p_event_id text,p_payload jsonb,p_workflow_id uuid,p_workflow_version integer
) returns jsonb language sql security definer set search_path = ''
as $function$
  select private.record_whatsapp_webhook_delivery_and_enqueue(
    p_workspace_id,p_trigger_id,p_event_id,p_payload,p_workflow_id,p_workflow_version
  );
$function$;
revoke all on function public.record_whatsapp_webhook_delivery_and_enqueue(uuid,uuid,text,jsonb,uuid,integer) from public, anon, authenticated;
grant execute on function public.record_whatsapp_webhook_delivery_and_enqueue(uuid,uuid,text,jsonb,uuid,integer) to service_role;
