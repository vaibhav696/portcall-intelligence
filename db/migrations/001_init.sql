-- PortCall Intelligence: core schema.
-- MSW/PCS stays the system of record for SCN, PAN, AC and DC. These tables hold
-- a read copy of what the module needs, plus its own predictions and decisions.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE port (
    id                      serial PRIMARY KEY,
    code                    text NOT NULL UNIQUE,          -- community code, e.g. OMSOH
    name                    text NOT NULL,
    pilot_lat               double precision NOT NULL,
    pilot_lon               double precision NOT NULL,
    anchorage_lat           double precision NOT NULL,
    anchorage_lon           double precision NOT NULL,
    eta_threshold_minutes   integer NOT NULL DEFAULT 120,  -- material ETA change
    pilot_boarding_geom     geography(Point, 4326) GENERATED ALWAYS AS
                            (ST_SetSRID(ST_MakePoint(pilot_lon, pilot_lat), 4326)::geography) STORED
);

-- Which source systems are connected at a port. Features follow this, so no flow
-- needs port-specific logic.
CREATE TABLE port_integration (
    port_id     integer NOT NULL REFERENCES port(id) ON DELETE CASCADE,
    system      text NOT NULL CHECK (system IN ('msw','ais','weather','pms','tos','marine')),
    enabled     boolean NOT NULL DEFAULT false,
    PRIMARY KEY (port_id, system)
);

CREATE TABLE berth (
    id              serial PRIMARY KEY,
    port_id         integer NOT NULL REFERENCES port(id) ON DELETE CASCADE,
    code            text NOT NULL,
    max_loa_m       numeric(6,1) NOT NULL,
    max_draught_m   numeric(4,1) NOT NULL,
    cargo_types     text[] NOT NULL,
    lat             double precision NOT NULL,
    lon             double precision NOT NULL,
    UNIQUE (port_id, code)
);

CREATE TABLE vessel (
    id          serial PRIMARY KEY,
    imo         text UNIQUE,
    mmsi        integer NOT NULL UNIQUE,
    name        text NOT NULL,
    ship_type   text NOT NULL,
    loa_m       numeric(6,1) NOT NULL,
    draught_m   numeric(4,1) NOT NULL
);

-- One approved SCN = one port call.
CREATE TABLE port_call (
    id                      serial PRIMARY KEY,
    port_id                 integer NOT NULL REFERENCES port(id),
    vessel_id               integer NOT NULL REFERENCES vessel(id),
    scn                     text NOT NULL UNIQUE,
    agent_name              text NOT NULL,
    cargo_type              text NOT NULL,
    status                  text NOT NULL DEFAULT 'expected'
                            CHECK (status IN ('expected','arrived','alongside','departed')),
    declared_eta            timestamptz NOT NULL,          -- from approved SCN/PAN
    scn_status              text NOT NULL DEFAULT 'approved',
    pan_status              text NOT NULL DEFAULT 'submitted',   -- submitted | port_approved | approved
    ac_status               text NOT NULL DEFAULT 'not_filed',
    dc_status               text NOT NULL DEFAULT 'not_filed',
    planned_berth_id        integer REFERENCES berth(id),  -- from PMS
    planned_berth_start     timestamptz,
    ops_minutes             integer NOT NULL,              -- expected time alongside
    release_from            timestamptz,                   -- TOS release forecast window
    release_to              timestamptz,
    actual_arrival          timestamptz,
    agreed_window_from      timestamptz,                   -- set by an accepted adjusted window
    agreed_window_to        timestamptz,
    cause_note              text
);
CREATE INDEX port_call_port_idx ON port_call (port_id, status);

CREATE TABLE ais_position (
    id          bigserial PRIMARY KEY,
    mmsi        integer NOT NULL,
    ts          timestamptz NOT NULL,
    lat         double precision NOT NULL,
    lon         double precision NOT NULL,
    sog_kn      real,
    cog_deg     real,
    heading_deg real,
    nav_status  smallint,
    raw         text,
    geom        geography(Point, 4326) GENERATED ALWAYS AS
                (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED
);
CREATE INDEX ais_position_mmsi_ts_idx ON ais_position (mmsi, ts DESC);
CREATE INDEX ais_position_geom_idx ON ais_position USING gist (geom);

CREATE TABLE eta_prediction (
    id              bigserial PRIMARY KEY,
    call_id         integer NOT NULL REFERENCES port_call(id) ON DELETE CASCADE,
    predicted_at    timestamptz NOT NULL,
    eta             timestamptz NOT NULL,
    confidence_min  integer NOT NULL,
    distance_nm     real,
    model           text NOT NULL
);
CREATE INDEX eta_prediction_call_idx ON eta_prediction (call_id, predicted_at DESC);

CREATE TABLE decision (
    id          serial PRIMARY KEY,
    call_id     integer NOT NULL REFERENCES port_call(id) ON DELETE CASCADE,
    option_key  text NOT NULL,
    option      jsonb NOT NULL,
    accepted    boolean NOT NULL,
    reason      text,
    decided_by  text NOT NULL,
    decided_at  timestamptz NOT NULL
);

CREATE TABLE alert (
    id          serial PRIMARY KEY,
    port_id     integer NOT NULL REFERENCES port(id) ON DELETE CASCADE,
    call_id     integer REFERENCES port_call(id) ON DELETE CASCADE,
    kind        text NOT NULL,      -- eta_change | berth_conflict | plan_confirmed | arrived
    severity    text NOT NULL CHECK (severity IN ('critical','warning','info')),
    title       text NOT NULL,
    body        text NOT NULL,
    audience    text[] NOT NULL,    -- roles that receive it
    dedupe_key  text UNIQUE,
    created_at  timestamptz NOT NULL
);

CREATE TABLE alert_ack (
    alert_id    integer NOT NULL REFERENCES alert(id) ON DELETE CASCADE,
    role        text NOT NULL,
    acked_at    timestamptz NOT NULL,
    PRIMARY KEY (alert_id, role)
);

-- Demo clock. In production the module runs on real time (speed 1, no offset).
CREATE TABLE sim_clock (
    id              boolean PRIMARY KEY DEFAULT true CHECK (id),
    real_anchor     timestamptz NOT NULL,
    scenario_anchor timestamptz NOT NULL,
    speed           real NOT NULL
);
