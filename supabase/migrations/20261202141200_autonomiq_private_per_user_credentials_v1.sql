-- AUTONOMIQ multi-tenant credential ownership and sharing.
-- Existing credentials remain private to the user who connected them.
alter table public.integration_credentials
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null,
  add column if not exists sharing_scope text not null default 'private';
update public.integration_credentials c
set owner_user_id = coalesce(c.owner_user_id, c.created_by, i.connected_by),
    sharing_scope = coalesce(c.sharing_scope, 'private')
from public.integrations i
where i.id = c.integration_id and c.owner_user_id is null;
alter table public.integration_credentials
  drop constraint if exists integration_credentials_sharing_scope_check;
alter table public.integration_credentials
  add constraint integration_credentials_sharing_scope_check
  check (sharing_scope in ('private','workspace'));

alter table public.integrations
  drop constraint if exists integrations_workspace_id_provider_external_account_id_key;
alter table public.integrations
  add constraint integrations_workspace_provider_account_owner_key
  unique (workspace_id, provider, external_account_id, connected_by);

alter table public.model_providers
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null,
  add column if not exists sharing_scope text not null default 'private';
update public.model_providers mp
set owner_user_id=coalesce(mp.owner_user_id,mp.created_by,(select w.owner_id from public.workspaces w where w.id=mp.workspace_id)),
    sharing_scope=coalesce(mp.sharing_scope,'private')
where mp.owner_user_id is null;
alter table public.model_providers
  drop constraint if exists model_providers_sharing_scope_check;
alter table public.model_providers
  add constraint model_providers_sharing_scope_check
  check (sharing_scope in ('private','workspace'));
alter table public.model_providers
  drop constraint if exists model_providers_workspace_id_provider_key;
alter table public.model_providers
  add constraint model_providers_workspace_provider_owner_key
  unique (workspace_id, provider, owner_user_id);

create index if not exists integration_credentials_owner_scope_idx
  on public.integration_credentials(workspace_id, owner_user_id, sharing_scope)
  where revoked_at is null;
create index if not exists model_providers_owner_scope_idx
  on public.model_providers(workspace_id, owner_user_id, sharing_scope)
  where enabled = true;

drop policy if exists integration_credentials_select_admin on public.integration_credentials;
create policy integration_credentials_select_owner_or_shared
on public.integration_credentials for select to authenticated
using (
  owner_user_id = (select auth.uid())
  or (
    sharing_scope = 'workspace'
    and private.has_workspace_role(workspace_id, array['owner'::public.workspace_role,'admin'::public.workspace_role,'editor'::public.workspace_role,'viewer'::public.workspace_role])
  )
);

drop policy if exists model_providers_select_members on public.model_providers;
create policy model_providers_select_owner_or_shared
on public.model_providers for select to authenticated
using (
  owner_user_id = (select auth.uid())
  or (
    sharing_scope = 'workspace'
    and private.has_workspace_role(workspace_id, array['owner'::public.workspace_role,'admin'::public.workspace_role,'editor'::public.workspace_role,'viewer'::public.workspace_role])
  )
);
drop policy if exists model_providers_insert_admin on public.model_providers;
create policy model_providers_insert_own
on public.model_providers for insert to authenticated
with check (
  owner_user_id = (select auth.uid())
  and private.has_workspace_role(workspace_id, array['owner'::public.workspace_role,'admin'::public.workspace_role,'editor'::public.workspace_role])
  and sharing_scope = 'private'
);
drop policy if exists model_providers_update_admin on public.model_providers;
create policy model_providers_update_owner_or_admin
on public.model_providers for update to authenticated
using (
  owner_user_id = (select auth.uid())
  or (
    sharing_scope = 'workspace'
    and private.has_workspace_role(workspace_id, array['owner'::public.workspace_role,'admin'::public.workspace_role])
  )
)
with check (
  owner_user_id = (select auth.uid())
  or private.has_workspace_role(workspace_id, array['owner'::public.workspace_role,'admin'::public.workspace_role])
);
drop policy if exists model_providers_delete_admin on public.model_providers;
create policy model_providers_delete_owner_or_admin
on public.model_providers for delete to authenticated
using (
  owner_user_id = (select auth.uid())
  or private.has_workspace_role(workspace_id, array['owner'::public.workspace_role,'admin'::public.workspace_role])
);

create or replace function private.store_oauth_access_credential(
 p_integration_id uuid,p_access_token text,p_refresh_token text,p_token_type text,
 p_expires_at timestamptz,p_scopes text[],p_actor uuid
) returns uuid language plpgsql security definer set search_path=''
as $function$
declare v_workspace uuid; v_owner uuid; v_payload text; v_secret uuid; v_credential uuid;
begin
 if coalesce(auth.jwt()->>'role','') <> 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
 if length(coalesce(p_access_token,''))<8 or p_actor is null then raise exception 'invalid OAuth credential or owner' using errcode='22023'; end if;
 select workspace_id,connected_by into v_workspace,v_owner from public.integrations where id=p_integration_id for update;
 if v_workspace is null then raise exception 'integration not found'; end if;
 if v_owner is not null and v_owner<>p_actor then raise exception 'integration owner mismatch' using errcode='42501'; end if;
 v_payload:=jsonb_build_object('access_token',p_access_token,'refresh_token',p_refresh_token,'token_type',coalesce(p_token_type,'Bearer'),'expires_at',p_expires_at,'scopes',coalesce(p_scopes,'{}'))::text;
 select id,vault_secret_id,owner_user_id into v_credential,v_secret,v_owner
 from public.integration_credentials where integration_id=p_integration_id and revoked_at is null order by created_at desc limit 1 for update;
 if v_secret is not null then
   if v_owner is not null and v_owner<>p_actor then raise exception 'credential owner mismatch' using errcode='42501'; end if;
   perform vault.update_secret(v_secret,v_payload,null,null,null);
   update public.integration_credentials set credential_type='oauth2',scopes=coalesce(p_scopes,'{}'),expires_at=p_expires_at,
     owner_user_id=coalesce(owner_user_id,p_actor),last_refreshed_at=now(),refresh_error=null,updated_at=now()
   where id=v_credential;
 else
   select vault.create_secret(v_payload,'integration-oauth-'||p_integration_id::text||'-'||gen_random_uuid()::text,'AUTONOMIQ private OAuth access and refresh tokens') into v_secret;
   insert into public.integration_credentials(integration_id,workspace_id,vault_secret_id,credential_type,scopes,expires_at,created_by,owner_user_id,sharing_scope)
   values(p_integration_id,v_workspace,v_secret,'oauth2',coalesce(p_scopes,'{}'),p_expires_at,p_actor,p_actor,'private')
   returning id into v_credential;
 end if;
 update public.integrations set status='connected',connected_by=coalesce(connected_by,p_actor),connected_at=coalesce(connected_at,now()),
   scopes=coalesce(p_scopes,'{}'),last_error=null,updated_at=now()
 where id=p_integration_id;
 return v_credential;
end;
$function$;
create or replace function public.store_oauth_access_credential(
 p_integration_id uuid,p_access_token text,p_refresh_token text,p_token_type text,
 p_expires_at timestamptz,p_scopes text[],p_actor uuid
) returns uuid language sql security definer set search_path=''
as $function$ select private.store_oauth_access_credential(p_integration_id,p_access_token,p_refresh_token,p_token_type,p_expires_at,p_scopes,p_actor); $function$;
