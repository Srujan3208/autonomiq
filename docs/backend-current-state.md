# AUTONOMIQ backend capability audit

**Audit date:** 2026-12-02  
**Target:** Supabase Project2 `bfcqbiewvpngscjybosp` (Mumbai, `ap-south-1`)  
**Repository branch inspected:** `feature/autonomiq-universal-agent`

This document separates deployed code from the larger n8n-like product target. A connector is not considered done merely because a node appears in the UI or a database row exists.

## 1. Verified infrastructure

- Supabase Project2 reports `ACTIVE_HEALTHY`, PostgreSQL 17.12.
- 20 Edge Functions are deployed as ACTIVE, including OAuth, provider credential, scheduler, webhook and worker functions.
- Core deployed functions include `workflow-worker` v73, `model-gateway` v29, `integration-oauth` v26, `ai-workflow-builder-worker` v44, `ai-workflow-builder` v15, `ai-workflow-accept` v7, `webhook-receiver` v3, `workflow-schedule-dispatcher` v4 and `whatsapp-credentials` v1.
- The worker validates workflow graphs before execution, enforces known node kinds, persists step state/checkpoints, heartbeats job leases and resumes completed checkpoints. The Wait/Delay node now checkpoints and releases its lease, then resumes from the durable Postgres queue without keeping an Edge Function open. Safe transform operations include filter, split, merge, sort, unique, aggregate, templates, JSON parse/stringify and field mapping; arbitrary eval remains disabled. It now supports a workspace-isolated JSONB data store with bounded CRUD operations and RLS for direct authenticated access.
- Tables exist for workspaces, workflows, workflow versions/runs/steps/jobs, triggers, credentials, integrations, agents, request plans, approvals, audit events and dead letters.
- Supabase issue checks are complete. The only current warning is leaked-password protection disabled; it requires enabling in Supabase Auth settings. No health or performance issues were returned by the current issue check.
- Vercel reported no runtime error clusters in the inspected 24-hour window at the previous audit. The feature branch commit was promoted to Vercel production on 2026-12-02. The production deployment is READY and `https://autonomiq-nu.vercel.app` returned HTTP 200.

## 2. Multi-tenant credential security\n\n- Every integration credential and model-provider API key has an `owner_user_id` and a `sharing_scope` (`private` by default, or `workspace` only after the owner explicitly opts in). Existing credentials were backfilled to their original connector/creator and remain private.\n- Integration identity uniqueness is scoped by workspace, provider, external account and connecting user, so two workspace users can connect the same external account independently without overwriting each other's tokens.\n- The worker resolves integration credentials by workspace plus run requester ownership or explicit workspace sharing. Scheduled runs use the trigger creator as `requested_by`; private credentials are not available to unrelated members.\n- Model Gateway only loads the requesting user's own model-provider keys or keys explicitly shared with the workspace. Provider credential upserts are per user, not per workspace/provider.\n- Authenticated RLS exposes only a user's own credential metadata or workspace-shared metadata. Vault read/write RPCs remain service-role-only; browser users cannot call `read_vault_secret`. Credential-sharing changes are owner-only and audited through `integration-oauth?action=set-sharing`.\n- OAuth reconnect/disconnect is bound to the connecting user; one workspace administrator cannot silently use or disconnect another user's private connection.\n\n## 3. Current workflow node registry

| Node / action | Current status | Notes |
|---|---|---|
| Trigger, manual, webhook, schedule | Implemented | Workflow trigger and scheduler infrastructure exists |
| IF / condition | Implemented | equals, not_equals, contains, greater_than, less_than |
| Set / transform | Implemented | JSON mapping from upstream input |
| Database node | Implemented for workspace data store | Safe JSONB CRUD (`select`, `insert`, `update`, `delete`) over workspace-scoped collections; no arbitrary SQL; legacy mapping remains available when no operation is configured |
| AI agent | Implemented | Workspace agent or built-in prompt routed through Model Gateway |
| Integration node | Limited allowlist | Provider-specific actions below |
| PDF generation | Implemented, limited | Private artifact storage; Helvetica causes Unicode substitution |
| DOCX generation | Implemented, limited | Private artifact storage |
| XLSX generation | Implemented, limited | ExcelJS executor; requires columns and rows; bounded row count; private artifact storage |
| PPTX generation | Implemented, limited | PptxGenJS executor; 1–100 slide definitions; private artifact storage |
| Generic HTTP request | Disabled | A separate Node.js outbound proxy with DNS-pinned HTTPS connections, exact destination allowlists and redirect revalidation must be deployed and tested before enabling arbitrary URLs |
| JavaScript code/script | Implemented with limits | QuickJS WASM isolation; 32 KB source cap, 250 ms execution deadline, 16 MB memory cap, 512 KB stack cap; no host fetch/Deno/process/env access |

