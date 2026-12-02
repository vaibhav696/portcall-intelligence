# PortCall Intelligence: architecture

This document fixes the technology choices, the open-source libraries, the data model and the code structure. Decisions with real trade-offs have a short record in [`docs/adr/`](adr/).

All data in the repository is sample data. External integrations other than the sample AIS replay are proposed, not connected.

## 1. Context

PortCall Intelligence is one shared, live record of every port call, built for any port. Most ports have no Single Window and few systems: arrival notices come by phone, email, radio or WhatsApp, and the berth plan is a spreadsheet or a whiteboard. The product therefore works from day one with manual entry: port control or the agent adds a call, anyone involved logs what the master, agent, pilot or terminal says, and the berth plan is typed in or imported. AIS adds predicted arrival. Port systems (PMS, TOS, marine) and a Maritime Single Window are optional sources that automate parts of this; none is required.

A port moves up four levels as it connects more:

| Level | What the port has | What it gets |
|---|---|---|
| 0 Logbook | Phone, VHF, email, AIS | Shared call record, predicted ETA, activity log, alerts, messages to people outside the app |
| 1 Planned | Its berths registered, plan typed in or imported | Berth conflicts, ranked options, what-if simulator |
| 2 Connected | PMS and/or TOS | Berth plan and cargo finish times update themselves |
| 3 Single Window | MSW/PCS | Calls and approvals sync; the SCN becomes the call reference and SCN, PAN, AC and DC map onto readiness items |

The Single Window vocabulary lives only in that mapping (the `msw_term` on each readiness item and the reference label). The core model uses plain port-call language: port call, reported ETA, readiness checklist, berth plan.

```mermaid
flowchart LR
  subgraph Sources
    MAN[People<br/>phone, VHF, email, WhatsApp, Excel]
    AIS[AIS provider<br/>positions]
    MSW[Single Window, optional<br/>SCN, PAN, AC, DC]
    PMS[Port Management System<br/>berth plan, occupancy]
    TOS[Terminal Operating System<br/>cargo progress]
    MAR[Marine, pilotage, tugs]
    WX[Weather and tide]
  end
  subgraph PortCall Intelligence
    ING[Ingestion worker<br/>Python, pyais]
    DB[(PostgreSQL + PostGIS)]
    API[API<br/>Python, FastAPI]
  end
  WEB[Web app<br/>React, Carbon]
  MAN --> WEB
  MSW --> ING
  AIS --> ING
  PMS --> ING
  TOS --> ING
  MAR --> ING
  WX --> ING
  ING --> DB
  DB --> API
  API --> WEB
```

## 2. Technology stack

Versions are the ones installed and tested in this repository on 7 Nov 2026. Licences were read from each installed package's metadata.

### Backend (Python 3.11)

| Concern | Library | Version | Licence | Why |
|---|---|---|---|---|
| API | FastAPI | 0.162 | MIT | Typed request and response models, automatic OpenAPI at `/docs` |
| ASGI server | Uvicorn | 0.54 | BSD-3-Clause | Standard server for FastAPI |
| Validation and settings | Pydantic, pydantic-settings | 2.14, 2.16 | MIT | One model layer for API schemas and `PORTCALL_*` environment config |
| Database access | SQLAlchemy | 2.1 | MIT | ORM plus PostgreSQL-specific features (DISTINCT ON, arrays, upserts) |
| PostgreSQL driver | psycopg 3 (binary) | 3.3 | LGPL-3.0 | Maintained driver; used unmodified as a library |
| AIS decoding | **pyais** | 3.3 | MIT | Decodes and encodes AIVDM/AIVDO NMEA, including multi-part messages |
| Sea distance | **searoute** | 1.6 | Apache-2.0 | Over-water distance for ocean legs (see the limit in section 5) |
| Live AIS client | websockets (optional) | 12+ | BSD-3-Clause | aisstream.io adapter only |
| Tests | pytest, httpx | 9.2, 0.28 | MIT, BSD-3-Clause | Unit tests and API tests against a real database |

### Database

