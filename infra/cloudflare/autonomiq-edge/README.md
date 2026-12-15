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

## Production integration status

The Vercel **production** environment variable `NEXT_PUBLIC_SUPABASE_URL` now points directly to `https://bfcqbiewvpngscjybosp.supabase.co` as a temporary recovery measure. The Cloudflare Worker origin is preserved separately in `NEXT_PUBLIC_SUPABASE_EDGE_URL` and is not currently in the active application request path.

The Worker health endpoint returned HTTP 429 / Error 1027 because the Workers Free daily request allowance was exhausted. Do not restore the Worker as the primary Supabase URL until the account is on Workers Paid, the Worker health check returns HTTP 200, and Auth, RLS-protected REST, Storage uploads/downloads, Edge Functions, Realtime/WebSocket behavior, CORS and rollback have passed staging tests.

The Worker still uses its `workers.dev` hostname. A custom API hostname under a Cloudflare-managed AUTONOMIQ DNS zone remains recommended before the Worker is restored.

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