## 4. Integration actions in the live worker allowlist

| Provider | Registered actions |
|---|---|
| Google | `gmail.send`, `gmail.search`, `gmail.get`, `gmail.reply`, `gmail.digest`, `sheets.append`, `drive.search`, `drive.upload`, `calendar.list`, `calendar.create` |
| Slack | `chat.postMessage` |
| GitHub | `issues.create` |
| Microsoft 365 | `mail.send`, `outlook.search`, `outlook.get`, `outlook.reply`, `outlook.calendar.list`, `outlook.calendar.create`, `onedrive.search`, `onedrive.upload` | Requires Microsoft OAuth consent for Mail.Read, Mail.ReadWrite, Calendars.ReadWrite and Files.ReadWrite; real account tests remain pending |\n| Telegram Bot API | `telegram.sendMessage`, `telegram.sendPhoto`, `telegram.sendDocument` | Secure BotFather token setup is available through `telegram-credentials`; real sends require the workspace admin to connect a verified bot and provide a chat ID |
| Twilio SMS | `twilio.sendSms` | Workspace owner/admin verifies Account SID/Auth Token and sender number; Auth Token is stored in Vault; SMS sends require approval |\n| Discord Webhook | `discord.sendMessage` | Workspace owner/admin connects a verified Discord HTTPS webhook; URL is restricted to official Discord webhook hosts and stored in Vault |\n| WhatsApp Business | `whatsapp.send` |

Each action also requires a connected integration in the same workspace, a non-revoked Vault credential, sufficient OAuth scopes, provider-side app configuration, valid payloads and approval for every external write. The workflow worker and direct integration-action endpoint both enforce request-plan approval for external writes.

At audit time, the database had one Google integration connected. Its granted scopes were openid, email, profile, Gmail send and Google Sheets. It did **not** have Gmail read scope. Consequently, Gmail search/get/digest/reply cannot pass the worker's explicit scope check until the Google account is reconnected and grants Gmail read access. The OAuth source requests Gmail read, Google Drive file and Google Calendar event scopes, but an already stored credential does not gain any scope retroactively. Reconnect Google and grant the requested permissions before using the newly enabled actions.

Google Drive/Calendar and Microsoft Outlook/Calendar/OneDrive actions are implemented in the worker but require fresh provider consent for their respective scopes before real account tests. Telegram, Discord and Twilio send actions are deployed, with Vault-backed credential setup endpoints for each. A real Telegram send requires a verified BotFather token and chat ID. Discord requires a verified webhook URL. Twilio requires an Account SID, Auth Token and active sender number. Microsoft Graph actions require Microsoft 365 OAuth configuration and consent. CRM and social integrations remain unimplemented/unverified. Twilio SMS credential setup and send action are deployed; real delivery requires a verified Twilio account, an approved request plan and an E.164 destination. Discord webhook actions and Vault-backed credential setup are now deployed; real delivery requires an admin to connect a valid Discord webhook. Google Drive and Calendar executors are deployed but await renewed OAuth consent before real account tests. WhatsApp credentials function exists, but a configured business account and Meta credentials/webhook verification are still required.

## 5. The user's n8n-style target categories

| Category | Current backend evidence | Remaining implementation / external dependency |
|---|---|---|
| Communication | Gmail send/search/get/reply/digest, Slack send, Microsoft mail send, WhatsApp send registered | SMS, Discord, multi-channel routing, inbox watch and verified provider credentials |
| AI-powered automation | Agent node, Model Gateway, AI request planning and knowledge infrastructure | Durable tool-calling supervisor, multi-agent coordination, budget policy, verified task-specific tools |
| Documents and files | PDF/DOCX/XLSX/PPTX generation and private artifact storage | Drive/OneDrive file operations, conversion, merge/split/compression, templates and full artifact QA |
| Business and office | Workflow primitives and schedules | HR, attendance, leave, payroll, procurement, expenses, inventory, vendor and CRM connectors |
| Website and SaaS | Auth/workspace infrastructure, webhook receiver, workflow API and execution engine | Subscription/payment lifecycle, OTP and account event connectors, backup workflows and provider-specific webhook signatures |
| Social media | No publishing executor verified | Official platform APIs, app review/permissions, scheduling, publishing, comments and analytics |
| E-commerce | No connector verified | Shopify/WooCommerce, orders, inventory, shipping, refunds and payment reconciliation |
| Finance and accounting | No accounting/bank connector verified | GST/invoice processing, receipts, expenses, reconciliation and financial controls |
| Education | AI/document/workflow primitives | LMS/student/attendance/assessment connectors and verified evaluation safeguards |
| Developer and IT | GitHub issue creation; Vercel deployment/runtime monitoring available through connected tooling | GitHub PR/code review actions, Jira, CI/CD events, incident, cloud and security integrations |
| Lead generation and sales | AI and workflow primitives | Permitted lead sources, CRM, validation, scoring, assignment and outreach consent controls |
| Travel and booking | No booking connector verified | Provider APIs, inventory, payment and cancellation workflows |
| Healthcare | No healthcare connector verified | Compliant provider APIs, strict PHI controls, access logging and consent |
| Government and community | Generic workflow/webhook primitives | Department/Panchayat connectors, notice/complaint/scheme workflows and verified public-data integrations |
| Advanced agents | Single agent node with gateway routing | Multi-agent supervisor, restricted tool registry, approval gates and robust resumability |
| End-to-end business processes | Graph execution, dependencies, checkpoints and run history | Real connector coverage, cross-system idempotency, output verification and recovery testing |

