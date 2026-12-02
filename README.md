# PortCall Intelligence

Predictive ETA and port-call optimisation for a Maritime Single Window (MSW) / Port Community System (PCS). It combines approved port calls with AIS vessel positions and port operations data to predict arrival, find berth conflicts early and recommend options. The Port Authority makes the final decision; MSW/PCS stays the system of record.

All vessel names, identifiers, coordinates and times in this repository are sample data. Integrations other than the sample AIS replay are proposed, not connected.

**Stack:** Python 3.11 (FastAPI, SQLAlchemy, pyais) · PostgreSQL 16 + PostGIS · React + TypeScript on the IBM Carbon Design System · MapLibre GL JS. Full reasoning, licences and the data model are in [docs/architecture.md](docs/architecture.md); decision records are in [docs/adr](docs/adr/README.md).

**Live demo:** https://vaibhav696.github.io/portcall-intelligence/ — the full Carbon web app with a guided tour. On GitHub Pages it runs a demo engine in the browser (`apps/web/src/demo`, a TypeScript port of the Python ETA and berth logic), so it needs no server. The earlier single-file prototype is at [/prototype/](https://vaibhav696.github.io/portcall-intelligence/prototype/).

## Run it

Needs Docker Desktop running. Run every `docker compose` command from this folder (the one with `docker-compose.yml`).

```bash
docker compose up --build   # first time, or after code changes
docker compose up -d        # later starts; reuses the built images
docker compose down         # stop
```

- Web app: http://localhost:8080
- API and its OpenAPI docs: http://localhost:8090/docs

The demo opens at 05:30 port time and runs ten times faster than real time, so vessels move, predictions converge and alerts arrive while you watch. Use the **Community** and **Signed in as** menus to switch port and role. When the stack starts after the demo day is over, the scenario reloads by itself. To restart it at any time:

```bash
docker compose exec api python -m portcall.seed --reset
```

## Develop locally

Backend (from `services/portcall`):

```bash
uv venv .venv && uv pip install -e ".[dev]"
docker compose up -d db
.venv/bin/python -m portcall.migrate && .venv/bin/python -m portcall.seed
.venv/bin/uvicorn portcall.api.main:app --reload --port 8090
.venv/bin/python -m portcall.ingest        # in a second terminal
.venv/bin/python -m pytest                  # unit tests, plus API tests when the database is up
```

Frontend (from `apps/web`):

```bash
npm install
npm run dev          # http://localhost:5173, proxies /api to :8090
npm run demo         # same app on the in-browser demo engine, no backend needed
npm run build        # production build against the API
npm run build:pages  # demo build for GitHub Pages
```

Configuration is through `PORTCALL_*` environment variables; see [.env.example](.env.example).

## What the app does

- **Control Tower**: live map of approaching vessels, summary tiles, the calls that need attention and a searchable, filterable call table.
- **Call detail**: why a call is flagged, how the predicted ETA has moved, clearance status read from MSW/PCS, the timeline, and ranked options the Port Authority can accept or reject (with a reason).
- **Berth Planner**: berth timeline with confirmed and planned occupancy, the terminal's release forecast and conflict windows.
- **Alerts**: role-based alerts with acknowledgement.
- **Port Settings**: which systems are connected at the port, which features that enables, and the ETA change threshold. A port without PMS (Duqm in the demo) gets ETA and risk only.

## Repository

| Path | Contents |
|---|---|
| `apps/web/` | React web app |
| `services/portcall/` | Python service: AIS ingestion, ETA and berth logic, API, tests |
| `db/migrations/` | SQL schema |
| `data/sample/` | Sample AIS feed (real AIVDM sentences) |
| `docs/` | Architecture, decision records, product note, point solution and deck |
| `prototype/` | Earlier single-file concept prototype |
