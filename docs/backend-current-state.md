# AUTONOMIQ backend capability audit

**Audit date:** 2026-12-02  
**Target:** Supabase Project2 `bfcqbiewvpngscjybosp` (Mumbai, `ap-south-1`)  
**Repository branch inspected:** `feature/autonomiq-render-worker-foundation`

This document separates deployed code from the larger n8n-like product target. A connector is not considered done merely because a node appears in the UI or a database row exists.

## 1. Verified infrastructure

- Supabase Project2 reports `ACTIVE_HEALTHY`, PostgreSQL 17.12.
- 20 Edge Functions are now deployed as ACTIVE after the Telegram credential function was added.
- Core deployed functions include `workflow-worker` v71, `model-gateway` v28, `integration-oauth` v18, `ai-workflow-builder-worker` v44, `ai-workflow-builder` v15, `ai-workflow-accept` v7, `webhook-receiver` v3, `workflow-schedule-dispatcher` v4 and `whatsapp-credentials` v1.
- The worker validates workflow graphs before execution, enforces known node kinds, persists step state/checkpoints, heartbeats job leases and resumes completed checkpoints. The Wait/Delay node now checkpoints and releases its lease, then resumes from the durable Postgres queue without keeping an Edge Function open. Safe transform operations include filter, split, merge, sort, unique, aggregate, templates, JSON parse/stringify and field mapping; arbitrary eval remains disabled. It now supports a workspace-isolated JSONB data store with bounded CRUD operations and RLS for direct authenticated access.
- Tables exist for workspaces, workflows, workflow versions/runs/steps/jobs, triggers, credentials, integrations, agents, request plans, approvals, audit events and dead letters.
- Supabase security advisor returned one warning: leaked-password protection disabled. Performance advisor reported 48 unused-index findings (informational; do not delete indexes without workload analysis). Health advisor returned no findings.
- Vercel reported no runtime error clusters in the inspected 24-hour window at the previous audit. A new preview build of the AUTONOMIQ feature branch completed successfully on 2026-12-02; this did not promote production.

## 2. Current workflow node registry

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
| Generic HTTP request | Disabled | SSRF/egress allowlist controls are not in place |
| Arbitrary code/script | Disabled | No isolated sandboxed execution environment |

## 3. Integration actions in the live worker allowlist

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

## 4. The user's n8n-style target categories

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

## 5. Production safety constraints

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

## 6. Immediate external setup blockers

- Reconnect the Google account and grant Gmail read access for inbox-reading automations. Drive and Calendar scopes are separate and must be deliberately requested and consented to.
- Connect a Telegram bot token through `telegram-credentials` (workspace owner/admin only); the function verifies the token with Telegram and stores it in Supabase Vault. Then test a sendMessage action to a chat ID.
- Configure Meta WhatsApp Business Cloud API app, phone-number ID, access token, webhook URL and verification secret. Do not use personal WhatsApp scraping.
- Configure OAuth/API credentials and any required app review for each social, CRM, commerce, payment, Microsoft, Slack and developer provider.
- Decide and provision a sandbox runtime before enabling arbitrary code nodes.
- Select and provision a trusted Unicode font for PDF output; current renderer substitutes unsupported glyphs.

These are real authorization/provider requirements, not missing prompts that can safely be bypassed by backend code.

## 7. Render and preview deployment status\n\n- A Vercel preview build for `feature/autonomiq-render-worker-foundation` completed with Next.js compilation, type checking and generation of all 25 static pages. Existing lint and Supabase Edge Runtime warnings remain, and npm audit reported one high and one moderate advisory. Production was not promoted.\n- A Render Blueprint is present in the Render workspace, but its plan requires payment information for the private gateway and background worker services. No Render resources have been created.\n- The Render Redis queue is not yet connected to the live Supabase job-claim path; do not mark the Render worker operational until a durable producer/acknowledgement/retry bridge and end-to-end execution test are in place.\n\n## 8. Verification baseline

At audit time:
- Workflow runs: 9 succeeded, 3 failed (historical snapshot; the three failures are classified and were not replayed).
- Workflow jobs: 9 completed, 3 dead-lettered.
- Runtime error clusters in Vercel's inspected 24-hour window: none.
- Supabase health advisor: no findings.
- Supabase security advisor: leaked-password protection disabled warning.
- Supabase performance advisor: 48 unused-index findings; review with production query statistics before any index removal.

The three failed historical runs must be individually classified before replay. In particular, a Gmail read-scope failure requires reconnecting the account; a workflow with no nodes is invalid and should not be replayed.

## 9. Completion definition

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
