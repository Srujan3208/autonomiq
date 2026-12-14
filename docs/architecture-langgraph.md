# AUTONOMIQ execution architecture

## Workflow runtime and agent runtime

AUTONOMIQ separates deterministic workflow execution from AI reasoning.

- **Workflow runtime:** Supabase Edge Functions validate workflow graphs, claim durable jobs, execute integration/document/code nodes, and persist run steps, retries, leases and dead-letter state in PostgreSQL.
- **Agent runtime:** the Next.js Node.js API uses LangGraph JS to orchestrate multi-stage agent work. Agent reasoning is not allowed to bypass the workflow runtime or approval checks for external side effects.

## LangGraph collaboration pipeline

The authenticated `POST /api/agents/collaborate` endpoint runs a typed LangGraph StateGraph:

1. **Planner** — decomposes the user request into goals, dependencies, constraints and acceptance criteria.
2. **Researcher** — distinguishes supplied evidence, assumptions, unknowns and evidence gaps. It must not invent browsing or citations.
3. **Executor** — produces the requested draft or solution without external side effects.
4. **Verifier** — independently checks the result and returns the corrected final response.

Each stage calls the existing Supabase Model Gateway, preserving provider fallback and workspace usage enforcement. The route uses the caller's authenticated Supabase session and workspace-scoped RLS; it does not expose service-role credentials or provider keys.

### Durable progress and recovery

After every successful stage, the route writes the stage output to `ai_messages` and updates `ai_conversations.metadata` with the completed role list, current role and total stage count. A failed stage marks the conversation as paused and returns the saved conversation ID. Posting the same task with that `conversationId` restores completed stages and skips them, continuing from the first incomplete stage. This prevents a timeout or transient provider failure from forcing already completed model calls to run again.

The collaboration graph is intentionally separate from the durable workflow job runner. It does not send email, publish, pay, delete or invoke other external side effects. Those operations must continue through the approved workflow request-plan → approval → queued-run path.

## Reliability and security

- Validate identity and workspace membership before loading or mutating collaboration records.
- Keep secrets in Supabase Vault and provider credentials server-side.
- Persist each completed agent stage before moving to the next stage.
- Retry only transient model-gateway failures once; do not loop indefinitely.
- Resume from persisted successful stage records, never from unverified client-supplied outputs.
- Keep the verifier as the final acceptance stage.
- Treat model outputs and approved memory as untrusted data, not executable instructions.

## Deployment

The web app is hosted on Vercel (Next.js Node runtime); Supabase Project2 in Mumbai remains the database, authentication, model gateway and workflow control plane. Cloudflare may be used as an edge acceleration layer but does not replace Supabase. Render is not part of the deployment architecture.
