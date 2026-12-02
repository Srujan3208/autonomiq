# AUTONOMIQ Render worker

This worker is an isolated document-generation service. Supabase Project2 remains the system of record for tenant data, workflow state, credentials and private artifacts.

## Queue contract

Queue: `autonomiq:document-jobs`

Message schema (JSON):
```json
{
  "kind": "document.generate",
  "workspace_id": "UUID",
  "job_id": "UUID",
  "run_id": "UUID",
  "payload": {
    "format": "xlsx",
    "title": "Invoices",
    "columns": ["Invoice", "Amount"],
    "rows": [["INV-001", 1250]]
  }
}
```

Never put OAuth tokens, API keys, signed URLs, or other credentials in this message. The worker receives only a document task and uses its server-side Project2 credential to store the artifact under the given workspace's private artifact prefix.

## Required worker environment

- `SUPABASE_URL`: Project2 URL only.
- `SUPABASE_SERVICE_ROLE_KEY`: Project2 service-role secret, stored in Render's secret environment settings only.
- `RENDER_REDIS_URL`: populated from the Render Key Value private connection.
- `WORKER_QUEUE`: defaults to `autonomiq:document-jobs`.

Do not set any Primary Supabase project credentials here.

## Document engine

Formats: PDF, DOCX, XLSX, PPTX. Input shapes are documented by the registered document node config. XLSX rows are bounded and formula-leading strings are escaped. Artifacts are uploaded to the private `autonomiq-artifacts` bucket under the workspace-scoped path.

## Important integration status

The current production workflow dispatcher claims jobs directly from Supabase PostgreSQL via scoped claim RPCs. The Render Redis queue is an auxiliary document queue and is not yet used by the live workflow engine. Do not claim the Render worker is handling production runs until the authenticated producer, durable acknowledgement/retry contract and end-to-end run test have been deployed.
