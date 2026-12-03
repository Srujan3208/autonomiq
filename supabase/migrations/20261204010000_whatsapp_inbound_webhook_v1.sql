-- Workspace-scoped Meta WhatsApp webhook credentials. Secrets never leave Vault.
create table if not exists public.whatsapp_webhook_configs (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  app_id text not null check (app_id ~ '^[0-9]{5,30}$'),
  app_secret_vault_id uuid not null,
  verify_token_hash text not null check (verify_token_hash ~ '^[a-f0-9]{64}$'),
  enabled boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists whatsapp_webhook_configs_verify_hash_idx
  on public.whatsapp_webhook_configs (verify_token_hash) where enabled;
alter table public.whatsapp_webhook_configs enable row level security;
alter table public.whatsapp_webhook_configs force row level security;
revoke all on public.whatsapp_webhook_configs from anon, authenticated;
grant all on public.whatsapp_webhook_configs to service_role;
comment on table public.whatsapp_webhook_configs is
  'Workspace-scoped Meta WhatsApp webhook configuration. App secret is stored only in Supabase Vault; verify token is stored as SHA-256.';
