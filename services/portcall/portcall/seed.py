"""Load the demo scenario into an empty database and start the demo clock.

    python -m portcall.seed             # only if no ports exist
    python -m portcall.seed --reset     # wipe module data and reload
    python -m portcall.seed --if-stale  # reload when empty or the demo day is over
"""
import sys
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, text

from portcall import clock
from portcall.config import settings
from portcall.db import session_scope
from portcall.domain.planning import LOCAL_TZ
from portcall.models import Berth, CallUpdate, Contact, Port, PortCall, PortIntegration, SimClock, Vessel
from portcall.scenario import CALLS, CONTACTS, DAY_START_MINUTE, PORTS, READINESS, SYSTEMS

STALE_AFTER = timedelta(hours=20)  # scenario time; the demo day runs 05:30 to about 01:00
TABLES = ("outbox, contact, call_update, alert_ack, alert, decision, eta_prediction, ais_position, port_call, vessel, berth, "
          "port_integration, port, sim_clock")


def scenario_day() -> datetime:
    local = datetime.now(LOCAL_TZ)
    return local.replace(hour=0, minute=0, second=0, microsecond=0)


def at(day: datetime, minute: int | None) -> datetime | None:
    return None if minute is None else day + timedelta(minutes=minute)


def main() -> None:
    reset = "--reset" in sys.argv
    with session_scope() as s:
        if "--if-stale" in sys.argv and s.scalar(select(Port.id).limit(1)):
            a = clock.anchor(s)
            reset = a is not None and clock.now(s) - a.scenario_anchor > STALE_AFTER
            if not reset:
                print("demo day still running, keeping data")
                return
            print("demo day is over, reloading the scenario")
        if reset:
            s.execute(text(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE"))
        elif s.scalar(select(Port.id).limit(1)):
            print("data present, skipping seed (use --reset to reload)")
            return

        day = scenario_day()
        s.add(SimClock(id=True, real_anchor=datetime.now(UTC), scenario_anchor=at(day, DAY_START_MINUTE), speed=settings.demo_speed))

        ports, berths = {}, {}
        for p in PORTS:
            port = Port(code=p.code, name=p.name, pilot_lat=p.pilot[0], pilot_lon=p.pilot[1],
                        anchorage_lat=p.anchorage[0], anchorage_lon=p.anchorage[1], ref_prefix=p.ref_prefix,
                        readiness_items=[dict(r) for r in READINESS])
            port.integrations = [PortIntegration(system=sys_, enabled=sys_ in p.systems) for sys_ in SYSTEMS]
            s.add(port)
            s.flush()
            ports[p.code] = port
            for code, loa, dr, cargo, lat, lon in p.berths:
                b = Berth(port_id=port.id, code=code, max_loa_m=loa, max_draught_m=dr, cargo_types=list(cargo), lat=lat, lon=lon)
                s.add(b)
                s.flush()
                berths[(p.code, code)] = b

        for code, name, org, role, channel, address in CONTACTS:
            s.add(Contact(port_id=ports[code].id, name=name, organisation=org, role=role, channel=channel, address=address))

        before = at(day, DAY_START_MINUTE - 60).isoformat()
        labels = {"master": "Master", "agent": "Agent", "terminal": "Terminal", "pilot": "Pilot", "port_control": "Port control"}
        for c in CALLS:
            v = Vessel(imo=c.imo, mmsi=c.mmsi, name=c.vessel, ship_type=c.ship_type, loa_m=c.loa, draught_m=c.draught)
            s.add(v)
            s.flush()
            done_by_default = {"arrival_notice": True, "documents": True, "berth_confirmed": bool(c.berth), "pilot_booked": True,
                               "arrival_recorded": c.status == "alongside", "departure_cleared": False}
            ready = {r["key"]: {"at": before, "by": "Shipping Agent" if r["owner"] == "shipping_agent" else
                                {"port_authority": "Port Authority", "marine": "Marine Department"}.get(r["owner"], r["owner"])}
                     for r in READINESS if done_by_default[r["key"]] and r["key"] not in c.pending}
            pc = PortCall(
                port_id=ports[c.port].id, vessel_id=v.id, reference=c.ref, source=c.source, agent_name=c.agent, cargo_type=c.cargo,
                status=c.status, reported_eta=at(day, c.declared), readiness=ready,
                planned_berth_id=berths[(c.port, c.berth)].id if c.berth else None,
                planned_berth_start=at(day, c.berth_start), ops_minutes=c.ops,
                release_from=at(day, c.release[0]) if c.release else None,
                release_to=at(day, c.release[1]) if c.release else None,
                release_source=("tos" if "tos" in next(p for p in PORTS if p.code == c.port).systems else "reported") if c.release else None,
                actual_arrival=at(day, c.declared) if c.status == "alongside" else None,
                cause_note=c.cause,
            )
            s.add(pc)
            s.flush()
            created = {"msw": f"Synced from the Single Window: SCN {c.ref}.", "pms": "Created from the port management system."}.get(c.source)
            if created:
                s.add(CallUpdate(call_id=pc.id, at=at(day, min(c.declared, DAY_START_MINUTE) - 600), kind="created", channel="system",
                                 party="system", text=created, by_name="System"))
            for log in c.log:
                s.add(CallUpdate(call_id=pc.id, at=at(day, log.at), kind="note", channel=log.channel, party=log.party, text=log.text,
                                 by_name=labels[log.party]))
    print(f"seeded {len(PORTS)} ports and {len(CALLS)} calls for {day:%d %b %Y}")


if __name__ == "__main__":
    main()
