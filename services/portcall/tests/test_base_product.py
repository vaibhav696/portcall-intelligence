"""The base product: a port with no systems runs on phone calls, radio and a typed-in plan."""
import sys
from datetime import timedelta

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
TERMINAL = {"X-Role": "terminal_operator"}


@pytest.fixture(scope="module")
def client():
    migrate.main()
    argv, sys.argv = sys.argv, ["seed", "--reset"]
    seed.main()
    sys.argv = argv
    return TestClient(app)


def now(client):
    from datetime import datetime
    return datetime.fromisoformat(client.get("/api/ports/OMDQM/summary", headers=PA).json()["now"])


def by_name(client, port, name, headers=PA):
    return next(c for c in client.get(f"/api/ports/{port}/calls", headers=headers).json() if c["vessel"] == name)


def test_unplanned_call_gets_a_berth_option(client):
    falcon = by_name(client, "OMDQM", "MV Sample Falcon")
    assert falcon["berth"] is None and falcon["source"] == "manual" and falcon["has_options"]
    detail = client.get(f"/api/calls/{falcon['id']}", headers=PA).json()
    assert detail["options"][0]["key"] == "berth:Q2"
    assert detail["updates"][0]["channel"] == "phone"
    assert detail["readiness"] == {"done": 1, "total": 6, "next": "Crew, cargo and health documents received"}


def test_agent_adds_a_call_by_phone(client):
    eta = (now(client) + timedelta(hours=5)).isoformat()
    r = client.post("/api/ports/OMDQM/calls", headers=AGENT, json={
        "vessel_name": "MV Sample Kestrel", "ship_type": "General cargo", "loa_m": 150, "draught_m": 8, "cargo_type": "general",
        "agent": "Someone Else", "reported_eta": eta, "ops_hours": 10, "channel": "phone", "note": "Steel coils."})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["reference"].startswith("DQM-") and body["agent"] == "Sample Agency"  # an agent files for its own agency
    assert body["readiness_items"][0]["done"] and "Steel coils." in body["updates"][0]["text"]
    assert client.post("/api/ports/OMDQM/calls", headers=TERMINAL, json={"vessel_name": "x", "ship_type": "x",
                       "loa_m": 100, "draught_m": 5, "cargo_type": "general", "reported_eta": eta, "ops_hours": 5}).status_code == 403


def test_reported_eta_updates_the_plan_and_tells_people_outside(client):
    falcon = by_name(client, "OMDQM", "MV Sample Falcon")
    new_eta = (now(client) + timedelta(hours=10)).isoformat()
    r = client.post(f"/api/calls/{falcon['id']}/updates", headers=PA,
                    json={"kind": "eta", "channel": "vhf", "party": "master", "time": new_eta, "note": "Heavy weather."})
    assert r.status_code == 200, r.text
    assert r.json()["updates"][0]["text"].startswith("Master by VHF: new ETA")
    sent = client.get("/api/ports/OMDQM/outbox", headers=PA).json()
    assert any(m["subject"] == "Update: MV Sample Falcon" and m["organisation"] == "Sample Agency" and "/#/share/" in m["link"] for m in sent)
    # Gulf Marine's contact does not hear about Sample Agency's ship
    assert not any(m["subject"] == "Update: MV Sample Falcon" and m["organisation"] == "Gulf Marine Agency" for m in sent)


def test_roles_limit_what_can_be_reported(client):
    falcon = by_name(client, "OMDQM", "MV Sample Falcon")
    r = client.post(f"/api/calls/{falcon['id']}/updates", headers=AGENT, json={"kind": "arrived", "channel": "vhf", "party": "master"})
    assert r.status_code == 403
    r = client.put(f"/api/calls/{falcon['id']}/readiness/berth_confirmed", headers=AGENT, json={"done": True})
    assert r.status_code == 403
    r = client.put(f"/api/calls/{falcon['id']}/readiness/documents", headers=AGENT, json={"done": True})
    assert r.status_code == 200 and r.json()["readiness"]["done"] == 2


def test_berth_plan_import_checks_each_row(client):
    start = (now(client) + timedelta(hours=12)).isoformat()
    r = client.post("/api/ports/OMDQM/berth-plan", headers=PA, json={"rows": [
        {"call": "DQM-0380", "berth": "Q1", "start": start},      # ro-ro on a tanker berth
        {"call": "MV Sample Falcon", "berth": "Q2", "start": start},
        {"call": "Nobody", "berth": "Q2", "start": start},
    ]})
    assert r.status_code == 200
    body = r.json()
    assert body["applied"] == 1 and [p["row"] for p in body["problems"]] == [1, 3]
    assert "does not handle general cargo" in body["problems"][0]["message"]
    assert by_name(client, "OMDQM", "MV Sample Falcon")["berth"] == "Q2"
    assert client.post("/api/ports/OMDQM/berth-plan", headers=AGENT, json={"rows": []}).status_code == 403


def test_share_link_is_public_and_shows_no_notes(client):
    falcon = by_name(client, "OMDQM", "MV Sample Falcon")
    token = client.get(f"/api/calls/{falcon['id']}", headers=PA).json()["share_token"]
    r = client.get(f"/api/share/{token}")
    assert r.status_code == 200
    assert set(r.json()) >= {"vessel", "reported_eta", "berth"} and "updates" not in r.json() and "agent" not in r.json()
    assert client.get("/api/share/not-a-token").status_code == 404


def test_port_sets_its_own_checklist(client):
    items = client.get("/api/ports", headers=PA).json()[1]["readiness_items"]
    r = client.put("/api/ports/OMDQM/readiness", headers=PA, json={"items": [*items, {"label": "Waste declaration received", "owner": "shipping_agent"}]})
    assert r.status_code == 200 and r.json()["readiness_items"][-1]["key"] == "waste_declaration_received"
    assert client.put("/api/ports/OMDQM/readiness", headers=PA, json={"items": []}).status_code == 422


def test_systems_are_all_optional(client):
    r = client.put("/api/ports/OMSOH/integrations/ais", headers=PA, json={"enabled": False})
    assert r.status_code == 200 and r.json()["features"]["predicted_eta"] is False
    expected = [c for c in client.get("/api/ports/OMSOH/calls", headers=PA).json() if c["status"] == "expected"]
    assert expected and all(c["eta_source"] == "reported" for c in expected)
    client.put("/api/ports/OMSOH/integrations/ais", headers=PA, json={"enabled": True})
    r = client.put("/api/ports/OMSOH/integrations/msw", headers=PA, json={"enabled": True})
    assert r.json()["level"] == 3 and r.json()["reference_label"] == "SCN"
    client.put("/api/ports/OMSOH/integrations/msw", headers=PA, json={"enabled": False})


def test_contacts_need_a_valid_address(client):
    r = client.post("/api/ports/OMDQM/contacts", headers=PA, json={"name": "Tug master", "organisation": "Duqm Towage", "role": "marine",
                                                                    "channel": "email", "address": "nope"})
    assert r.status_code == 422
    r = client.post("/api/ports/OMDQM/contacts", headers=PA, json={"name": "Tug master", "organisation": "Duqm Towage", "role": "marine",
                                                                    "channel": "whatsapp", "address": "+968 9000 0199"})
    assert r.status_code == 200
    assert client.delete(f"/api/contacts/{r.json()['id']}", headers=PA).status_code == 204
