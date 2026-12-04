# AUTONOMIQ — Client Handover Notes

## Architecture
- Web application: Next.js on Vercel.
- Backend: Supabase Postgres, Auth, Edge Functions, Vault and Storage.
- Source control: GitHub repository `Srujan3208/autonomiq`.
- Production data remains in the Mumbai Supabase project. Do not replace the production branch with the prototype `main` branch.

## Integrations and credentials
- OAuth connections: Google Workspace, Slack, GitHub and Microsoft 365.
- Service credentials: WhatsApp Cloud API, Telegram Bot, Discord Webhooks and Twilio SMS.
- AI model API keys: OpenRouter, Groq, Google Gemini, NVIDIA NIM, Coarena, OpenAI, xAI, DeepSeek, Mistral AI, Together AI, Fireworks AI, Cerebras, SambaNova, Cohere, DeepInfra, Qwen / DashScope and Moonshot AI.
- Provider keys are submitted to authenticated server endpoints and stored through Supabase Vault. The browser receives provider metadata only; it must never receive the stored key.
- Coarena's published Model API terms state that prompts, replies, reasoning and tool calls are stored and may be used in datasets it licenses. Do not route confidential or sensitive content to Coarena unless the workspace owner has reviewed and accepted those terms. Its Model API requires an account holder aged 18 or older.
- OAuth providers still require their own developer application credentials, redirect URI registration, scopes and provider-side approval.

## AI Memory
1. Open **AI Memory** in the workspace sidebar.
2. Add a preference, context item, fact or working instruction.
3. New entries are pending by default.
4. Approve only content that should be used by agents.
5. Approved, non-expired memories are supplied to workflow AI-agent runs and Multi-agent Studio.
6. Archive or permanently delete entries when no longer needed.

Memory is user-scoped within the workspace. Memory text is treated as untrusted context and cannot override system instructions, security policy or human approval requirements.

## Agent Marketplace
- Publish an active workspace agent with a unique slug.
- Choose public, unlisted or workspace visibility.
- Imported agents are created disabled. Configure the target workspace's model provider and permissions before enabling them.
- API credentials are never included in an agent snapshot.

## Automation Marketplace
- Publish a saved workflow version with a unique slug.
- Workflow snapshots are sanitized to remove credential and workspace connection references.
- Imported workflows are drafts. Reconnect integrations and review every node before activation.
- Unlisted listings are omitted from discovery and should be shared by direct listing link.

## Automation Simulation
- Select a saved workflow and run the static dry-run.
- Review missing connections, external side effects, unconnected nodes and inline secret warnings.
- Simulation does not execute nodes or call external APIs. It is a structural pre-flight report, not a guarantee of runtime success.

## Self-healing / retry policies
- Configure per-workflow retries in the Simulation workspace.
- Choose a retry count from 0–8 and fixed, linear or exponential backoff.
- Successful node checkpoints are retained between attempts.
- Permanent validation and permission failures are not retried.
- When an external integration/action may have completed before a timeout, automatic replay is blocked and manual review is required when the policy is enabled. Review the failed run before manually retrying.

## Multi-agent Studio
- Runs four sequential stages: Researcher → Planner → Executor → Verifier.
- Optional active workspace agents can be assigned to the stages.
- Approved AI Memory is included as context.
- The Executor creates a draft only; this feature does not itself send messages, make purchases, publish posts or perform other external side effects.
- Results are saved in AI conversation history.

## External setup still required before full client acceptance
- Add real API keys and complete OAuth app configuration for the client's accounts.
- Complete provider-by-provider live tests using client-approved sandbox accounts.
- Website Lab browser runner requires the repository Actions secret `SUPABASE_SERVICE_ROLE_KEY` and a fresh successful heartbeat. Never paste the secret into chat or source code.
- Instagram messaging requires Meta app permissions and a verified account. Amazon, Flipkart, Zomato and travel booking require supported partner APIs/adapters and are not represented as implemented merely because their names appear in a roadmap.
- Run authenticated concurrency/load tests against AI workflows and background queues. Public-page load tests do not prove 100–200 concurrent authenticated AI workflows.
- Complete security review, provider terms review, incident/recovery rehearsal and client acceptance testing before describing the platform as fully production-ready.

## Security rules for client operators
- Never share API keys in chat, tickets, screenshots or workflow prompts.
- Use least-privilege provider scopes and separate sandbox credentials from production credentials.
- Rotate and revoke keys immediately when a team member leaves or a credential is exposed.
- Require human approval for payments, purchases, publishing, destructive actions and other irreversible operations.
- Imported workflows must remain drafts until their integrations and permissions are reviewed.
