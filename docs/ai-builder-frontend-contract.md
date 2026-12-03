# AUTONOMIQ AI Builder – frontend integration contract

## Current UI
The AI Builder lives at `/ai-builder` and is linked from the existing workspace sidebar. It preserves the existing home dashboard and workflow editor.

## Planner API contract (required backend dependency)
The page currently calls `POST /api/ai/plan` with:
```json
{
  "prompt": "Natural-language automation request",
  "model": "auto",
  "mode": "workflow_plan",
  "responseFormat": "workflow_spec"
}
```

Expected successful response:
```json
{
  "plan": {
    "title": "Customer onboarding",
    "summary": "Workflow plan summary",
    "steps": [
      {"id":"step-1","title":"Receive signup","description":"Receive a website event","kind":"trigger"}
    ],
    "integrations": [
      {"name":"Google Sheets","reason":"Store customer data","connected":false}
    ],
    "questions": [],
    "workflow": {"nodes":[],"edges":[]}
  }
}
```

The frontend reports a clear unavailable state when this endpoint is absent; it does not fabricate a successful plan or claim that a workflow has been saved or activated.

## Credential and approval safety
- Never collect secrets in the ordinary prompt/chat.
- Use the existing authenticated integration/credential APIs and server-side vault.
- OAuth should be used where supported.
- Workflow activation and external side effects require explicit user approval.
- The planner must return required integrations and permission rationale without receiving secret values.

## Existing APIs inspected
- `GET/POST /api/workflows` – workspace-authenticated workflow persistence with graph validation.
- `GET/POST /api/runs` – workspace-authenticated run history and durable enqueue.
- `GET/POST /api/agents` – agent records.
- `GET/POST /api/integrations` – integration records and secure secret storage RPC.
- `GET/POST /api/providers` – provider registration and model-catalogue synchronization.

## Remaining frontend/backend integration work
- Implement and authenticate `POST /api/ai/plan` using the existing model gateway and structured output.
- Return the live model catalogue and provider capability metadata to the model selector.
- Apply generated workflow JSON to the existing editor through a shared typed workflow schema.
- Add OAuth authorization and callback flows for providers that support OAuth.
- Complete team/workspace invitation and role-management screens only against verified team APIs.
- Add execution detail and retry screens against actual run/node event data.
- Add browser-level regression tests and responsive screenshots.
