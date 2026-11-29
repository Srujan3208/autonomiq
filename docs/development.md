# Development guide

## Prerequisites

- Node.js 20.9 or newer and npm
- Python 3.11 or newer
- Git

## Start the web workspace

```bash
cd apps/web
npm install
npm run dev
```

Open `http://localhost:3000`.

## Start the API

```bash
cd services/api
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\\Scripts\\activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
```

Open `http://localhost:8000/docs` for the interactive API reference.

## Run API tests

From `services/api` with the virtual environment active:

```bash
pytest -q
```

## Run with Docker Compose

From the repository root:

```bash
docker compose -f infra/docker-compose.yml up --build
```

## Current limitations

The canvas is an interactive UI prototype, not yet a persisted workflow editor. The API validates basic graph references but does not execute jobs, save workflows, authenticate users, or manage credentials. Do not treat the demo run button as a real execution. These are planned milestones, not completed features.
