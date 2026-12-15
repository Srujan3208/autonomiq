# AUTONOMIQ

**AI-native workflow automation.** Build visual workflows, use AI agents, connect approved integrations, and execute multi-step tasks with durable workflow state.

> **Backend status (verified 2026-12-02):** AUTONOMIQ runs on the dedicated Supabase Project2 environment. The deployed workflow engine includes AI request planning, OAuth handling, a model gateway, webhook and schedule dispatch, execution history, and private artifacts. The live document node accepts PDF, DOCX, XLSX and PPTX definitions; the code node now runs inside a restricted QuickJS WASM sandbox. OAuth readiness and missing provider permissions are now reported by the backend; real provider connections still require account consent and credentials. See [the backend capability audit](docs/backend-current-state.md) for supported actions and blockers.

## Architecture

| Layer | Current implementation |
|---|---|
| Web app | Next.js / React / TypeScript |
| Hosting | Vercel project `autonomiq` |
| Backend control plane | Supabase Edge Functions |
| Database | Supabase PostgreSQL 17 |
| Auth and tenancy | Supabase Auth, workspace membership and RLS |
| Workflow execution | PostgreSQL-backed jobs, leases, checkpoints, retries and dead-letter handling |
| AI | Shared Model Gateway, AI request plans and workspace agents |
| Integrations | OAuth-backed, workspace-scoped credentials stored through Supabase Vault |
| Files | Private Supabase Storage artifacts |
| Source control | GitHub: `Srujan3208/autonomiq` |

### Protected deployment target

- Supabase Project2: `bfcqbiewvpngscjybosp`
- Region: `ap-south-1` (Mumbai)
- Database: PostgreSQL 17
- Vercel project: `autonomiq`
- Development branch: `feature/autonomiq-universal-agent`

**Environment safety:** make AUTONOMIQ backend changes only in Project2. Never modify the unrelated Primary Supabase project or RAILNOVA resources. Never put service-role keys, OAuth tokens, bot tokens or provider secrets in frontend code, workflow definitions, logs or Git.

## Verified backend capabilities

- Workflow graph validation, dependency ordering, conditional branches and bounded parallel execution.
- Workspace-scoped job claiming, worker leases/heartbeats, persisted node checkpoints and recovery.
- Shared AI Model Gateway and workspace agent nodes.
- AI workflow builder/request-plan approval linkage.
- OAuth integration lifecycle and Vault-backed credential access.
- Gmail actions currently allowlisted: search, get, digest, send and reply (read/reply require Gmail read scope; send/reply require send scope).
- Google Sheets append, Slack message, GitHub issue creation, Microsoft mail send and WhatsApp Business send are registered actions; each still requires its provider connection and permissions.
- PDF, DOCX, XLSX and PPTX document generation in the active workflow worker; private artifacts remain in workspace-scoped Supabase Storage.
- Webhook receiver and scheduled workflow dispatch.
- Execution history, run steps, logs, checkpoints and dead-letter records.

These capabilities are not equivalent to a full connector marketplace. An action is usable only when its executor, OAuth scopes, provider configuration, credentials, approvals and end-to-end test are all present.

## Important limitations

- The active document worker accepts all four formats, but document output has not yet passed a real end-to-end file-open test for every format in a connected production workflow.
- The PDF renderer currently uses the built-in Helvetica font and substitutes unsupported Unicode characters. It is not suitable for Kannada or other non-Latin scripts until an embedded Unicode font pipeline is added.
- Google Drive and Google Calendar actions are registered, but the connected Google grant still needs Drive and Calendar consent.
- Telegram, Discord, SMS, Outlook inbox read, CRM, social publishing, e-commerce, finance, education, healthcare, travel and government-specific connectors are not yet verified as executable.
- The JavaScript code node is enabled through QuickJS WASM isolation with a 250 ms execution deadline, 16 MB memory cap, 512 KB stack cap and no host network/Deno/environment APIs. Generic HTTP remains disabled until an outbound proxy provides DNS-pinned destination allowlisting and redirect revalidation.
- The legacy `database` node alias is a JSON mapper, not an arbitrary database connector.
- Personal WhatsApp account automation is not supported. Use the official WhatsApp Business Platform only.
- Production uses Vercel plus Supabase Project2. Render is not used.

