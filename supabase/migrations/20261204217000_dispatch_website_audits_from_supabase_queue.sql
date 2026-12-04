create or replace function public.dispatch_website_audit_to_browserless()
returns trigger
language plpgsql
security definer
set search_path = 'public', 'vault', 'net', 'pg_temp'
as $function$
declare
  service_role_key text;
begin
  if new.status <> 'queued' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'queued' then
    return new;
  end if;

  if not exists (
    select 1
    from public.integrations i
    join public.integration_credentials c on c.integration_id = i.id
    where i.workspace_id = new.workspace_id
      and i.provider = 'browserless'
      and i.status = 'connected'
      and c.revoked_at is null
      and c.vault_secret_id is not null
      and (c.sharing_scope = 'workspace' or c.owner_user_id = new.user_id)
  ) then
    return new;
  end if;

  select decrypted_secret into service_role_key
  from vault.decrypted_secrets
  where id = 'ab51afaf-2692-4e47-ac85-60de2e9dad45'
  limit 1;

  if service_role_key is null then
    raise warning 'Website audit dispatch skipped: service key is unavailable in Vault';
    return new;
  end if;

  begin
    perform net.http_post(
      url := 'https://bfcqbiewvpngscjybosp.supabase.co/functions/v1/website-audit-browserless-worker',
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'apikey','sb_publishable_4q9PhWMD1x1goQ91z5oynA_RFLjSc8F',
        'Authorization','Bearer '||service_role_key
      ),
      body := jsonb_build_object('limit',1),
      timeout_milliseconds := 110000
    );
  exception when others then
    raise warning 'Website audit dispatch request failed: %', sqlstate;
  end;

  return new;
end;
$function$;

drop trigger if exists website_audit_browserless_dispatch on public.website_audit_jobs;
create trigger website_audit_browserless_dispatch
after insert or update of status on public.website_audit_jobs
for each row
when (new.status = 'queued')
execute function public.dispatch_website_audit_to_browserless();
