# AUTONOMIQ 10,000 concurrent-user capacity validation

## Distributed test profile

The 10,000-user profile uses **10 parallel GitHub-hosted load generators**, each running 1,000 k6 virtual users. This avoids placing all simulated users behind one source IP and reduces the chance that a per-IP abuse limit is mistaken for platform capacity.

Each shard ramps to its assigned concurrency, holds it for two minutes, then ramps down. Each virtual user:
- Requests a public application route (login, signup, forgot-password or features).
- Calls the protected `/api/health` endpoint without credentials and verifies HTTP 401.
- Waits 8–12 seconds with deterministic jitter.

The workflow records each runner's public egress IP and per-status HTTP counters (including 429 and 5xx) so rate limiting can be distinguished from server errors.

## Safety

- Target is pinned to this branch's dedicated Vercel preview hostname.
- Both workflow and k6 script reject every other host.
- No sign-in attempts, database mutations, workflow executions, provider calls or third-party side effects are generated.
- The test is based on the current production application branch.

## Acceptance thresholds

- At least the requested total concurrent VUs across all shards.
- At least five distinct runner egress IPs for the distributed profile.
- All ten shard starts within 45 seconds, ensuring a meaningful simultaneous 10,000-user hold.
- Public page HTTP 200 error rate below 1%.
- Protected API HTTP 401 boundary error rate below 1%.
- Overall unexpected HTTP status rate below 1%.
- Worst-shard p95 below 2.5 seconds and p99 below 5 seconds.
- Zero dropped k6 iterations.

## Scope limitation

This verifies the Vercel/Next.js front door and anonymous authorization boundary. It does **not** prove authenticated Supabase database throughput, sign-in throughput, workflow worker throughput, AI provider capacity or browser automation capacity. Those require an isolated Supabase staging branch with synthetic identities and dedicated workload tests. No production database writes are generated.
