-- Repair cross-workspace RLS predicates and keep private implementation RPCs private.
drop policy if exists agent_memories_select_own on public.agent_memories;
create policy agent_memories_select_own on public.agent_memories
for select to authenticated
using (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.workspaces w where w.id = agent_memories.workspace_id and w.owner_id = (select auth.uid()))
    or exists (select 1 from public.workspace_members m where m.workspace_id = agent_memories.workspace_id and m.user_id = (select auth.uid()) and m.accepted_at is not null)
  )
);
drop policy if exists agent_memories_insert_own on public.agent_memories;
create policy agent_memories_insert_own on public.agent_memories
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.workspaces w where w.id = agent_memories.workspace_id and w.owner_id = (select auth.uid()))
    or exists (select 1 from public.workspace_members m where m.workspace_id = agent_memories.workspace_id and m.user_id = (select auth.uid()) and m.accepted_at is not null)
  )
);
drop policy if exists agent_memories_update_own on public.agent_memories;
create policy agent_memories_update_own on public.agent_memories
for update to authenticated
using (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.workspaces w where w.id = agent_memories.workspace_id and w.owner_id = (select auth.uid()))
    or exists (select 1 from public.workspace_members m where m.workspace_id = agent_memories.workspace_id and m.user_id = (select auth.uid()) and m.accepted_at is not null)
  )
)
with check (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.workspaces w where w.id = agent_memories.workspace_id and w.owner_id = (select auth.uid()))
    or exists (select 1 from public.workspace_members m where m.workspace_id = agent_memories.workspace_id and m.user_id = (select auth.uid()) and m.accepted_at is not null)
  )
);
drop policy if exists agent_memories_delete_own on public.agent_memories;
create policy agent_memories_delete_own on public.agent_memories
for delete to authenticated
using (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.workspaces w where w.id = agent_memories.workspace_id and w.owner_id = (select auth.uid()))
    or exists (select 1 from public.workspace_members m where m.workspace_id = agent_memories.workspace_id and m.user_id = (select auth.uid()) and m.accepted_at is not null)
  )
);
drop policy if exists workflow_recovery_policy_workspace_access on public.workflow_recovery_policies;
create policy workflow_recovery_policy_workspace_access on public.workflow_recovery_policies
for all to authenticated
using (
  exists (select 1 from public.workspaces w where w.id = workflow_recovery_policies.workspace_id and w.owner_id = (select auth.uid()))
  or exists (select 1 from public.workspace_members m where m.workspace_id = workflow_recovery_policies.workspace_id and m.user_id = (select auth.uid()) and m.role in ('owner','admin') and m.accepted_at is not null)
)
with check (
  exists (select 1 from public.workspaces w where w.id = workflow_recovery_policies.workspace_id and w.owner_id = (select auth.uid()))
  or exists (select 1 from public.workspace_members m where m.workspace_id = workflow_recovery_policies.workspace_id and m.user_id = (select auth.uid()) and m.role in ('owner','admin') and m.accepted_at is not null)
);
drop policy if exists workflow_simulations_owner_access on public.workflow_simulations;
create policy workflow_simulations_owner_access on public.workflow_simulations
for all to authenticated
using (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.workspaces w where w.id = workflow_simulations.workspace_id and w.owner_id = (select auth.uid()))
    or exists (select 1 from public.workspace_members m where m.workspace_id = workflow_simulations.workspace_id and m.user_id = (select auth.uid()) and m.accepted_at is not null)
  )
)
with check (
  user_id = (select auth.uid())
  and (
    exists (select 1 from public.workspaces w where w.id = workflow_simulations.workspace_id and w.owner_id = (select auth.uid()))
    or exists (select 1 from public.workspace_members m where m.workspace_id = workflow_simulations.workspace_id and m.user_id = (select auth.uid()) and m.accepted_at is not null)
  )
);
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.has_workspace_role(uuid, workspace_role[]) to authenticated;
grant execute on all functions in schema private to service_role;
-- These private SECURITY DEFINER implementations are reachable only through
-- public invoker wrappers that enforce auth.uid() and workspace-role checks.
grant execute on function private.cancel_workflow_run_impl(uuid,text) to authenticated;
grant execute on function private.dispatch_workspace_event_impl(uuid,text,text,jsonb) to authenticated;
grant execute on function private.enqueue_workflow_run_impl(uuid,jsonb,text) to authenticated;
grant execute on function private.list_workflow_runs_impl(uuid,uuid,text,integer,timestamptz) to authenticated;
grant execute on function private.publish_workflow_impl(uuid,text) to authenticated;
grant execute on function private.retry_workflow_run_impl(uuid) to authenticated;
grant execute on function private.run_workflow_impl(uuid,jsonb,integer,text,text) to authenticated;
grant execute on function private.store_integration_secret(uuid,text,text,text[]) to authenticated;
grant execute on function private.store_model_provider_secret(uuid,text) to authenticated;
grant execute on function private.validate_workflow_definition_impl(jsonb) to authenticated;
