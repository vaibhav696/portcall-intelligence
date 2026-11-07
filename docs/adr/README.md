# Architecture decision records

Short records of the choices that had real alternatives. Status is Accepted unless noted.

## 0001 Python and FastAPI for the backend

**Context.** The service decodes AIS, computes ETAs and will train models later. The data and ML ecosystem for these is strongest in Python.
**Decision.** Python 3.11, FastAPI for the API, one package (`portcall`) shared by the API and the ingestion worker.
**Consequences.** One language for ingestion, rules and models. Typed schemas give an OpenAPI contract for the React app. CPU-heavy model training runs as a separate job, not in the API process.

## 0002 PostgreSQL with PostGIS as the single database

**Context.** The module needs relational data (calls, berths, decisions), time-ordered positions and spatial queries.
**Decision.** PostgreSQL 16 with PostGIS. No separate time-series or document store for now.
**Alternatives.** TimescaleDB for positions (deferred until volume needs it; licence edition to confirm), a separate stream store (deferred).
**Consequences.** One database to operate. `ais_position` is the table to partition first.

## 0003 pyais for AIS decoding, providers behind one interface

**Context.** AIS can arrive as raw NMEA (own receivers, raw provider feeds) or as JSON from an API.
**Decision.** Decode all NMEA with pyais (MIT). Every source yields the same position record. The demo replays real AIVDM sentences so the production decode path is the one tested.
**Consequences.** Switching provider changes one adapter. Provider choice and licence stay a commercial decision.

## 0004 React with the IBM Carbon Design System

**Context.** The UI is a B2B operations tool: dense tables, filters, forms, role-based actions, accessibility, light and dark themes.
**Decision.** React with TypeScript on Carbon (`@carbon/react`, Apache-2.0). Custom visuals (map, berth timeline, ETA chart) use Carbon tokens so they follow the theme.
**Alternatives.** Ant Design, which would also work. Carbon was chosen for its documented data-table and UI-shell patterns for operations software and its built-in g10/g100 themes.
**Consequences.** Consistent look with little custom CSS. The full Carbon stylesheet is large (about 1.3 MB before compression); trim imports if load time matters.

## 0005 MapLibre GL JS for maps

**Context.** The Control Tower needs a vessel map without a vendor key.
**Decision.** MapLibre GL JS (BSD-3-Clause) with OpenFreeMap tiles in development, configurable through `VITE_MAP_STYLE`.
**Consequences.** No lock-in to a commercial map SDK. Production tiles must be self-hosted or licensed.

## 0006 The module never writes to MSW/PCS

**Context.** MSW/PCS is the system of record for SCN, PAN, AC, DC and their approvals.
**Decision.** The module keeps a read copy and its own predictions and decisions. An accepted option is shared as an alert; the berth is still confirmed in the port's own system.
**Consequences.** No change to existing approval flows. A later integration can push accepted plans to the PMS once the port agrees.