## 6. Production safety constraints

1. Keep the existing shared request planner, request-plan approval, workflow compiler and worker as the single execution path.
2. Do not allow an LLM to generate SQL or arbitrary code for direct execution.
3. HTTP actions must enforce HTTPS by default, hostname allowlists or explicitly approved destinations, DNS resolution checks, private/loopback/link-local/metadata IP blocking, redirect revalidation, bounded response size, timeouts and per-workspace rate limits. A hostname-only denylist is not sufficient against DNS rebinding.
4. Code execution requires an isolated ephemeral sandbox with CPU, memory, wall-clock, filesystem and network limits. Never execute user code in the Edge Function process.
5. Keep OAuth refresh/access tokens and API keys in Supabase Vault. Never return secrets to the browser or store them in workflow definitions.
6. Verify workspace ownership before reading integration metadata or resolving credentials.
7. Require explicit human approval for sending/publishing externally, deleting data, financial actions and sensitive records.
8. Use idempotency keys and provider request IDs. Retry only operations known to be safe; never blindly retry payment/refund/message operations when the provider outcome is unknown.
9. Store UTC timestamps and explicit IANA time zones for schedules.
10. Treat incoming webhook signatures, timestamps and event IDs as untrusted until verified; enforce replay windows and deduplicate deliveries.

## 7. Immediate external setup blockers

- Reconnect the Google account and grant Gmail read access for inbox-reading automations. Drive and Calendar scopes are separate and must be deliberately requested and consented to.
- Connect a Telegram bot token through `telegram-credentials` (workspace owner/admin only); the function verifies the token with Telegram and stores it in Supabase Vault. Then test a sendMessage action to a chat ID.
- Configure Meta WhatsApp Business Cloud API app, phone-number ID, access token, webhook URL and verification secret. Do not use personal WhatsApp scraping.
- Configure OAuth/API credentials and any required app review for each social, CRM, commerce, payment, Microsoft, Slack and developer provider.
- Provision a trusted outbound HTTP egress proxy before enabling arbitrary destination requests. The code node is now enabled only through the restricted QuickJS sandbox.
- Select and provision a trusted Unicode font for PDF output; current renderer substitutes unsupported glyphs.

These are real authorization/provider requirements, not missing prompts that can safely be bypassed by backend code.

## 8. Production deployment status\n\n- Production deployment is READY at `https://autonomiq-nu.vercel.app`; the root route returned HTTP 200.\n- Supabase Project2 functions are independently deployed and active; the workflow worker is v72 and OAuth readiness is v22.\n- No Render resources are part of the AUTONOMIQ production architecture.\n\n## 9. Verification baseline

At audit time:
- Workflow runs: 9 succeeded, 3 failed (historical snapshot; the three failures are classified and were not replayed).
- Workflow jobs: 9 completed, 3 dead-lettered.
- Runtime error clusters in Vercel's inspected 24-hour window: none.
- Supabase health advisor: no findings.
- Supabase security advisor: leaked-password protection disabled warning.
- Supabase performance advisor: 48 unused-index findings; review with production query statistics before any index removal.

Do not replay the three historical dead letters automatically. The retry RPC now validates the immutable workflow version and checks the original run actor's credential ownership/sharing and required provider scopes before queueing a retry. The empty workflow is rejected until repaired; the AI-generated Gmail workflow's earlier requestPlanId failure is fixed in the worker, but Gmail read consent is still missing.

## 11. Completion definition

A category is complete only after all of the following are true:
- Its server-side connector/action implementation is deployed.
- Credentials are stored and rotated securely.
- OAuth scopes/provider permissions are least-privilege and verified.
- Workspace isolation and RLS tests pass.
- Request planner can construct a valid plan and obtain required approval.
- Worker executes the action with idempotency, bounded retries and checkpointing.
- A real connected provider test verifies the side effect and returned artifact/event.
- Failure, timeout, revocation, duplicate webhook and retry cases are tested.
- Logs redact credentials and include traceable run/step/provider IDs.

