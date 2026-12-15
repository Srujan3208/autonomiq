# AUTONOMIQ 10,000 concurrent-user capacity validation

## Test profile

The preview-only k6 test ramps through 500, 1,000, 2,500, 5,000, 7,500 and 10,000 virtual users, holds 10,000 VUs for two minutes, then ramps down. Each VU requests a public route and checks the protected API boundary with no credentials, then waits 8–12 seconds with deterministic jitter.

## Safety

- Target is pinned to this branch's dedicated Vercel preview hostname.
- Both the GitHub workflow and k6 script reject any other host.
- No sign-in attempts, database mutations, workflow executions, provider calls or third-party side effects are generated.
- The test is based on the current production application branch.

## Acceptance thresholds

- HTTP request failure rate <1%.
- Public-page p95 <2.5s and p99 <5s.
- Protected API boundary p95 <2.5s and p99 <5s.
- Zero dropped k6 iterations.
- Every anonymous protected API request returns HTTP 401.

## Scope limitation

This verifies the Vercel/Next.js front door and anonymous authorization boundary at the tested concurrent VU level. It does not prove authenticated Supabase database throughput, sign-in throughput, workflow-worker queue throughput, AI provider capacity, or browser automation capacity. Those need a separate Supabase staging branch with isolated test identities and seeded read-only data. No production DB writes are generated.