| Component | Licence | Use |
|---|---|---|
| PostgreSQL 16 | PostgreSQL License | System of record for the module's own data |
| PostGIS 3.4 | GPL-2.0 | Geography columns and spatial index on AIS positions and the pilot boarding point |
| TimescaleDB (later, optional) | Apache-2.0 edition, or Timescale License for the Community edition | Time partitioning and compression for `ais_position` once volume needs it. The Community edition is free to self-host but may not be offered as a hosted database service; confirm with Legal before choosing it. |

### Frontend

| Concern | Library | Version | Licence | Why |
|---|---|---|---|---|
| Framework | React with TypeScript | 19.3, 5.8 | MIT, Apache-2.0 | Team standard for the UI |
| Build | Vite | 6.4 | MIT | Fast dev server and production build |
| Design system | **IBM Carbon** (`@carbon/react`, `@carbon/icons-react`) | 1.120, 11.92 | Apache-2.0 | Enterprise components: data tables, UI shell, forms, notifications, accessibility, light and dark themes |
| Server state | TanStack Query | 5.107 | MIT | Caching, polling and mutations against the API |
| Routing | React Router | 7.18 | MIT | Page routes and deep links to a call |
| Map | **MapLibre GL JS** | 6.16 | BSD-3-Clause | Open vector map; no vendor lock-in |
| Base map tiles (dev) | OpenFreeMap | – | Free service, OpenStreetMap data under ODbL | No key needed for the demo. Production should use self-hosted or licensed tiles via `VITE_MAP_STYLE`. |

## 3. AIS: sources and handling

AIS is the one feed every port has, so the module is built around it.

