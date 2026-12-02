# AUTONOMIQ Shared Gateway — execution contract

This repository uses one shared, durable workflow gateway. The contract is request → plan → clarify → validate → approve → execute → checkpoint → report. It is implemented on Supabase PostgreSQL 17 and Edge Runtime; the Next.js chat is a client for the same runtime, not a second orchestrator.

## Request and planning
- Every request is attached to an authenticated user and workspace.
- Model calls go through `model-gateway`, with workspace-scoped provider configuration, Vault-only credentials, circuit breakers, provider fallbacks, request IDs, quota reservation, metering, and audit events.
- The planner can use connected integration metadata, active agents, and enabled node definitions only. It must not invent IDs, capabilities, recipients, or credential access.
- Clarifications are collected in one adaptive schema based on the task, e.g. email asks for recipient only when not inferable; WhatsApp asks for E.164 phone and message; scheduled jobs use date/time controls and the workspace timezone.
- A generated workflow remains a draft until explicitly approved. External writes never run merely because a model produced a plan.

## Execution
- The canonical definition is a DAG with typed nodes and validated edges. The registry is the allowlist for node kinds, action names, payload schema, side-effect class, retry safety, and timeouts.
- The worker validates each graph, runs bounded parallel nodes, persists every state in `workflow_run_steps` and `workflow_run_checkpoints`, renews job leases, and resumes completed steps without repeating them.
- Provider credentials are looked up by integration and workspace, fetched from Vault only in Edge Runtime, refreshed server-side when needed, and never placed into chat history, workflow definitions, or client responses.
- Non-idempotent external writes use a unique run/node execution receipt. Ambiguous provider delivery is never retried automatically.
- Schedules run through `workflow_triggers`, `pg_cron`, and the schedule dispatcher with explicit IANA timezone and one-time/recurring semantics.

## Connector permissions and current Gmail status
- Gmail `send` requires the existing `gmail.send` scope.
- Gmail `search`, `get`, and `reply` require a Google OAuth reconnect with `gmail.readonly` / `gmail.modify` scopes. Until that consent exists, these actions must return an integration-permission requirement; the existing token is not silently escalated.
- Reply and send actions are external writes and require a user-visible final draft approval.
- PDF/DOCX downloads use the authenticated Next.js artifact endpoint; scheduled/automated file creation must additionally use a private storage destination and signed downloads, not a public bucket.

## Boundaries
Generic arbitrary code and unrestricted HTTP egress remain disabled until a real sandbox and SSRF-safe egress proxy are implemented. New capabilities must enter through the shared node registry, connector allowlists, strict schema validation, workspace authorization, and audit trail.
