# AUTONOMIQ production reliability

## Runtime topology

- Next.js web runtime: Vercel (managed cloud) or the root Docker image.
- Primary backend: Supabase Project2 (Auth, PostgreSQL, Vault, Storage, Edge Functions and Cron).
- Workflow execution: PostgreSQL-backed jobs, leases, checkpoints, retry scheduling and dead-letter records.
- AI orchestration: LangGraph collaboration route plus the shared Supabase Model Gateway.
- Optional edge: Cloudflare may provide WAF, routing and safe public-asset caching. Do not cache authenticated API responses, OAuth callbacks, workflow execution or model requests. Cloudflare does not replace Supabase.

## Model routing and provider failover

The gateway uses workspace model registry entries and Vault-backed credentials. Automatic routing scores model capability, provider health and observed latency. Retryable provider errors (429, capacity errors, network errors, 5xx and selected availability errors) advance to another provider. A selected provider is the preferred first attempt; when no exact model is pinned, other healthy providers remain eligible as fallbacks. An exact model selection remains pinned.

Production provider records include OpenRouter, Groq, NVIDIA NIM and Gemini. Claude is not prioritized. OpenRouter may route among its upstream providers; app-level routing can then move to a separately configured provider. Groq and NVIDIA NIM use the OpenAI-compatible adapter. Gemini quota exhaustion (commonly 429 / RESOURCE_EXHAUSTED) is recorded as degradation and must not block subsequent provider candidates. Provider cooldowns prevent repeated selection of unhealthy services.

Each provider attempt has a 10-second timeout. Automatic routing is bounded to four provider candidates to limit tail latency. The gateway reserves usage before inference, records provider/model/latency/fallback metadata, finalizes actual token usage and releases reservations after terminal failure.

### Quota policy

Do not bypass workspace or user usage limits or silently increase paid quotas. Provider failover cannot repair an AUTONOMIQ account/workspace quota denial because that check occurs before inference. Preserve the run state and avoid retry storms. Resolve a quota denial by reviewing the configured plan/limit and provider billing/credits, or waiting for the billing period reset. Supabase platform AI Gateway limits and provider-account quotas are separate from AUTONOMIQ custom workspace limits.

## Workflow reliability guarantees

1. Validate graph structure and permissions before side effects.
2. Claim jobs with an expiring lease and heartbeat.
3. Persist node outputs/checkpoints before advancing.
4. Retry transient errors with bounded attempts and backoff.
5. Do not retry authorization, validation, missing-secret or approval failures until their cause changes.
6. Move exhausted jobs to dead-letter state with redacted errors.
7. Recover expired leases without replaying completed external side effects.
8. Use idempotency keys for messages, payments and other non-idempotent operations.
9. Retain run, step, checkpoint and event history with workspace ownership checks.
10. Read integration credentials from Supabase Vault only in server-side workers.

## Docker deployment

The root Dockerfile builds the Next.js standalone output using Node 22. Compose runs the web process only; Supabase remains the backend. For local deployment:

1. Copy .env.example to .env and fill in the Supabase URL, publishable/anon key and server-only service-role key.
2. Run: docker compose up --build -d
3. Verify: docker compose ps and docker compose logs -f autonomiq-web
4. Stop: docker compose down

The service-role key is runtime-only and must be protected by the host's secret manager. Never commit .env. For a fully self-hosted backend, deploy the official Supabase self-hosted Docker stack separately and point the web runtime and Edge Functions at it. This repository does not vendor or replace the official Supabase stack.

## Cloud deployment

Vercel remains the production web deployment and Supabase Project2 remains the backend. GitHub Actions builds the Docker image on relevant pull requests and pushes. For another container platform, publish the image to a private registry and provide runtime variables through its secret manager.

## Verification gates

- TypeScript and frontend production build.
- Docker image build.
- Authenticated Model Gateway smoke test using a dedicated test workspace and low-cost model.
- Provider failover smoke test with a deliberately unavailable preferred provider and at least one healthy fallback.
- Workflow create, execute, checkpoint, transient failure, resume and complete.
- Integration credential denial across workspaces and private credential owners.
- Scheduled dispatch and expired-lease recovery.
- Verify logs redact bearer tokens, API keys, OAuth tokens and passwords.

Live provider tests incur provider usage. Integration tests may send external messages or modify connected accounts; use sandbox accounts and test destinations only. Do not use production Gmail recipients or live payment destinations for destructive tests.

## Operational limitations

A configured Vault reference does not prove that a provider key has active billing or quota. Authenticated tests require a user session and approved test workspace. Never mark a connector complete until its real API has passed an authenticated end-to-end test.
