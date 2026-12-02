"""Application services shared by the API and the ingestion worker."""
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.orm import Session

from portcall import clock
from portcall.domain.eta import Fix, predict_eta
from portcall.domain.planning import (
    PILOTAGE, BerthSpec, Option, Window, earliest_slot, hhmm, minutes, recommend, risk_level,
)
from portcall.models import AisPosition, Alert, Decision, EtaPrediction, Port, PortCall

ROLES = ("port_authority", "shipping_agent", "terminal_operator", "marine")
EVERYONE = list(ROLES)
FIX_WINDOW = timedelta(hours=3)
REFRESH_EVERY = timedelta(minutes=15)


@dataclass
class CallView:
    call: PortCall
    eta: datetime
    confidence_min: int | None
    distance_nm: float | None
    delta_min: int
    berth: str | None
    berth_ready: datetime | None
    wait_min: int
    conflict: bool
    conflict_until: datetime | None
    risk: str
    decision: Decision | None
    options: list[Option] = field(default_factory=list)


def latest_predictions(s: Session, call_ids: list[int]) -> dict[int, EtaPrediction]:
    if not call_ids:
        return {}
    rows = s.scalars(
        select(EtaPrediction)
        .where(EtaPrediction.call_id.in_(call_ids))
        .ext(distinct_on(EtaPrediction.call_id))
        .order_by(EtaPrediction.call_id, EtaPrediction.predicted_at.desc())
    )
    return {r.call_id: r for r in rows}


def latest_decisions(s: Session, call_ids: list[int]) -> dict[int, Decision]:
    if not call_ids:
        return {}
    rows = s.scalars(
        select(Decision).where(Decision.call_id.in_(call_ids))
        .ext(distinct_on(Decision.call_id)).order_by(Decision.call_id, Decision.decided_at.desc())
    )
    return {r.call_id: r for r in rows}


def active_calls(s: Session, port: Port) -> list[PortCall]:
    return list(s.scalars(
        select(PortCall).where(PortCall.port_id == port.id, PortCall.status != "departed").order_by(PortCall.declared_eta)
    ))


@dataclass
class Scenario:
    """A what-if applied on top of the live plan. Nothing in it is written to the database."""
    eta_shift: dict[int, timedelta] = field(default_factory=dict)
    release_shift: dict[int, timedelta] = field(default_factory=dict)
    closures: list[Window] = field(default_factory=list)


def berth_windows(calls: list[PortCall], sim: Scenario | None = None) -> list[Window]:
    out = []
    for c in calls:
        if c.planned_berth and c.planned_berth_start:
            end = c.release_to or c.planned_berth_start + timedelta(minutes=c.ops_minutes)
            if sim:
                end += sim.release_shift.get(c.id, timedelta())
            out.append(Window(c.id, c.planned_berth.code, c.planned_berth_start, end))
    return out


def berth_specs(port: Port) -> list[BerthSpec]:
    return [BerthSpec(b.code, float(b.max_loa_m), float(b.max_draught_m), tuple(b.cargo_types)) for b in port.berths]


def port_view(s: Session, port: Port, now: datetime | None = None, sim: Scenario | None = None) -> list[CallView]:
    now = now or clock.now(s)
    calls = active_calls(s, port)
    preds = latest_predictions(s, [c.id for c in calls])
    decs = latest_decisions(s, [c.id for c in calls])
    pms = port.has("pms")
    windows = (berth_windows(calls, sim) + (sim.closures if sim else [])) if pms else []
    specs = berth_specs(port) if pms else []
    views = []
    for c in calls:
        p = preds.get(c.id)
        if c.status in ("arrived", "alongside") and c.actual_arrival:
            eta, conf, dist = c.actual_arrival, 0, 0.0
        elif p:
            eta, conf, dist = p.eta, p.confidence_min, p.distance_nm
        else:
            eta, conf, dist = c.declared_eta, None, None
        if sim and c.status == "expected":
            eta += sim.eta_shift.get(c.id, timedelta())
        delta = minutes(eta - c.declared_eta) if c.status == "expected" else 0

        berth = c.planned_berth.code if (pms and c.planned_berth) else None
        ready, wait, conflict, until = None, 0, False, None
        ops = timedelta(minutes=c.ops_minutes)
        if pms and c.status in ("expected", "arrived"):
            at_berth = max(eta + PILOTAGE, now) if c.status == "arrived" else eta + PILOTAGE
            if berth:
                ready = earliest_slot(windows, berth, at_berth, ops, exclude_call=c.id)
                wait = minutes(ready - at_berth)
                if c.planned_berth_start:
                    first_free = earliest_slot(windows, berth, c.planned_berth_start, ops, exclude_call=c.id)
                    conflict = first_free > c.planned_berth_start
                    until = first_free if conflict else None

        dec = decs.get(c.id)
        risk = risk_level(delta, wait, port.eta_threshold_minutes) if c.status != "alongside" else "low"
        v = CallView(c, eta, conf, dist, delta, berth, ready, wait, conflict, until, risk, dec)
        settled = dec is not None and dec.accepted and not conflict and wait < 30
        needs = conflict or wait >= 30 or (abs(delta) >= port.eta_threshold_minutes and not berth)
        if pms and c.status in ("expected", "arrived") and needs and not settled:
            v.options = recommend(
                call_id=c.id, eta_pilot=eta if c.status == "expected" else max(eta, now - PILOTAGE),
                planned_berth=berth, ops=ops, berths=specs, windows=windows,
                loa_m=float(c.vessel.loa_m), draught_m=float(c.vessel.draught_m), cargo_type=c.cargo_type,
                marine_checked=port.has("marine"),
            )
        views.append(v)
    return views