## Local development

### Web app
```bash
cd apps/web
npm install
npm run dev
npm run typecheck
```

### API scaffold
```bash
cd services/api
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

The Python API scaffold is not the production workflow execution backend; production workflow execution currently runs through Supabase Edge Functions.

## Engineering rules

1. Extend the existing request-plan → approval → workflow-run path; do not create a competing execution engine.
2. Keep AI planning separate from deterministic execution.
3. Validate every workflow node before any side effect runs.
4. Keep credentials out of workflow JSON and source control; resolve them server-side from Vault.
5. Enforce workspace ownership on every lookup and mutation.
6. Require approval for high-impact actions such as external messages, publishing, payments, deletions and sensitive data access.
7. Use idempotency keys for external side effects and never blindly replay an uncertain payment/message.
8. Persist step outputs/checkpoints and resume only from verified completed steps.
9. Treat provider quotas, OAuth scopes, API reviews and user consent as hard prerequisites.
10. Do not mark a connector complete until its real provider API has passed an authenticated end-to-end test.

## Design system

- Obsidian: #05060F
- Electric Indigo: #283BFF
- Tropical Mint: #35FEE4

## Contributing

Review [the backend capability audit](docs/backend-current-state.md) and [docs/architecture.md](docs/architecture.md) before changing execution or tenancy behavior.

## License

MIT — see [LICENSE](LICENSE).


## Website Lab: GitHub Actions browser runtime

- The Website Lab browser queue is executed by the GitHub Actions workflow `.github/workflows/website-audit-runner.yml` on the default branch. It checks out `feature/autonomiq-universal-agent`, installs Playwright Chromium and polls the Supabase Project2 queue every five minutes.
- Configure the repository Actions secret `SUPABASE_SERVICE_ROLE_KEY` for Project2. The workflow already targets the Project2 URL and skips browser execution until this secret is present. Only the repository owner needs GitHub access; customers run tests from AUTONOMIQ and do not need GitHub accounts or repository permissions.
- When Chromium reaches a password form, the job pauses with `awaiting_credentials`. The Website Lab UI asks for the login URL, username and password. The authenticated `website-audit-auth-session` Edge Function verifies the user's session and job ownership, then invokes a service-role-only RPC that stores the credential payload encrypted in Supabase Vault; it is never included in job options, AI prompts, logs or screenshots. Input values are masked in browser screenshots. The secret expires after 60 minutes and is deleted after completion, terminal failure, user deletion or queue expiry cleanup.
- The login handoff is limited to the target website and its subdomains and common username/password forms. CAPTCHA, MFA and third-party SSO are not bypassed and may remain partially testable.
- Website Lab refreshes runner health independently and displays an explicit offline/setup state instead of claiming a queued audit is live without a recent heartbeat.
- The live panel displays refreshed Chromium screenshots and an event timeline, not a continuous video stream. Clicks are counted only when Playwright confirms the interaction; purchases, messages, form submissions and destructive actions remain blocked or approval-gated.
- The Render deployment manifest was removed. The Project2 claim RPC now requires the `github-actions` runner identity; the previous no-argument worker claim is no longer authorized. Any already-provisioned Render service must still be removed from its provider dashboard by the account owner; no Render service was accessed or deprovisioned here.


## Frontend runtime and checks

- Node.js: `>=20.9.0 <27` (the Vercel project currently runs Node 26.x).
- Framework: Next.js 16.5.1 with the `src/proxy.ts` request entrypoint.
- Linting: ESLint 10 with the native flat configuration in `apps/web/eslint.config.mjs`.
- Run frontend checks from `apps/web`: `npm run lint` and `npm run build`.
- The existing effect-driven data-loading patterns are currently reported as lint warnings while they are migrated incrementally; they are not hidden from the lint output.
