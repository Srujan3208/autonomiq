create or replace function public.verify_autonomiq_dispatch_token(p_token text)
returns boolean
language sql
security definer
set search_path = pg_catalog, public, vault
as $$
  select coalesce(
    exists (
      select 1
      from vault.decrypted_secrets
      where name = 'autonomiq_workflow_dispatch_token'
        and decrypted_secret = p_token
    ),
    false
  );
$$;
revoke all on function public.verify_autonomiq_dispatch_token(text) from public, anon, authenticated;
grant execute on function public.verify_autonomiq_dispatch_token(text) to service_role;
