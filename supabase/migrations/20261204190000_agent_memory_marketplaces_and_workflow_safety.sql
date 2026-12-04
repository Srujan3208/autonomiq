-- AUTONOMIQ: user-controlled memory, shareable marketplace records, simulation history and retry policy.
create table if not exists public.agent_memories (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, agent_id uuid null references public.agents(id) on delete set null,
 memory_type text not null default 'preference' check(memory_type in ('preference','context','fact','instruction')),
 memory_key text not null check(char_length(memory_key) between 1 and 120), content text not null check(char_length(content) between 1 and 4000),
 confidence numeric(3,2) not null default 1.00 check(confidence between 0 and 1),
 source_conversation_id uuid null references public.ai_conversations(id) on delete set null,
 approval_status text not null default 'pending' check(approval_status in ('pending','approved','rejected')),
 approved_at timestamptz null, expires_at timestamptz null, archived_at timestamptz null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists agent_memories_scope_key_uidx on public.agent_memories(workspace_id,user_id,coalesce(agent_id,'00000000-0000-0000-0000-000000000000'::uuid),lower(memory_key)) where archived_at is null;
create index if not exists agent_memories_retrieval_idx on public.agent_memories(workspace_id,user_id,approval_status,updated_at desc) where archived_at is null;
alter table public.agent_memories enable row level security;
drop policy if exists agent_memories_select_own on public.agent_memories;
create policy agent_memories_select_own on public.agent_memories for select to authenticated using(user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=workspace_id and m.user_id=auth.uid() and m.accepted_at is not null)));
drop policy if exists agent_memories_insert_own on public.agent_memories;
create policy agent_memories_insert_own on public.agent_memories for insert to authenticated with check(user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=workspace_id and m.user_id=auth.uid() and m.accepted_at is not null)));
drop policy if exists agent_memories_update_own on public.agent_memories;
create policy agent_memories_update_own on public.agent_memories for update to authenticated using(user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=workspace_id and m.user_id=auth.uid() and m.accepted_at is not null))) with check(user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=workspace_id and m.user_id=auth.uid() and m.accepted_at is not null)));
drop policy if exists agent_memories_delete_own on public.agent_memories;
create policy agent_memories_delete_own on public.agent_memories for delete to authenticated using(user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=workspace_id and m.user_id=auth.uid() and m.accepted_at is not null)));

create table if not exists public.agent_marketplace_listings (
 id uuid primary key default gen_random_uuid(), publisher_workspace_id uuid not null references public.workspaces(id) on delete cascade,
 publisher_user_id uuid not null references auth.users(id) on delete cascade, source_agent_id uuid null references public.agents(id) on delete set null,
 slug text not null check(slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'), name text not null check(char_length(name) between 1 and 120),
 description text not null default '' check(char_length(description)<=3000), category text not null default 'general',
 version text not null default '1.0.0', tags text[] not null default '{}',
 visibility text not null default 'public' check(visibility in ('public','unlisted','workspace')),
 status text not null default 'draft' check(status in ('draft','published','archived')),
 agent_snapshot jsonb not null, install_count bigint not null default 0 check(install_count>=0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(publisher_workspace_id,slug)
);
create index if not exists agent_marketplace_discovery_idx on public.agent_marketplace_listings(status,visibility,category,updated_at desc);
alter table public.agent_marketplace_listings enable row level security;
drop policy if exists agent_marketplace_read_published on public.agent_marketplace_listings;
create policy agent_marketplace_read_published on public.agent_marketplace_listings for select to authenticated using((status='published' and visibility in ('public','unlisted')) or publisher_user_id=auth.uid() or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.accepted_at is not null));
drop policy if exists agent_marketplace_insert_owner on public.agent_marketplace_listings;
create policy agent_marketplace_insert_owner on public.agent_marketplace_listings for insert to authenticated with check(publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)));
drop policy if exists agent_marketplace_update_owner on public.agent_marketplace_listings;
create policy agent_marketplace_update_owner on public.agent_marketplace_listings for update to authenticated using(publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null))) with check(publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)));
drop policy if exists agent_marketplace_delete_owner on public.agent_marketplace_listings;
create policy agent_marketplace_delete_owner on public.agent_marketplace_listings for delete to authenticated using(publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)));

