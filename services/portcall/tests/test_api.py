"""API tests against a real PostgreSQL/PostGIS database.

Skipped when the database in PORTCALL_DATABASE_URL is not reachable. Start one
with `docker compose up -d db` first. The tests reset the demo data.
"""
import sys

import pytest
from sqlalchemy import text

from portcall.db import engine

try:
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
except Exception:  # pragma: no cover
    pytest.skip("database not reachable", allow_module_level=True)

from fastapi.testclient import TestClient  # noqa: E402

from portcall import migrate, seed  # noqa: E402
from portcall.api.main import app  # noqa: E402

PA = {"X-Role": "port_authority"}
AGENT = {"X-Role": "shipping_agent", "X-Agent": "Sample Agency"}


@pytest.fixture(scope="module")
def client():
    migrate.main()
    argv, sys.argv = sys.argv, ["seed", "--reset"]
    seed.main()
    sys.argv = argv
    return TestClient(app)


def call_by_name(client, name, headers=PA):
    return next(c for c in client.get("/api/ports/OMSOH/calls", headers=headers).json() if c["vessel"] == name)


def test_every_port_with_berths_can_plan(client):
    ports = {p["code"]: p for p in client.get("/api/ports").json()}
    assert ports["OMSOH"]["features"]["berth_planner"] is True
    assert ports["OMDQM"]["features"]["berth_planner"] is True  # no PMS: the plan is typed in
    assert [ports[c]["level"] for c in ("OMDQM", "OMSOH", "OMSLL")] == [1, 2, 3]
    assert ports["OMSLL"]["reference_label"] == "SCN" and ports["OMDQM"]["reference_label"] == "Reference"
    assert ports["OMSLL"]["readiness_items"][0]["msw_term"] == "SCN"


def test_conflict_and_options(client):
    m = call_by_name(client, "MV Sample Meridian")
    assert m["conflict"] and m["risk"] == "high" and m["has_options"]
    detail = client.get(f"/api/calls/{m['id']}", headers=PA).json()
    assert detail["options"][0]["key"] == "berth:B3"


def test_agent_sees_only_own_calls_and_cannot_decide(client):
    names = {c["vessel"] for c in client.get("/api/ports/OMSOH/calls", headers=AGENT).json()}
    assert names == {"MV Sample Meridian", "MV Sample Horizon"}
    m = call_by_name(client, "MV Sample Meridian", AGENT)
    r = client.post(f"/api/calls/{m['id']}/decisions", headers=AGENT, json={"option_key": "berth:B3", "accept": True})
    assert r.status_code == 403


def test_accept_resolves_conflict_and_notifies(client):
    m = call_by_name(client, "MV Sample Meridian")
    r = client.post(f"/api/calls/{m['id']}/decisions", headers=PA, json={"option_key": "berth:B3", "accept": True})
    assert r.status_code == 200
    body = r.json()
    assert body["berth"] == "B3" and not body["conflict"] and body["decision"]["accepted"]
    titles = [a["title"] for a in client.get("/api/ports/OMSOH/alerts", headers=AGENT).json()]
    assert "Plan confirmed: MV Sample Meridian" in titles


def test_reject_needs_reason(client):
    h = call_by_name(client, "MV Sample Horizon")
    r = client.post(f"/api/calls/{h['id']}/decisions", headers=PA, json={"option_key": "berth:B4", "accept": False})
    assert r.status_code == 409


def test_schedule_works_without_pms(client):
    assert client.get("/api/ports/OMSOH/schedule").json()["plan_source"] == "pms"
    assert client.get("/api/ports/OMDQM/schedule").json()["plan_source"] == "manual"


def test_whatif_changes_nothing_live(client):
    before = client.get("/api/ports/OMSOH/summary").json()["waiting_minutes"]
    delta = call_by_name(client, "MV Sample Delta")  # Delta holds Berth B4, which Horizon is waiting for
    r = client.post("/api/ports/OMSOH/whatif", json={"changes": [{"type": "release", "call_id": delta["id"], "minutes": -240}]})
    assert r.status_code == 200
    body = r.json()
    assert body["scenario"]["waiting_minutes"] < body["baseline"]["waiting_minutes"]
    assert any(c["changed"] for c in body["calls"])
    assert client.get("/api/ports/OMSOH/summary").json()["waiting_minutes"] == before


def test_whatif_rejects_moving_an_arrived_vessel(client):
    cobalt = call_by_name(client, "MV Sample Cobalt")
    r = client.post("/api/ports/OMSOH/whatif", json={"changes": [{"type": "delay", "call_id": cobalt["id"], "minutes": 60}]})
    assert r.status_code == 422


def test_whatif_berth_closure_changes_recommendation(client):
    r = client.post("/api/ports/OMSOH/whatif", json={"changes": [{"type": "close_berth", "berth": "B3", "start_in_minutes": 0, "hours": 24}]})
    assert r.status_code == 200
    assert r.json()["timeline"]["closures"][0]["berth"] == "B3"
