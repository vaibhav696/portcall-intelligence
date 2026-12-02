# PortCall Intelligence

Port-call coordination for any port. One shared, live record of every call: arrival notices that come by phone, email, radio or WhatsApp are written down once, AIS predicts the real arrival, the berth plan (typed in, imported from Excel or read from a port system) is checked against it, and everyone involved hears about a change at the same time, including people outside the app by SMS, email or WhatsApp. It needs no port systems to start; a port management system, terminal system or Maritime Single Window plug in when a port has them. The Port Authority makes the final decision.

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

## Sign-in with Supabase

Without settings, the app is an open demo: anyone can pick a role in the header. With a Supabase project connected, people create an account (name, organisation, role, email, password), confirm their email, and the role on their profile decides what they see. They can change their role on the profile page.

1. **Create a project** at [supabase.com](https://supabase.com) (the free tier is enough).
2. **Create the profiles table**: in the project, open *SQL Editor → New query*, paste [supabase/migrations/20261203090000_profiles.sql](supabase/migrations/20261203090000_profiles.sql) and run it.
3. **Allow the app's address**: *Authentication → URL Configuration*. Set *Site URL* to where the app runs (for GitHub Pages, `https://<user>.github.io/portcall-intelligence/`) and add the same address followed by `**` to *Redirect URLs*. Add `http://localhost:5173/**` as well for local development.
4. **Email**: Supabase's built-in email service sends only a few emails an hour and only to members of your Supabase team. For other people to sign up, either connect your own SMTP service (*Authentication → Emails → SMTP Settings*), or turn off *Confirm email* (*Authentication → Sign In / Providers → Email*) so accounts work straight away. Password reset always needs email.
5. **Give the app the project's public values** (*Project Settings → API*: Project URL and the publishable or anon key; never the secret or service_role key):
   - GitHub Pages: repository *Settings → Secrets and variables → Actions → Variables*: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, then re-run the Pages workflow.
   - Local: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `apps/web/.env.local`; `PORTCALL_SUPABASE_URL` and `PORTCALL_SUPABASE_PUBLISHABLE_KEY` for the API (see [.env.example](.env.example)).

With these set, the Python API refuses requests without a valid Supabase token and takes the role from the user's profile, not from a header (`services/portcall/portcall/api/auth.py`).

## What the app does

- **Control Tower**: live map of approaching vessels, summary tiles, the calls that need attention and a searchable, filterable call table.
- **Add a port call**: for an arrival notice that came by phone, email, radio or WhatsApp.
- **Call detail**: why a call is flagged, how the predicted ETA has moved, the port's own readiness checklist, an activity log of everything said about the call (with "Log an update" for a new ETA, an arrival, a cargo finish time or a departure), a share link, and ranked options the Port Authority can accept or reject (with a reason).
- **Berth Planner**: who is on which berth and when, from a plan that is typed in, imported from CSV or Excel, or read from a PMS, with the expected cargo finish and conflict windows.
- **Alerts**: role-based alerts with acknowledgement, and the messages sent to people outside the app.
- **What-if simulator**: try a late arrival, an early or late berth release, or a berth closure, and compare the result with the live plan before changing anything.
- **Profile**: when sign-in is on, each user's name, organisation, role and password.
- **Port Settings**: the port's level, where each kind of information comes from (by hand or from a system), the readiness checklist, contacts outside the app and the ETA change threshold. In the demo, Duqm runs by hand, Sohar has its own systems and Salalah is also connected to a Single Window, so its screens use SCN, PAN, AC and DC.

## Repository

| Path | Contents |
|---|---|
| `apps/web/` | React web app |
| `services/portcall/` | Python service: AIS ingestion, ETA and berth logic, API, tests |
| `db/migrations/` | SQL schema |
| `supabase/migrations/` | Supabase setup for sign-in: profiles table, sign-up trigger, row level security |
| `data/sample/` | Sample AIS feed (real AIVDM sentences) |
| `docs/` | Architecture, decision records, product note, point solution and deck |
| `prototype/` | Earlier single-file concept prototype |
