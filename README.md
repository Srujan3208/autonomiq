# AUTONOMIQ

**AI-native workflow automation.** Build visual workflows, orchestrate autonomous agents, connect APIs, and automate complex work in one open-source platform.

> Project status: early development — foundations are being built incrementally. APIs and integrations are not production-ready yet.

## Product direction

AUTONOMIQ combines two complementary systems:
- **Workflow engine:** deterministic execution of connected nodes, triggers, conditions, retries, and integrations.
- **Agent orchestration:** AI agents that reason, use tools, and complete multi-step tasks inside a workflow.

The initial release focuses on a visual workflow builder, a typed execution model, run history, and a small but reliable API surface.

## Technology

| Layer | Initial choice |
|---|---|
| Web app | Next.js, React, TypeScript |
| Workflow canvas | React Flow (`@xyflow/react`) |
| Styling | Tailwind CSS |
| API | Python, FastAPI, Pydantic |
| Agent orchestration | LangGraph (planned integration) |
| Data and auth | Supabase PostgreSQL / Auth (planned integration) |
| Local services | Docker Compose |

## Repository layout

```text
apps/web/          Next.js visual workspace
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

### API
```bash
cd services/api
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

The API health endpoint is `http://localhost:8000/health` and interactive API docs are at `http://localhost:8000/docs`.

## Design system
- Obsidian: `#05060F`
- Electric Indigo: `#283BFF`
- Tropical Mint: `#35FEE4`

## Principles
1. Open source and local-development friendly.
2. Secrets never belong in workflow JSON or source control.
3. Validate workflow graphs before execution.
4. Keep deterministic automation separate from probabilistic agent reasoning.
5. Make execution state observable and recoverable.

## Roadmap
- [x] Repository foundation and product direction
- [x] Initial web workspace shell
- [x] Initial API health endpoint and workflow contracts
- [ ] Persist workflows and executions
- [ ] Add visual node editing and graph validation
- [ ] Add worker queue, retries, and resumable runs
- [ ] Add secure credentials and integrations
- [ ] Add agent nodes and LangGraph adapter
- [ ] Add Supabase authentication and deployment configuration

## Contributing
Issues and pull requests are welcome. See [docs/architecture.md](docs/architecture.md) before proposing architectural changes.

## License
MIT — see [LICENSE](LICENSE).