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

Use `tests/load/cloudflare-edge.k6.js` with k6. Begin with the health endpoint to measure the edge itself. Then run an authenticated upstream check with a dedicated short-lived test user token and a safe read-only path. Do not use write endpoints, send email, execute workflows, or trigger paid model calls in load tests.

Suggested staged VU targets: 100, 500, 1,000, 2,500, 5,000, then 10,000. Review p50/p95/p99 latency, error rate, Cloudflare Worker errors/CPU, Supabase connection/compute pressure, and any rate-limit responses. A 10,000-VU run is not a capacity guarantee unless the complete authenticated application path is tested and meets agreed SLOs.

## Security notes

- Never cache authenticated API responses.
- Never expose Supabase service-role credentials to browsers or this Worker.
- Preserve JWT verification and Row Level Security in Supabase.
- Restrict CORS to known AUTONOMIQ origins.
- Add a custom domain and origin policy before production cutover.
- Load-test only with a dedicated test account and read-only requests.
