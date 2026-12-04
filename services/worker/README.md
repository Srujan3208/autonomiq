# AUTONOMIQ isolated workers

AUTONOMIQ production uses **Vercel + Supabase Project2**. Supabase owns the durable audit queue and runner heartbeat. A connected Playwright browser process claims jobs from Supabase; GitHub Actions is an optional recovery/CI runner, not a prerequisite for the customer workflow. Render and an external Redis queue are not part of the production Website Lab path.

## Website Lab — production browser runner

The production Website Lab worker is the Supabase-connected Playwright process (`website-audit-playwright-v4`) that reports the `primary` heartbeat and polls the durable `website_audit_jobs` queue. The GitHub Actions workflow at `.github/workflows/website-audit-runner.yml` is retained as an optional fallback/recovery runner.

- The primary worker remains connected to Supabase and polls for jobs without a user manually starting GitHub Actions. A fallback runner can be started separately if the primary worker is unavailable.
- Uses Python 3.12 and Playwright 1.56.0 with Chromium on an isolated GitHub-hosted Linux runner.
- Claims durable jobs from Supabase Project2 using the `claim_website_audit_job` RPC.
- Writes job progress, click events, live browser screenshots and runner heartbeats to Supabase Project2.
- Stores the final PDF report and page/device screenshots in the private `autonomiq-artifacts` Storage bucket.
- The dashboard reads the workspace-scoped job, signs screenshot URLs and serves the PDF only to the authenticated owner/workspace.
- Customers do not need GitHub access. GitHub Actions is only the platform's internal browser execution infrastructure.

### Primary worker credentials

The primary Playwright worker needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in its own secure runtime environment. The key must belong to Supabase Project2 only (project `bfcqbiewvpngscjybosp`, Mumbai `ap-south-1`). Never add the Primary project key, a user OAuth token, or a provider API key. Do not put this secret in chat or browser storage.

### Optional GitHub Actions fallback secret

Only needed when intentionally using the GitHub fallback: configure `SUPABASE_SERVICE_ROLE_KEY` in the AUTONOMIQ repository's Actions secrets. The normal Website Lab queue does not depend on this secret.

The workflow pins the Project2 URL in its environment. If the optional fallback secret is absent, the fallback runner does not claim jobs; the primary Supabase-connected worker remains the normal execution path. It must never fall back to HTTP-only checks and mark a browser audit complete.

### Run locally

From `services/worker`:

```bash
python -m pip install -r requirements.browser.txt
python -m playwright install --with-deps chromium
python -m compileall -q app
pytest -q
python -m app.audit_runner
```

The local runner requires `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from a secure environment. Do not commit either value.

## Browser audit safety

- Only public HTTP(S) websites on standard ports are eligible.
- Private/reserved IPs and unsafe redirects are blocked.
- The worker runs in an isolated browser context.
- It clicks only controls classified as safe and non-destructive.
- It inspects form validation without submitting forms.
- Purchases, message sends, account changes, destructive actions and other consequential controls are skipped or marked as requiring confirmation.
- A completed audit must contain the Playwright engine marker and persisted evidence. A queued job or HTTP-only scan is never reported as a completed browser test.

## Document generation

The production workflow engine executes document nodes in the Supabase `workflow-worker` Edge Function and stores artifacts in the private `autonomiq-artifacts` bucket. The Redis-based document gateway in `app/api.py` and `app/worker.py` is legacy scaffolding and is not the production workflow path. Do not configure Render, `RENDER_REDIS_URL`, or an external Redis service for Website Lab or production document execution.

Supported workflow document formats are PDF, DOCX, XLSX and PPTX. Production document actions must be verified through a real workflow run and private artifact download.
