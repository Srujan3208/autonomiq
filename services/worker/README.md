# AUTONOMIQ isolated workers

AUTONOMIQ production uses **Vercel + Supabase Project2**. Supabase owns the durable audit queue, credentials and result storage. **The currently configured Chromium executor is still a GitHub Actions job**; Supabase Edge Functions do not host a persistent Chromium process. The separate managed-browser executor is not deployed yet. Render and an external Redis queue are not part of the production Website Lab path.

## Website Lab — production browser runner

The primary Website Lab worker is the Supabase-triggered `website-audit-browserless-worker` Edge Function. It reports the `browserless` heartbeat, claims durable `website_audit_jobs` with `SKIP LOCKED`, and calls Browserless Cloud's managed Chromium API. `.github/workflows/website-audit-runner.yml` remains a manual emergency fallback.

- Supabase Cron invokes the Browserless worker every minute. When a workspace has connected Browserless, queued audits are claimed automatically. The GitHub fallback is not needed for normal customer operation.
- Uses Python 3.12 and Playwright 1.56.0 with Chromium on an isolated GitHub-hosted Linux runner.
- Claims durable jobs from Supabase Project2 using the `claim_website_audit_job` RPC.
- Writes job progress, click events, live browser screenshots and runner heartbeats to Supabase Project2.
- Stores the final PDF report and page/device screenshots in the private `autonomiq-artifacts` Storage bucket.
- The dashboard reads the workspace-scoped job, signs screenshot URLs and serves the PDF only to the authenticated owner/workspace.
- Customers do not need GitHub access, but the current backend still depends on the repository's GitHub Actions runtime. This is a known infrastructure limitation, not a customer configuration step.

### Browserless Cloud connection

The primary Playwright worker needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in its own secure runtime environment. The key must belong to Supabase Project2 only (project `bfcqbiewvpngscjybosp`, Mumbai `ap-south-1`). Never add the Primary project key, a user OAuth token, or a provider API key. Do not put this secret in chat or browser storage.

### Manual GitHub fallback

Configure `SUPABASE_SERVICE_ROLE_KEY` in the AUTONOMIQ repository's Actions secrets. Connect a Browserless API token in **Integrations → Browserless Cloud Browser**. The token is validated server-side and stored in Supabase Vault. The Browserless worker runs from the Supabase queue without a GitHub secret. Browserless Cloud receives website URLs and any credentials you explicitly submit through Website Lab; only use accounts and websites you are authorized to test.

The manual workflow pins the Project2 URL in its environment. If the secret is absent, the fallback runner fails before claiming jobs. It must never fall back to HTTP-only checks and mark a browser audit complete.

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
