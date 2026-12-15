# AUTONOMIQ Cloudflare Edge

This Worker is an edge proxy in front of the existing Supabase project. Supabase remains the system of record for Auth, PostgreSQL, Storage, Realtime, Edge Functions, credentials and workflow state.

## Deployed Worker

- Worker: `autonomiq-edge`
- Current workers.dev URL: `https://autonomiq-edge.trean-ai-edge.workers.dev`
- Health endpoint: `/health`
- Supabase upstream: `https://bfcqbiewvpngscjybosp.supabase.co`
- Caching: disabled for all proxied API responses.
- Observability: enabled with 10% sampling.
- Smart Placement: enabled; Cloudflare currently reports insufficient invocation data to evaluate placement.

## API paths

The Worker only proxies these Supabase API prefixes: `/auth/v1/`, `/rest/v1/`, `/functions/v1/`, `/storage/v1/`, `/realtime/v1/`, `/graphql/v1/`, and `/pg/`.

It forwards Supabase authorization and API-key headers, preserves request methods and streaming response bodies, and does not cache private API traffic. The Worker does not hold a service-role key.

## Important rollout status

The Worker is deployed to workers.dev, but AUTONOMIQ production traffic has **not** been switched to it. The Cloudflare account currently has no managed DNS zone for an AUTONOMIQ domain. Do not change the production Supabase URL until a custom API hostname (recommended: `api.autonomiq.<your-domain>`) is added and verified, and the frontend/server-side Supabase clients plus Realtime/WebSocket behavior have passed staging tests.

For production, use a custom hostname under a Cloudflare-managed zone rather than relying on the account's workers.dev hostname. Add the actual production and preview origins to the Worker allowlist only when those origins are known and controlled.

## Deployment configuration

The deployed Worker needs one non-secret variable:

- `SUPABASE_URL=https://bfcqbiewvpngscjybosp.supabase.co`

It intentionally does not need a service-role key or a stored user credential. Client requests must carry the normal Supabase `apikey` and user `Authorization: Bearer ...` headers. Keep Supabase RLS and JWT verification enabled.

## Capacity and performance validation

Use `tests/load/cloudflare-edge.k6.js`. The script intentionally has no implicit target URL and refuses to start unless an authenticated, read-only Supabase REST query passes its preflight.

Required environment variables:

- `EDGE_BASE_URL`: explicit HTTPS URL of the test Worker or staging hostname. Do not point it at production without a separately approved maintenance/load-test window.
- `SUPABASE_ANON_KEY`: public/anon key for the test Supabase environment.
- `TEST_ACCESS_TOKENS`: JSON array of dedicated test-user access tokens. Use distinct test users where possible; never use a real customer's token.
- `UPSTREAM_READ_PATH`: explicit read-only `/rest/v1/<table>?select=<column>&limit=1` query against a table that test users may read under normal RLS.

Example (use test-environment values only):

```bash
k6 run tests/load/cloudflare-edge.k6.js
```

Set the variables in the shell or CI secret store before running. Never commit tokens or API keys. The script checks edge health plus an authenticated read-only REST request; it does not send email, execute workflows, write rows or invoke paid model providers.

Suggested staged VU targets: 100, 500, 1,000, 2,500, 5,000, then 10,000. Review p50/p95/p99 latency, error rate, Cloudflare Worker errors/CPU, Supabase connection/compute pressure, and rate-limit responses. A 10,000-VU test of this read-only path is **not** proof that 10,000 users can concurrently run AI workflows; workflow capacity needs a separate representative test with controlled provider mocks/quotas and queue/worker observability.

## Security notes

- Never cache authenticated API responses.
- Never expose Supabase service-role credentials to browsers or this Worker.
- Preserve JWT verification and Row Level Security in Supabase.
- Restrict CORS to known AUTONOMIQ origins.
- Add a custom domain and origin policy before production cutover.
- Load-test only with dedicated test accounts and read-only requests.


## Quota-exhaustion fallback

The Worker remains the primary Supabase API origin. The AUTONOMIQ browser and server Supabase clients also receive `NEXT_PUBLIC_SUPABASE_DIRECT_URL` as a failover origin. They retry directly against Supabase **only** when the Worker returns HTTP 429 with Cloudflare error code `1027` (Workers Free daily request allowance exhausted). Generic Supabase 429 responses, 5xx responses and network failures are not retried, preventing accidental duplicate writes.

The direct fallback still uses the same Supabase publishable key, user JWT, Auth, RLS policies and upstream API paths; it does not use or expose a service-role key. Requests routed through the fallback bypass Cloudflare Worker-level controls, so this is a resilience path while the Worker quota is exhausted, not a substitute for a Workers Paid plan at 10k-user scale.

Observed on 2026-12-15: the production Worker health endpoint returned HTTP 429 / error code 1027. Cloudflare documents the Workers Free daily request limit and Paid plan request pricing at:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/
