create or replace function public.dispatch_website_audit_to_browserless()
returns trigger
language plpgsql
security definer
set search_path = 'public', 'vault', 'net', 'pg_temp'
as $function$
declare worker_token text;
begin
 if new.status <> 'queued' then return new; end if;
 if tg_op='UPDATE' and old.status='queued' then return new; end if;
 if not exists(select 1 from public.integrations i join public.integration_credentials c on c.integration_id=i.id where i.workspace_id=new.workspace_id and i.provider='browserless' and i.status='connected' and c.revoked_at is null and c.vault_secret_id is not null and (c.sharing_scope='workspace' or c.owner_user_id=new.user_id)) then return new; end if;
 select decrypted_secret into worker_token from vault.decrypted_secrets where name='autonomiq_browserless_worker_token' limit 1;
 if worker_token is null then raise warning 'Website audit dispatch skipped: worker token is unavailable in Vault'; return new; end if;
 begin
  perform net.http_post(url:='https://bfcqbiewvpngscjybosp.supabase.co/functions/v1/website-audit-browserless-worker',
   headers:=jsonb_build_object('Content-Type','application/json','apikey','sb_publishable_4q9PhWMD1x1goQ91z5oynA_RFLjSc8F','x-autonomiq-worker-token',worker_token),
   body:=jsonb_build_object('limit',1),timeout_milliseconds:=110000);
 exception when others then raise warning 'Website audit dispatch request failed: %',sqlstate; end;
 return new;
end;
$function$;

do $schedule$
declare existing_job bigint;
begin
 select jobid into existing_job from cron.job where jobname='website-audit-browserless-worker' limit 1;
 if existing_job is not null then perform cron.unschedule(existing_job); end if;
 perform cron.schedule('website-audit-browserless-worker','* * * * *',$command$
  select net.http_post(
   url:='https://bfcqbiewvpngscjybosp.supabase.co/functions/v1/website-audit-browserless-worker',
   headers:=jsonb_build_object('Content-Type','application/json','apikey','sb_publishable_4q9PhWMD1x1goQ91z5oynA_RFLjSc8F','x-autonomiq-worker-token',(select decrypted_secret from vault.decrypted_secrets where name='autonomiq_browserless_worker_token' limit 1)),
   body:=jsonb_build_object('limit',1),timeout_milliseconds:=110000
  );
 $command$);
end;
$schedule$;