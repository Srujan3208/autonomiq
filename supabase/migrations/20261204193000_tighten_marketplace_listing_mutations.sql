-- Restrict listing mutations to the publisher who still has owner/admin rights in the publisher workspace.
drop policy if exists agent_marketplace_update_owner on public.agent_marketplace_listings;
create policy agent_marketplace_update_owner on public.agent_marketplace_listings for update to authenticated
using (publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)))
with check (publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)));
drop policy if exists agent_marketplace_delete_owner on public.agent_marketplace_listings;
create policy agent_marketplace_delete_owner on public.agent_marketplace_listings for delete to authenticated
using (publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)));
drop policy if exists automation_marketplace_update_owner on public.automation_marketplace_listings;
create policy automation_marketplace_update_owner on public.automation_marketplace_listings for update to authenticated
using (publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)))
with check (publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)));
drop policy if exists automation_marketplace_delete_owner on public.automation_marketplace_listings;
create policy automation_marketplace_delete_owner on public.automation_marketplace_listings for delete to authenticated
using (publisher_user_id=auth.uid() and (exists(select 1 from public.workspaces w where w.id=publisher_workspace_id and w.owner_id=auth.uid()) or exists(select 1 from public.workspace_members m where m.workspace_id=publisher_workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin') and m.accepted_at is not null)));