def add_alert(s: Session, port: Port, call: PortCall | None, kind: str, severity: str, title: str, body: str,
              audience: list[str], dedupe: str | None, now: datetime) -> None:
    s.execute(insert(Alert).values(
        port_id=port.id, call_id=call.id if call else None, kind=kind, severity=severity, title=title, body=body,
        audience=audience, dedupe_key=dedupe, created_at=now,
    ).on_conflict_do_nothing(index_elements=["dedupe_key"]))


def refresh(s: Session) -> None:
    """Update predictions, call status and alerts for every port. Called by the worker."""
    now = clock.now(s)
    for port in s.scalars(select(Port)):
        for c in active_calls(s, port):
            if c.status == "expected":
                _predict(s, port, c, now)
        s.flush()
        for v in port_view(s, port, now):
            planned_before = v.call.planned_berth_start
            _advance_status(s, port, v, now)
            _raise_alerts(s, port, v, now, planned_before)


def _predict(s: Session, port: Port, c: PortCall, now: datetime) -> None:
    rows = s.scalars(
        select(AisPosition).where(AisPosition.mmsi == c.vessel.mmsi, AisPosition.ts <= now, AisPosition.ts >= now - FIX_WINDOW)
        .order_by(AisPosition.ts)
    ).all()
    res = predict_eta([Fix(r.ts, r.lat, r.lon, r.sog_kn, r.nav_status) for r in rows], port.pilot_lat, port.pilot_lon)
    if res is None:
        return
    if res.arrived:
        c.status, c.actual_arrival = "arrived", res.eta
        add_alert(s, port, c, "arrived", "info", f"Arrived: {c.vessel.name}",
                  f"Reached the pilot boarding point at {hhmm(res.eta)} (declared {hhmm(c.declared_eta)}).",
                  ["port_authority", "shipping_agent", "marine"], f"arrived:{c.id}", now)
        return
    last = s.scalars(select(EtaPrediction).where(EtaPrediction.call_id == c.id).order_by(EtaPrediction.predicted_at.desc()).limit(1)).first()
    if last and abs((last.eta - res.eta).total_seconds()) < 60 and now - last.predicted_at < REFRESH_EVERY:
        return
    s.add(EtaPrediction(call_id=c.id, predicted_at=now, eta=res.eta, confidence_min=res.confidence_min,
                        distance_nm=res.distance_nm, model=res.model))


def _advance_status(s: Session, port: Port, v: CallView, now: datetime) -> None:
    c = v.call
    if c.status == "arrived":
        start = v.berth_ready or (c.actual_arrival + PILOTAGE)
        if now >= start:
            c.status = "alongside"
            if c.planned_berth_id:
                c.planned_berth_start = start
    elif c.status == "alongside" and c.planned_berth_start:
        end = c.release_to or c.planned_berth_start + timedelta(minutes=c.ops_minutes)
        if now >= end:
            c.status = "departed"


def _raise_alerts(s: Session, port: Port, v: CallView, now: datetime, planned_before: datetime | None) -> None:
    c, thr = v.call, port.eta_threshold_minutes
    if c.status == "expected" and abs(v.delta_min) >= thr:
        why = f" {c.cause_note}." if c.cause_note else ""
        add_alert(s, port, c, "eta_change", "warning", f"ETA changed: {c.vessel.name}",
                  f"Predicted arrival {hhmm(v.eta)} against declared {hhmm(c.declared_eta)}.{why}",
                  ["port_authority", "shipping_agent", "marine"], f"eta:{c.id}:{'late' if v.delta_min > 0 else 'early'}", now)
    # Use the plan as it stood when the conflict was computed; going alongside moves the start.
    if v.conflict and v.conflict_until and planned_before and c.status != "alongside":
        add_alert(s, port, c, "berth_conflict", "critical", f"Berth conflict: {c.vessel.name}",
                  f"Berth {v.berth} is planned from {hhmm(planned_before)} but is predicted free only at "
                  f"{hhmm(v.conflict_until)}. Options are ready.",
                  ["port_authority", "terminal_operator", "shipping_agent"],
                  f"conflict:{c.id}:{v.berth}:{planned_before.isoformat()}", now)


class DecisionError(ValueError):
    pass


def decide(s: Session, call_id: int, option_key: str, accept: bool, reason: str | None, by: str) -> Decision:
    c = s.get(PortCall, call_id)
    if c is None:
        raise DecisionError("Port call not found.")
    port = c.port
    now = clock.now(s)
    view = next((v for v in port_view(s, port, now) if v.call.id == call_id), None)
    opt = next((o for o in (view.options if view else []) if o.key == option_key), None)
    if opt is None:
        raise DecisionError("This option is no longer available. Reload the call to see current options.")
    if not accept and not reason:
        raise DecisionError("Give a reason when rejecting a recommendation.")
    if accept:
        berth = next(b for b in port.berths if b.code == opt.berth)
        c.planned_berth_id, c.planned_berth_start = berth.id, opt.start
        if opt.kind == "window":
            c.agreed_window_from, c.agreed_window_to = opt.window_from, opt.window_to
    d = Decision(call_id=c.id, option_key=opt.key, accepted=accept, reason=reason, decided_by=by, decided_at=now,
                 option={"title": opt.title, "berth": opt.berth, "start": opt.start.isoformat() if opt.start else None,
                         "wait_min": opt.wait_min, "kind": opt.kind})
    s.add(d)
    if accept:
        add_alert(s, port, c, "plan_confirmed", "info", f"Plan confirmed: {c.vessel.name}",
                  f"{opt.title}. Berth {opt.berth} from {hhmm(opt.start)}.", EVERYONE, None, now)
    s.flush()
    return d