A UI node, seeded catalog row, or successful mock test alone does not meet this definition.


## 12. Production follow-up verification — 2026-12-03

- workflow-worker was deployed as version 84. Its failure path now classifies known permanent configuration, validation, missing-consent, missing-credential, invalid-recipient, approval and JavaScript reference errors as non-retryable. The worker records retryable=false in the failure payload for these cases.
- The private atomic workflow finalizer now sends retryable=false failures directly to the dead-letter state rather than consuming all five attempts. Unclassified provider/network errors, including rate limits and server failures, remain retryable with backoff.
- The change is additive: callers that do not provide a retryability flag retain the existing bounded-retry behavior.
- The worker change is committed on feature/autonomiq-universal-agent as d5f39dae81e3723d6b606fb0165a87e8dc235a23. Supabase reported the deployed worker ACTIVE at version 84.
- Two duplicate daily Gmail-send schedule triggers were paused because they had no linked approved request plan. They are not silently authorized to send mail. They can be re-enabled only after a valid approved plan is linked and the owner explicitly authorizes the recurring sends.
- Current database snapshot: 20 succeeded workflow runs, 10 failed historical runs, 20 completed jobs, 10 dead-letter jobs, 18 active workflow definitions and 7 drafts. The 10 historical dead letters were not replayed because some represent external-send attempts or invalid workflows and replay could cause duplicate side effects.
- One Google integration is connected and now has Gmail read/modify/send, Drive file/metadata, Calendar events and Sheets scopes. This resolves the missing Gmail-read scope shown in the earlier audit, but OAuth-backed actions still need authenticated live tests.
- Five model-provider credentials are stored in Vault (OpenRouter, Groq, Gemini, NVIDIA and Coarena). The latest recorded health snapshot showed Groq healthy; OpenRouter, Gemini, NVIDIA and Coarena degraded due to network/rate-limit errors. Credentials existing in Vault are not proof that every model endpoint is currently usable.
- Supabase security advisor still reports leaked-password protection disabled. This is an Auth dashboard setting and was not changed through the available project-management API.
- Real external-provider delivery tests, Meta WhatsApp Business configuration, Telegram/Discord/Twilio credentials, Microsoft OAuth configuration, social/CRM/e-commerce/finance connectors, and secure arbitrary-HTTP egress remain external setup or implementation blockers. They are not marked complete.

This follow-up does not change the completion definition in Section 11: only authenticated end-to-end provider tests can promote an integration to fully verified.


## 14. Website Lab and browser runner update (2026-12-04)

- The production browser runner path is moving to GitHub Actions; no Render deployment manifest remains on the active application branch.
- Supabase Project2 now supports the `awaiting_credentials` audit state, a workspace/user-bound Vault credential handoff, expiry cleanup, and a runner claim RPC that only accepts `github-actions`.
- The Website Lab UI pauses when Chromium detects a password form and presents an in-app login form. The authenticated `website-audit-auth-session` Edge Function validates the caller and job ownership; its service-role-only SQL RPC checks the target host and writes the secret to Supabase Vault. Browser clients cannot execute the Vault-writing RPC directly. The worker reads it only for that job, masks form inputs in screenshots, clears it from memory after the browser run, and deletes the Vault secret on completion, terminal failure, deletion or expiry cleanup.
- The Playwright runner source is `services/worker/app/website_audit_runner.py`; the scheduled workflow is `.github/workflows/website-audit-runner.yml` on the default branch. It checks out `feature/autonomiq-universal-agent`, uses only Project2 service credentials and updates the GitHub Actions runner heartbeat.
- Required one-time owner setup: add the repository Actions secret `SUPABASE_SERVICE_ROLE_KEY` for Project2; the workflow already targets the Project2 URL. Until those secrets exist, the workflow cannot connect to the queue. Customers do not need GitHub access.
- Browser execution uses stepwise screenshot refreshes and event records, not continuous video. The common same-site username/password flow is supported; CAPTCHA, MFA, third-party SSO and unusual login selectors remain limitations. No purchases, external messages, destructive actions or form submissions are automated.
- The legacy no-argument browser claim RPC was removed so the prior worker cannot claim new jobs. An already-provisioned Render service was not accessed or stopped; remove it from the Render dashboard separately if it still exists. It is not part of the new execution path.
- The login guard email regex was corrected in deployed `auth-login-guard` v5; the prior double-escaped pattern rejected ordinary email addresses before sign-in.
