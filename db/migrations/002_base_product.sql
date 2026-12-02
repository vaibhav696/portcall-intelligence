-- PortCall Intelligence: the base product for any port.
--
-- Most ports have no Single Window. Calls arrive by phone, email, radio or WhatsApp,
-- and the berth plan is a spreadsheet. This migration makes the module its own
-- record of each port call, with a generic reference and a readiness checklist the
-- port defines. A Single Window becomes one optional source: its SCN is stored as the
-- reference and its steps (SCN, PAN, AC, DC) map onto checklist items.

-- Port: own reference numbering and readiness checklist.
ALTER TABLE port ADD COLUMN ref_prefix text NOT NULL DEFAULT 'PC';
ALTER TABLE port ADD COLUMN ref_seq integer NOT NULL DEFAULT 600;
-- [{key, label, owner, msw_term}]; owner is the role that ticks the item.
ALTER TABLE port ADD COLUMN readiness_items jsonb NOT NULL DEFAULT '[]';

-- A vessel entered by hand may not have its MMSI yet.
ALTER TABLE vessel ALTER COLUMN mmsi DROP NOT NULL;

-- Port call: generic reference, where it came from, what people reported.
ALTER TABLE port_call RENAME COLUMN scn TO reference;
ALTER TABLE port_call DROP CONSTRAINT IF EXISTS port_call_scn_key;
ALTER TABLE port_call ADD CONSTRAINT port_call_reference_key UNIQUE (port_id, reference);
ALTER TABLE port_call ADD COLUMN source text NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'email', 'pms', 'msw'));
ALTER TABLE port_call RENAME COLUMN declared_eta TO reported_eta;  -- latest ETA from the agent or master
ALTER TABLE port_call DROP COLUMN scn_status;
ALTER TABLE port_call DROP COLUMN pan_status;
ALTER TABLE port_call DROP COLUMN ac_status;
ALTER TABLE port_call DROP COLUMN dc_status;
-- {item_key: {"at": iso, "by": text}} for each ticked checklist item.
ALTER TABLE port_call ADD COLUMN readiness jsonb NOT NULL DEFAULT '{}';
ALTER TABLE port_call ADD COLUMN release_source text CHECK (release_source IN ('tos', 'reported'));
-- Link token for people outside the app (agents, pilots, tug masters).
ALTER TABLE port_call ADD COLUMN share_token text NOT NULL UNIQUE
    DEFAULT substr(md5(random()::text || clock_timestamp()::text), 1, 18);

-- Everything said or done about a call: phone and radio reports, plan changes, ticks.
CREATE TABLE call_update (
    id          serial PRIMARY KEY,
    call_id     integer NOT NULL REFERENCES port_call(id) ON DELETE CASCADE,
    at          timestamptz NOT NULL,
    kind        text NOT NULL,   -- eta | arrived | finish | departed | note | created | plan | readiness | system
    channel     text NOT NULL CHECK (channel IN ('vhf', 'phone', 'email', 'whatsapp', 'in_person', 'system')),
    party       text NOT NULL CHECK (party IN ('master', 'agent', 'terminal', 'pilot', 'port_control', 'system')),
    text        text NOT NULL,
    by_name     text NOT NULL
);
CREATE INDEX call_update_call_idx ON call_update (call_id, at DESC);

-- People who get alerts without an account.
CREATE TABLE contact (
    id              serial PRIMARY KEY,
    port_id         integer NOT NULL REFERENCES port(id) ON DELETE CASCADE,
    name            text NOT NULL,
    organisation    text NOT NULL,   -- for agents, matched to the agent on the call
    role            text NOT NULL CHECK (role IN ('port_authority', 'shipping_agent', 'terminal_operator', 'marine')),
    channel         text NOT NULL CHECK (channel IN ('email', 'sms', 'whatsapp')),
    address         text NOT NULL
);

-- Messages queued for those contacts. A delivery worker (SMTP, SMS or WhatsApp
-- gateway) sends them; the demo only records them.
CREATE TABLE outbox (
    id              serial PRIMARY KEY,
    port_id         integer NOT NULL REFERENCES port(id) ON DELETE CASCADE,
    call_id         integer REFERENCES port_call(id) ON DELETE CASCADE,
    at              timestamptz NOT NULL,
    channel         text NOT NULL,
    address         text NOT NULL,
    name            text NOT NULL,
    organisation    text NOT NULL,
    subject         text NOT NULL,
    body            text NOT NULL,
    link            text,
    sent_at         timestamptz
);
CREATE INDEX outbox_port_idx ON outbox (port_id, at DESC);
