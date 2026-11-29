# Architecture overview

## Two execution concerns, two layers

AUTONOMIQ deliberately separates deterministic workflow execution from AI agent reasoning.

- **Workflow runtime (owned by this project):** validates a directed graph, resolves dependencies, schedules nodes, tracks state, applies retries and timeouts, and records outputs.
- **Agent runtime (adapter boundary):** delegates selected agent nodes to LangGraph or another provider. Agent decisions remain observable workflow steps; they do not replace the workflow scheduler.

## Initial request flow

1. The web editor produces a versioned workflow definition.
2. The API validates node identifiers and edge references.
3. A future persistence layer stores the definition and revision.
4. A future queue schedules an execution worker.
5. Workers execute ready nodes and persist state transitions and outputs.
6. The web client receives execution events over SSE or WebSockets.

## Reliability requirements

- Validate graph structure before scheduling.
- Persist each node state transition so runs can resume after worker restarts.
- Use idempotency keys for external side effects where supported.
- Apply bounded retries with backoff; never retry non-idempotent actions blindly.
- Enforce per-node timeouts and workflow execution budgets.
- Keep credentials in a dedicated encrypted store; never serialize secret values into workflow exports.

## Planned components

| Component | Responsibility | Status |
|---|---|---|
| Next.js web app | Workflow workspace and editor | Starter UI |
| FastAPI | Validation and API boundary | Initial endpoints |
| PostgreSQL | Definitions, versions, runs, events | Planned |
| Redis + worker | Queue and background execution | Planned |
| LangGraph adapter | Agent node orchestration | Planned |
| Supabase Auth | User and workspace identity | Planned |

## Security boundaries

The current API is a development scaffold. It has permissive local-development CORS only for `localhost:3000`, no authentication, no persistence, and no execution worker. Do not expose it publicly until authentication, authorization, rate limits, secret management, and audit logging are implemented.
