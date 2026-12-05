-- Only these authenticated-callable implementations enforce auth.uid() and workspace roles internally
-- and are invoked by public SECURITY INVOKER wrappers. All other private functions stay backend-only.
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
