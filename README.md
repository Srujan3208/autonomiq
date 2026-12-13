# AUTONOMIQ — AI-Native Workflow Automation

AUTONOMIQ is an AI-native workflow automation platform concept. Its goal is to let users design workflows visually, connect services and coordinate AI agents to automate multi-step work.

## Problem it addresses

Repeated tasks often require moving information between applications, calling APIs and handling decisions step by step. AUTONOMIQ explores a visual, extensible workspace for designing and eventually executing those processes.

## Main product areas

- **Workflow canvas:** visual node-based workflow editor built around React Flow.
- **Node palette:** discover and add workflow building blocks.
- **Node inspector:** configure selected node properties.
- **Connections:** connect node handles to express workflow structure.
- **Workflow editing:** select, edit and delete nodes; rename workflows and create drafts.
- **AI Agents:** agent overview and creation entry points.
- **Integrations:** searchable connector catalogue and selection UI.
- **Executions:** run-history interface with status filters and summary metrics.
- **Templates:** searchable workflow starter gallery.
- **Credentials:** credential-vault interface preview.
- **Settings and Help:** product preferences and help entry points.

Important: dashboard metrics, sample runs, connector entries and agent cards are illustrative UI data in the current frontend prototype. They are not evidence of connected services or real execution.

## Technology stack

| Technology | Role | Status |
|---|---|---|
| Next.js | Web application framework | Frontend |
| React + TypeScript | UI and type-safe logic | Frontend |
| React Flow / `@xyflow/react` | Visual workflow canvas | Implemented UI |
| Custom CSS | Product design system | Implemented |
| Python + FastAPI | API service foundation | Initial scaffold |
| Pydantic | API data validation | Initial scaffold |
| LangGraph | Agent orchestration | Planned |
| Supabase PostgreSQL / Auth | Persistence and identity | Planned |
| Docker Compose | Local service setup | Initial API container |
| Vercel | Frontend deployment | Deployed |

## Architecture direction

```text
Web application
  ├── Workflow editor
  ├── Agent and integration workspace
  └── Execution history
          │
          ▼
      API service
          │
   Workflow validator
          │
   Execution orchestrator
      ├── Deterministic nodes
      ├── AI agent nodes
      └── Integration adapters
          │
          ▼
  Database / queue / external APIs
```

This diagram describes the target architecture, not a claim that all services are currently connected.

## Run locally

### Web application

```bash
cd apps/web
npm install
npm run dev
```

Open http://localhost:3000.

### API scaffold

```bash
cd services/api
python -m venv .venv
# Activate the virtual environment
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

API health endpoint: http://localhost:8000/health.

## Live website

- **Application:** https://autonomiq-nu.vercel.app/
- **Portfolio overview:** https://srujan-portfolio-dun.vercel.app/projects/autonomiq/

## Security and current limitations

- The current frontend is a prototype; authentication and workflow persistence are not connected.
- Credential UI is not a secure vault. Never enter real secrets.
- Sample executions and metrics are illustrative.
- Real execution requires server-side validation, durable job state, retries, idempotency, audit trails and secure credential handling.

## Roadmap

1. Complete agent builder and agent testing experience.
2. Add workflow save, import/export and version history.
3. Implement OAuth connections and integration adapters.
4. Build execution engine, durable queue and execution logs.
5. Add secure credentials, authentication and persistence.
6. Add workflow validation, retries, observability and tests.

## Author

**Srujan** · [GitHub](https://github.com/Srujan3208)
