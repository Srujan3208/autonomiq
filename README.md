# AUTONOMIQ

**AI-native workflow automation.** Build visual workflows, orchestrate autonomous agents, connect APIs, and automate complex work in one open-source platform.

> Project status: frontend-first development. The current workspace is an interactive UI prototype; backend integrations and real workflow execution are not connected yet.

## Frontend workspace

The Next.js application currently includes these navigable screens:

- **Workflows:** React Flow canvas, draggable nodes, connectable handles, node palette, node inspector, node editing/deletion, workflow rename and draft creation.
- **AI Agents:** agent overview cards and creation entry points.
- **Integrations:** searchable connector catalog and local UI selection state.
- **Executions:** sample run history with status filters and summary metrics.
- **Templates:** searchable, category-filtered workflow starter gallery.
- **Credentials:** UI-only credential vault preview. Never enter real secrets; values are not securely stored.
- **Settings:** general, profile, appearance, security, notifications and plan preference screens.
- **Help & docs:** product help entry points and repository link.

All dashboard metrics, sample execution records, agent cards, and connector catalog entries are illustrative frontend data. UI interactions are local to the browser and are not persisted to a backend.

## Technology

| Layer | Choice | Status |
|---|---|---|
| Web app | Next.js, React, TypeScript | In development |
| Workflow canvas | React Flow (@xyflow/react) | Interactive prototype |
| Styling | Custom CSS design system | Implemented |
| API | Python, FastAPI, Pydantic | Initial scaffold |
| Agent orchestration | LangGraph | Planned |
| Data and auth | Supabase PostgreSQL / Auth | Planned |
| Local services | Docker Compose | Initial API container |

## Repository layout

```text
apps/web/          Next.js workspace and visual workflow editor
services/api/      FastAPI backend and workflow contracts
docs/              Architecture and development notes
infra/             Local container setup
```

## Quick start

### Web app
```bash
cd apps/web
npm install
npm run dev
```

Open http://localhost:3000.

### API (optional during frontend-first development)
```bash
cd services/api
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

API health: http://localhost:8000/health. Interactive docs: http://localhost:8000/docs.

## Design system
- Obsidian: #05060F
- Electric Indigo: #283BFF
- Tropical Mint: #35FEE4

## Frontend-first roadmap
- [x] Establish product shell and responsive design system
- [x] Build visual workflow canvas and node palette
- [x] Add node selection, connection, editing and deletion
- [x] Add AI Agents, Integrations, Executions and Templates screens
- [x] Add Credentials, Settings and Help screens
- [ ] Complete dedicated agent builder and agent testing UI
- [ ] Add real workflow list, create/save/import/export and version history UI
- [ ] Add integration detail pages and OAuth connection UX
- [ ] Add execution detail timeline, logs and retry UX
- [ ] Add responsive QA, accessibility checks and production build verification
- [ ] Only after frontend sign-off: connect authentication, persistence, credentials and execution APIs

## Architecture principles
1. Keep deterministic workflow execution separate from AI agent reasoning.
2. Validate workflow graphs before execution.
3. Persist node state transitions so runs can recover after worker restarts.
4. Use idempotency keys for external side effects where supported.
5. Keep credentials out of workflow definitions and source control.

## Security note
The current frontend is a prototype. Credentials are not securely stored, user identity is not authenticated, and execution data is mock content. Do not enter real secrets or treat demo controls as production automation.

## Contributing
Issues and pull requests are welcome. See docs/architecture.md before proposing architectural changes.

## License
MIT — see LICENSE.

## Portfolio

Project overview, architecture notes and current implementation status: https://srujan-portfolio-dun.vercel.app/projects/autonomiq/

Author: [Srujan](https://srujan-portfolio-dun.vercel.app/srujan/)

## Live deployment

- **Website:** https://autonomiq-nu.vercel.app/
- **Portfolio overview:** https://srujan-portfolio-dun.vercel.app/projects/autonomiq/

The repository describes a frontend-first prototype. Backend persistence, connected integrations, secure credential storage and real workflow execution must be completed before treating it as a production automation service.