create table if not exists public.automation_marketplace_listings (
 id uuid primary key default gen_random_uuid(), publisher_workspace_id uuid not null references public.workspaces(id) on delete cascade,
 publisher_user_id uuid not null references auth.users(id) on delete cascade, source_workflow_id uuid null references public.workflows(id) on delete set null,
 slug text not null check(slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'), name text not null check(char_length(name) between 1 and 120),
 description text not null default '' check(char_length(description)<=3000), category text not null default 'general',
 version text not null default '1.0.0', tags text[] not null default '{}',
 visibility text not null default 'public' check(visibility in ('public','unlisted','workspace')),
 status text not null default 'draft' check(status in ('draft','published','archived')),
 workflow_snapshot jsonb not null, install_count bigint not null default 0 check(install_count>=0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(publisher_workspace_id,slug)
);
create index if not exists automation_marketplace_discovery_idx on public.automation_marketplace_listings(status,visibility,category,updated_at desc);
alter table public.automation_marketplace_listings enable row level security;
drop policy if exists automation_marketplace_read_published on public.automation_marketplace_listings;
create policy automation_marketplace_read_published on public.automation_marketplace_listings for select to authenticated using((status='published' and visibility in ('public','unlisted')) or publisher_user_id=auth.uid() or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.accepted_at is not null));
drop policy if exists automation_marketplace_insert_owner on public.automation_marketplace_listings;
create policy automation_marketplace_insert_owner on public.automation_marketplace_listings for insert to authenticated with check(publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)));
drop policy if exists automation_marketplace_update_owner on public.automation_marketplace_listings;
create policy automation_marketplace_update_owner on public.automation_marketplace_listings for update to authenticated using(publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null))) with check(publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)));
drop policy if exists automation_marketplace_delete_owner on public.automation_marketplace_listings;
create policy automation_marketplace_delete_owner on public.automation_marketplace_listings for delete to authenticated using(publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)));

create table if not exists public.workflow_simulations (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade,
 workflow_id uuid null references public.workflows(id) on delete set null, user_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'completed' check(status in ('queued','running','completed','failed')),
 risk_level text not null default 'unknown' check(risk_level in ('low','medium','high','critical','unknown')),
 findings jsonb not null default '[]', estimated_steps integer not null default 0 check(estimated_steps>=0),
 simulation_input jsonb not null default '{}', created_at timestamptz not null default now()
);
create index if not exists workflow_simulations_history_idx on public.workflow_simulations(workspace_id,user_id,created_at desc);
alter table public.workflow_simulations enable row level security;
drop policy if exists workflow_simulations_owner_access on public.workflow_simulations;
create policy workflow_simulations_owner_access on public.workflow_simulations for all to authenticated using(user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=workspace_id and m.user_id=auth.uid() and m.accepted_at is not null))) with check(user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=workspace_id and m.user_id=auth.uid() and m.accepted_at is not null)));

create table if not exists public.workflow_recovery_policies (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade,
 workflow_id uuid not null references public.workflows(id) on delete cascade, enabled boolean not null default true,
 max_attempts integer not null default 3 check(max_attempts between 0 and 8),
 backoff_strategy text not null default 'exponential' check(backoff_strategy in ('fixed','linear','exponential')),
 base_delay_seconds integer not null default 15 check(base_delay_seconds between 1 and 3600),
 retryable_error_codes text[] not null default array['NETWORK_ERROR','RATE_LIMITED','PROVIDER_HTTP_ERROR','TIMEOUT'],
 require_approval_for_side_effect_replay boolean not null default true, created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(workspace_id,workflow_id)
);
alter table public.workflow_recovery_policies enable row level security;
drop policy if exists workflow_recovery_policy_workspace_access on public.workflow_recovery_policies;
create policy workflow_recovery_policy_workspace_access on public.workflow_recovery_policies for all to authenticated using(exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)) with check(exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null));