1. **Decoding.** Every message goes through `pyais`. Sources that deliver raw NMEA (own receivers, most provider raw feeds) and the sample replay share one path: `portcall/ingest/sources.py`. Position reports (types 1, 2, 3, 18, 19) are stored; static messages (type 5) are decoded but vessel identity comes from MSW/PCS, not from AIS.
2. **Sources**, chosen by `PORTCALL_AIS_SOURCE`:
   - `replay` (default): `data/sample/demo_feed.nmea`, real AIVDM sentences generated from the scenario with pyais.
   - `aisstream`: a websocket adapter for aisstream.io, a free service for development and pilots. It needs an API key and has not been run against the live feed yet. Its terms of use must be checked before any commercial use.
   - Licensed providers (for example Spire, Kpler, Lloyd's List Intelligence) plug in as another source with the same output. Contract and licensing are a feasibility item.
3. **Storage.** One row per position in `ais_position`, with a PostGIS geography column and a GiST index. Positions are only read for the last three hours per vessel, so the table can be time-partitioned (native PostgreSQL partitioning or TimescaleDB) when volume grows.

## 4. Data model

Schema: [`db/migrations/001_init.sql`](../db/migrations/001_init.sql) and [`002_base_product.sql`](../db/migrations/002_base_product.sql). Migrations are plain SQL, applied once each in order by `python -m portcall.migrate`.

| Table | Holds | Owner |
|---|---|---|
| `port` | Community: pilot boarding point, anchorage, ETA alert threshold, reference prefix, the port's own readiness checklist (each item has an owner role and an optional Single Window term) | Port Authority |
| `port_integration` | Which systems are connected at each port. All optional; they add automation, not permission. | Port Authority |
| `berth` | Length, draught and cargo limits used to check plans and filter options. Registering berths turns on berth planning. | Port Authority, or PMS |
| `vessel` | IMO, MMSI (optional for calls entered by hand), name, dimensions | Entered with the call, or from MSW/PCS |
| `port_call` | One visit: reference (the SCN at a Single Window port), source, reported ETA, readiness ticks, planned berth and start, cargo finish time and its source, share token | Entered by hand, or from MSW/PCS, PMS and TOS |
| `call_update` | Everything said or done about a call: who, by which channel (VHF, phone, email, WhatsApp, in person), what changed | Anyone involved, and the system |
| `contact` | People who get alerts without an account: name, organisation, role, email or mobile | Port Authority |
| `outbox` | Messages queued for those contacts, each with a link to the call. A delivery worker sends them; the demo only records them. | Module |
| `ais_position` | Every decoded position report | Ingestion worker |
| `eta_prediction` | Every prediction with its confidence and model name, kept for the trend chart and accuracy tracking | Ingestion worker |
| `decision` | Accept or reject of an option, who, when and why | Port Authority |
| `alert`, `alert_ack` | Alerts by role, de-duplicated, and acknowledgement per role | Module |
| `sim_clock` | Demo clock only. Empty in production. | Demo |

## 5. Prediction and planning logic

All rules live in `portcall/domain/` as plain functions with no database or web imports, so they are unit-tested directly.

- **ETA baseline** (`domain/eta.py`, model `kinematic-v1`): distance to the pilot boarding point divided by the mean speed over the last hour. The confidence window grows with time to go and with speed variation. A vessel within 1 nm, at anchor or moored counts as arrived.
- **Distance.** Great circle for coastal approaches. `searoute` is used only above 300 nm, because its network adds large detours near the coast (a 115 nm approach came back as 181 nm in testing). The next step is a per-port approach route (waypoints through the traffic separation scheme).
- **Berth availability** (`domain/planning.py`): the earliest slot on a berth that is free for the whole operation, given every other call's window (planned start to TOS release forecast or planned end).
- **Conflict**: the planned berth is not free at the planned start.
- **Reported against predicted ETA**: the reported ETA is the latest one people gave (the notice, then any update by phone or radio). With AIS, the prediction is compared with it; without AIS, the reported ETA drives the plan. A new reported ETA re-arms the ETA alert.
- **No berth planned**: at a port with berths registered, a call with no berth always gets options ("Plan Berth Q2 from 17:30"), and a ship that arrives without one waits at anchor until someone plans it.
- **Risk**: high if the wait is 2 h or more or the ETA moved by the port's threshold or more; medium at 30 min wait or 1 h ETA change; otherwise low.
- **Options**: every berth that fits the vessel's length, draught and cargo type, ranked by expected wait, plus an adjusted arrival window when holding for the planned berth means a wait of 2 h or more. At most three; the first is marked recommended.
- **Next model.** Once a port's history is loaded, train a gradient-boosted model (for example scikit-learn or LightGBM) on features such as distance, speed trend, time of day, weather, queue length and the agent's past ETA accuracy. It replaces `kinematic-v1` only if it beats it on the pilot port's actual arrivals. `eta_prediction.model` records which model produced each prediction.

## 6. API

FastAPI publishes the full contract at `/docs` (OpenAPI). Main routes:

| Method and path | Purpose |
|---|---|
| `GET /api/ports`, `GET /api/ports/{code}` | Ports with their integrations and the features they enable |
| `PUT /api/ports/{code}/integrations/{system}` | Switch any source on or off: AIS, PMS, TOS, marine, weather, Single Window (Port Authority) |
| `PATCH /api/ports/{code}` | Set the ETA change threshold (Port Authority) |
| `GET /api/ports/{code}/summary` | Numbers for the summary tiles |
| `GET /api/ports/{code}/calls` | Calls with predicted ETA, wait, conflict and risk, sorted by risk |
| `GET /api/calls/{id}` | One call with ETA history, timeline and recommended options |
| `POST /api/calls/{id}/decisions` | Accept or reject an option (Port Authority; rejecting needs a reason) |
| `GET /api/ports/{code}/schedule` | Berth timeline for any port with berths, with where the plan comes from |
| `POST /api/ports/{code}/calls` | Add a call from an arrival notice by phone, email, radio or WhatsApp (Port Authority, Marine, or an agent for its own agency) |
| `POST /api/calls/{id}/updates` | Log a new ETA, an arrival, a cargo finish time, a departure or a note, with who said it and how. What each role may report is limited. |
| `PUT /api/calls/{id}/readiness/{key}` | Tick or reopen a readiness item (its owner role or the Port Authority) |
| `PUT /api/calls/{id}/berth`, `POST /api/ports/{code}/berth-plan` | Plan a berth by hand, or import a plan (CSV or cells pasted from Excel); each row is checked against the berth's limits |
| `PUT /api/ports/{code}/readiness` | The port's own checklist (Port Authority) |
| `GET/POST /api/ports/{code}/contacts`, `DELETE /api/contacts/{id}`, `GET /api/ports/{code}/outbox` | People outside the app and the messages sent to them (Port Authority) |
| `GET /api/share/{token}` | Public, no sign-in: one call's status, ETA and berth for the link in an SMS or email. No notes or agent details. |
| `GET /api/ports/{code}/positions` | Latest positions as GeoJSON |
| `POST /api/ports/{code}/whatif` | Re-run the plan with a late arrival, an early or late berth release, or a berth closure, and compare it with the live plan. Read only: nothing is saved |
| `GET /api/ports/{code}/alerts`, `POST /api/alerts/{id}/ack` | Alerts for the user's role and acknowledgement |

**Identity.** Two modes. In the open demo the API reads the role from the `X-Role` header and the agency from `X-Agent`. With Supabase Auth connected (`PORTCALL_SUPABASE_URL`), every data endpoint needs a Supabase access token: the API checks its signature against the project's published keys (ES256/RS256 via JWKS, or HS256 with the shared secret on older projects), its audience, issuer and expiry, then reads the user's role from the `profiles` table using the user's own token, so row level security applies (cached for a minute). Headers no longer change the role. The web app signs people up and in with `supabase-js` (PKCE flow, which suits the hash router), and the GitHub Pages build uses the same sign-in with the in-browser demo engine. Users choose their own role at sign-up, which suits a demo; for production, the role column would be set by an administrator or come from the platform's identity layer. Either way the rule is the same: only the Port Authority decides, and a shipping agent sees only its own vessels.

## 7. Repository structure

```
apps/web/                  React + TypeScript + Carbon
  src/api/                 typed client, TanStack Query hooks, API types
  src/components/          app shell, map, ETA chart, small shared pieces
  src/pages/               Control Tower, call detail, berth planner, alerts, settings
  src/lib/                 session (port, role, theme) and formatting in port time
services/portcall/         Python package `portcall`
  portcall/domain/         pure rules: geo, ETA, berth planning (unit-tested)
  portcall/ingest/         AIS sources, sample feed generator, worker loop
  portcall/api/            FastAPI app and schemas
  portcall/service.py      application services shared by API and worker
  portcall/models.py       SQLAlchemy mappings
  portcall/scenario.py     demo ports and calls
  tests/                   unit tests and API tests against PostgreSQL
db/migrations/             SQL migrations
data/sample/               generated AIS sample feed
docs/                      this document, decision records, product PDFs
prototype/                 earlier single-file concept prototype
```

Coding conventions:

- Python: type hints everywhere, domain code free of I/O, settings only through `PORTCALL_*` environment variables, every rule change covered by a test in `tests/test_domain.py`.
- TypeScript: strict mode, API types in one file that mirrors `schemas.py`, server state only through TanStack Query hooks, Carbon components and tokens instead of custom colours.
- Times are stored in UTC and shown in the port's time zone.

## 8. Running and deploying

- Local: `docker compose up --build` starts the database, API (with migrations and demo seed), worker and web app.
- Each service is one container image. In production the database should be a managed PostgreSQL with PostGIS, and the worker runs as a single replica per AIS source.
- Observability to add before a pilot: structured logs, OpenTelemetry traces on the API, and an accuracy dashboard from `eta_prediction` against `port_call.actual_arrival`.

## 9. Open items for feasibility

| Item | Why it matters |
|---|---|
| AIS provider and licence | Coverage, latency and cost; aisstream.io terms for anything beyond development |
| PMS and TOS APIs at the pilot port, and data ownership | Decides whether berth planning is possible in the pilot |
| How a Single Window publishes SCN and PAN events, where a port has one | Feeds calls and readiness automatically instead of by hand |
| Email, SMS and WhatsApp gateways | Delivers the outbox; the demo only records messages |
| Email-in parsing of arrival notices | Turns the agent's notice email into a call without retyping |
| Approach routes per port | Replaces great-circle distance on the approach |
| Historical arrivals for training | Needed before a learned ETA model |
| Map tile hosting | OpenFreeMap is for development; production needs self-hosted or licensed tiles |
