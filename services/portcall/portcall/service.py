"""Application services shared by the API and the ingestion worker."""
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.orm import Session

from portcall import clock
from portcall.domain.eta import Fix, predict_eta
from portcall.domain.planning import (
    PILOTAGE, BerthSpec, Option, Window, earliest_slot, hhmm, minutes, recommend, risk_level,
)
from portcall.config import settings
from portcall.models import AisPosition, Alert, CallUpdate, Contact, Decision, EtaPrediction, Outbox, Port, PortCall, Vessel

ROLES = ("port_authority", "shipping_agent", "terminal_operator", "marine")
EVERYONE = list(ROLES)
ROLE_LABEL = {"port_authority": "Port Authority", "shipping_agent": "Shipping Agent", "terminal_operator": "Terminal Operator",
              "marine": "Marine Department"}
CHANNELS = ("vhf", "phone", "email", "whatsapp", "in_person", "system")
CHANNEL_LABEL = {"vhf": "VHF", "phone": "phone", "email": "email", "whatsapp": "WhatsApp", "in_person": "in person", "system": "system"}
PARTIES = ("master", "agent", "terminal", "pilot", "port_control", "system")
PARTY_LABEL = {"master": "Master", "agent": "Agent", "terminal": "Terminal", "pilot": "Pilot", "port_control": "Port control", "system": "System"}
CARGO = ("container", "general", "bulk", "tanker")
# What each role may report when logging an update.
KINDS_BY_ROLE = {
    "port_authority": ("eta", "arrived", "finish", "departed", "note"),
    "marine": ("eta", "arrived", "departed", "note"),
    "shipping_agent": ("eta", "note"),
    "terminal_operator": ("finish", "note"),
}
LEVELS = ("Logbook port", "Planned port", "Connected port", "Single Window port")


class ServiceError(ValueError):
    """A request the rules refuse; the API turns it into an HTTP error with this status."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
FIX_WINDOW = timedelta(hours=3)
REFRESH_EVERY = timedelta(minutes=15)


@dataclass
class CallView:
    call: PortCall
    eta: datetime
    eta_source: str  # ais | reported | actual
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
        select(PortCall).where(PortCall.port_id == port.id, PortCall.status != "departed").order_by(PortCall.reported_eta)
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
    planning, ais = port.planning, port.has("ais")
    windows = (berth_windows(calls, sim) + (sim.closures if sim else [])) if planning else []
    specs = berth_specs(port) if planning else []
    views = []
    for c in calls:
        p = preds.get(c.id) if ais else None
        if c.status in ("arrived", "alongside") and c.actual_arrival:
            eta, source, conf, dist = c.actual_arrival, "actual", 0, 0.0
        elif p:
            eta, source, conf, dist = p.eta, "ais", p.confidence_min, p.distance_nm
        else:
            eta, source, conf, dist = c.reported_eta, "reported", None, None
        if sim and c.status == "expected":
            eta += sim.eta_shift.get(c.id, timedelta())
        delta = minutes(eta - c.reported_eta) if c.status == "expected" else 0

        berth = c.planned_berth.code if (planning and c.planned_berth) else None
        ready, wait, conflict, until = None, 0, False, None
        ops = timedelta(minutes=c.ops_minutes)
        waiting = c.status in ("expected", "arrived")
        if planning and waiting:
            at_berth = max(eta + PILOTAGE, now) if c.status == "arrived" else eta + PILOTAGE
            if berth:
                ready = earliest_slot(windows, berth, at_berth, ops, exclude_call=c.id)
                wait = minutes(ready - at_berth)
                if c.planned_berth_start:
                    first_free = earliest_slot(windows, berth, c.planned_berth_start, ops, exclude_call=c.id)
                    conflict = first_free > c.planned_berth_start
                    until = first_free if conflict else None
            elif c.status == "arrived":
                wait = max(0, minutes(now - (eta + PILOTAGE)))  # at anchor with no berth planned

        dec = decs.get(c.id)
        risk = risk_level(delta, wait, port.eta_threshold_minutes) if c.status != "alongside" else "low"
        v = CallView(c, eta, source, conf, dist, delta, berth, ready, wait, conflict, until, risk, dec)
        settled = dec is not None and dec.accepted and not conflict and wait < 30
        needs = conflict or wait >= 30 or (waiting and not berth) or (abs(delta) >= port.eta_threshold_minutes and not berth)
        if planning and waiting and needs and not settled:
            v.options = recommend(
                call_id=c.id, eta_pilot=eta if c.status == "expected" else max(eta, now - PILOTAGE),
                planned_berth=berth, ops=ops, berths=specs, windows=windows,
                loa_m=float(c.vessel.loa_m), draught_m=float(c.vessel.draught_m), cargo_type=c.cargo_type,
                marine_checked=port.has("marine"),
            )
        views.append(v)
    return views


def share_link(call: PortCall) -> str:
    return f"{settings.public_app_url.rstrip('/')}/#/share/{call.share_token}"


def add_alert(s: Session, port: Port, call: PortCall | None, kind: str, severity: str, title: str, body: str,
              audience: list[str], dedupe: str | None, now: datetime) -> None:
    res = s.execute(insert(Alert).values(
        port_id=port.id, call_id=call.id if call else None, kind=kind, severity=severity, title=title, body=body,
        audience=audience, dedupe_key=dedupe, created_at=now,
    ).on_conflict_do_nothing(index_elements=["dedupe_key"]).returning(Alert.id))
    if res.first() is None:
        return  # already raised
    # People without an account get the same news by email, SMS or WhatsApp, with a link to the call.
    for ct in s.scalars(select(Contact).where(Contact.port_id == port.id, Contact.role.in_(audience))):
        if ct.role == "shipping_agent" and call is not None and ct.organisation != call.agent_name:
            continue
        s.add(Outbox(port_id=port.id, call_id=call.id if call else None, at=now, channel=ct.channel, address=ct.address,
                     name=ct.name, organisation=ct.organisation, subject=title, body=body,
                     link=share_link(call) if call else None))


def log(s: Session, call: PortCall, kind: str, channel: str, party: str, text: str, by: str, at: datetime) -> None:
    s.add(CallUpdate(call_id=call.id, at=at, kind=kind, channel=channel, party=party, text=text, by_name=by))


def mark_ready(call: PortCall, key: str, by: str, at: datetime) -> None:
    if any(i["key"] == key for i in call.port.readiness_items) and key not in call.readiness:
        call.readiness = {**call.readiness, key: {"at": at.isoformat(), "by": by}}


def refresh(s: Session) -> None:
    """Update predictions, call status and alerts for every port. Called by the worker."""
    now = clock.now(s)
    for port in s.scalars(select(Port)):
        for c in active_calls(s, port):
            if c.status == "expected" and port.has("ais"):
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
        arrive(s, port, c, res.eta, now, "system", "system", "AIS: reached the pilot boarding point.")
        return
    last = s.scalars(select(EtaPrediction).where(EtaPrediction.call_id == c.id).order_by(EtaPrediction.predicted_at.desc()).limit(1)).first()
    if last and abs((last.eta - res.eta).total_seconds()) < 60 and now - last.predicted_at < REFRESH_EVERY:
        return
    s.add(EtaPrediction(call_id=c.id, predicted_at=now, eta=res.eta, confidence_min=res.confidence_min,
                        distance_nm=res.distance_nm, model=res.model))


def arrive(s: Session, port: Port, c: PortCall, at: datetime, now: datetime, channel: str, party: str, note: str) -> None:
    c.status, c.actual_arrival = "arrived", at
    log(s, c, "arrived", channel, party, note, PARTY_LABEL[party], at)
    add_alert(s, port, c, "arrived", "info", f"Arrived: {c.vessel.name}",
              f"At the pilot boarding point at {hhmm(at)} (reported {hhmm(c.reported_eta)}).",
              ["port_authority", "shipping_agent", "marine"], f"arrived:{c.id}", now)


def _advance_status(s: Session, port: Port, v: CallView, now: datetime) -> None:
    c = v.call
    if c.status == "arrived":
        # With a berth plan, a ship with no berth waits at anchor until someone plans one.
        start = v.berth_ready if v.berth else (None if port.planning else c.actual_arrival + PILOTAGE)
        if start is not None and now >= start:
            c.status = "alongside"
            if c.planned_berth_id:
                c.planned_berth_start = start
            log(s, c, "system", "system", "system", f"All fast at Berth {v.berth}." if v.berth else "Alongside.", "System", start)
    elif c.status == "alongside" and c.planned_berth_start:
        end = c.release_to or c.planned_berth_start + timedelta(minutes=c.ops_minutes)
        if now >= end:
            c.status = "departed"
            log(s, c, "departed", "system", "system", "Left the berth.", "System", end)


def _raise_alerts(s: Session, port: Port, v: CallView, now: datetime, planned_before: datetime | None) -> None:
    c, thr = v.call, port.eta_threshold_minutes
    if c.status == "expected" and v.eta_source == "ais" and abs(v.delta_min) >= thr:
        why = f" {c.cause_note}." if c.cause_note else ""
        add_alert(s, port, c, "eta_change", "warning", f"ETA changed: {c.vessel.name}",
                  f"AIS predicts arrival at {hhmm(v.eta)}, against {hhmm(c.reported_eta)} reported.{why}",
                  ["port_authority", "shipping_agent", "marine"],
                  f"eta:{c.id}:{c.reported_eta.isoformat()}:{'late' if v.delta_min > 0 else 'early'}", now)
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
        mark_ready(c, "berth_confirmed", by, now)
        log(s, c, "plan", "system", "port_control", f"Plan confirmed: {opt.title}.", by, now)
        add_alert(s, port, c, "plan_confirmed", "info", f"Plan confirmed: {c.vessel.name}",
                  f"{opt.title}. Berth {opt.berth} from {hhmm(opt.start)}.", EVERYONE, None, now)
    else:
        log(s, c, "plan", "system", "port_control", f"Option rejected: {opt.title}. {reason}", by, now)
    s.flush()
    return d


# ---------- manual entry: the base product for ports without systems ----------

def _text(value: str | None, name: str, max_len: int, required: bool = True) -> str:
    v = (value or "").strip()
    if required and not v:
        raise ServiceError(422, f"{name} is required.")
    if len(v) > max_len:
        raise ServiceError(422, f"{name} must be at most {max_len} characters.")
    return v


def add_call(s: Session, port: Port, role: str, agent_org: str, *, vessel_name: str, imo: str | None, ship_type: str,
             loa_m: float, draught_m: float, cargo_type: str, agent: str | None, reported_eta: datetime, ops_hours: float,
             reference: str | None, channel: str, note: str | None) -> PortCall:
    if role == "terminal_operator":
        raise ServiceError(403, "Only the Port Authority, Marine Department or a shipping agent can add a port call.")
    name = _text(vessel_name, "Vessel name", 80)
    imo = _text(imo, "IMO number", 7, required=False) or None
    if imo and not re.fullmatch(r"\d{7}", imo):
        raise ServiceError(422, "The IMO number has 7 digits.")
    if cargo_type not in CARGO:
        raise ServiceError(422, f"Cargo type must be one of {', '.join(CARGO)}.")
    if channel not in CHANNELS:
        raise ServiceError(422, "Unknown channel.")
    if not (20 <= loa_m <= 450 and 1 <= draught_m <= 25 and 1 <= ops_hours <= 96):
        raise ServiceError(422, "Length must be 20–450 m, draught 1–25 m and time alongside 1–96 hours.")
    now = clock.now(s)
    if not now - timedelta(days=1) <= reported_eta <= now + timedelta(days=14):
        raise ServiceError(422, "The ETA must be within the last day or the next 14 days.")
    agent_name = agent_org if role == "shipping_agent" else _text(agent, "Agent", 80)
    ref = _text(reference, "Reference", 30, required=False)
    if not ref:
        port.ref_seq += 1
        ref = f"{port.ref_prefix}-{port.ref_seq:04d}"
    if s.scalar(select(PortCall.id).where(PortCall.port_id == port.id, func.lower(PortCall.reference) == ref.lower())):
        raise ServiceError(409, f"There is already a call with reference {ref}.")
    vessel = s.scalar(select(Vessel).where(Vessel.imo == imo)) if imo else None
    if vessel is None:
        vessel = Vessel(imo=imo, mmsi=None, name=name, ship_type=_text(ship_type, "Ship type", 60), loa_m=loa_m, draught_m=draught_m)
        s.add(vessel)
        s.flush()
    c = PortCall(port_id=port.id, vessel_id=vessel.id, reference=ref, source="email" if channel == "email" else "manual",
                 agent_name=agent_name, cargo_type=cargo_type, status="expected", reported_eta=reported_eta,
                 ops_minutes=round(ops_hours * 60), readiness={})
    s.add(c)
    s.flush()
    s.refresh(c)
    by = ROLE_LABEL[role]
    mark_ready(c, "arrival_notice", by, now)
    extra = f" {note.strip()}" if note and note.strip() else ""
    log(s, c, "created", channel, "agent" if role == "shipping_agent" else "port_control",
        f"Arrival notice by {CHANNEL_LABEL[channel]}: ETA {hhmm(reported_eta)}.{extra}", by, now)
    add_alert(s, port, c, "new_call", "info", f"New port call: {name}",
              f"{vessel.ship_type}, ETA {hhmm(reported_eta)}, agent {agent_name}. Added by {by}.",
              ["port_authority", "marine", "terminal_operator"], None, now)
    s.flush()
    return c


def log_update(s: Session, c: PortCall, role: str, *, kind: str, channel: str, party: str, time: datetime | None,
               note: str | None) -> None:
    if kind not in KINDS_BY_ROLE.get(role, ()):
        raise ServiceError(403, f"A {ROLE_LABEL[role]} user cannot report this kind of update.")
    if channel not in CHANNELS:
        raise ServiceError(422, "Choose how the update came in.")
    if party not in PARTIES:
        raise ServiceError(422, "Choose who gave the update.")
    note = _text(note, "Note", 500, required=kind == "note")
    port, now, by = c.port, clock.now(s), ROLE_LABEL[role]
    who, tail = f"{PARTY_LABEL[party]} by {CHANNEL_LABEL[channel]}", f" {note}" if note else ""
    severity, audience = "info", list(EVERYONE)
    if kind == "eta":
        if c.status != "expected":
            raise ServiceError(409, "The vessel has already arrived.")
        if time is None or not now - timedelta(hours=6) <= time <= now + timedelta(days=14):
            raise ServiceError(422, "The ETA must be within the last 6 hours or the next 14 days.")
        was, c.reported_eta = c.reported_eta, time
        line = f"{who}: new ETA {hhmm(time)} (was {hhmm(was)}).{tail}"
        if abs(time - was) >= timedelta(hours=1):
            severity = "warning"
        audience = ["port_authority", "shipping_agent", "marine", "terminal_operator"]
    elif kind == "arrived":
        if c.status != "expected":
            raise ServiceError(409, "The vessel is already recorded as arrived.")
        at = time or now
        if at > now + timedelta(minutes=10):
            raise ServiceError(422, "The arrival time cannot be in the future.")
        arrive(s, port, c, at, now, channel, party, f"{who}: at the pilot boarding point at {hhmm(at)}.{tail}")
        mark_ready(c, "arrival_recorded", by, now)
        return
    elif kind == "finish":
        if not c.planned_berth_id or not c.planned_berth_start:
            raise ServiceError(409, "Plan a berth for this call first.")
        if time is None:
            raise ServiceError(422, "Finish time is required.")
        if time < c.planned_berth_start:
            raise ServiceError(422, "Cargo work cannot finish before the ship is alongside.")
        c.release_from = c.release_to = time
        c.release_source = "reported"
        line = f"{who}: cargo work to finish at {hhmm(time)}, berth free then.{tail}"
        audience = ["port_authority", "terminal_operator", "marine"]
    elif kind == "departed":
        if c.status not in ("alongside", "arrived"):
            raise ServiceError(409, "Only a ship that has arrived can depart.")
        at = time or now
        c.status = "departed"
        if c.planned_berth_start:
            c.release_from = c.release_to = at
        line = f"{who}: left {f'Berth {c.planned_berth.code}' if c.planned_berth else 'the port'} at {hhmm(at)}.{tail}"
    else:
        line = f"{who}: {note}"
        audience = ["port_authority", "marine"]
    log(s, c, kind, channel, party, line, by, now)
    add_alert(s, port, c, "update", severity, f"Update: {c.vessel.name}", line, audience, None, now)


def set_ready(s: Session, c: PortCall, key: str, done: bool, role: str) -> None:
    item = next((i for i in c.port.readiness_items if i["key"] == key), None)
    if item is None:
        raise ServiceError(404, "No such checklist item at this port.")
    if role != "port_authority" and role != item["owner"]:
        who = "the Port Authority" if item["owner"] == "port_authority" else f"the {ROLE_LABEL[item['owner']]} or the Port Authority"
        raise ServiceError(403, f"Only {who} can change “{item['label']}”.")
    now = clock.now(s)
    ready = dict(c.readiness)
    if done:
        ready[key] = {"at": now.isoformat(), "by": ROLE_LABEL[role]}
    else:
        ready.pop(key, None)
    c.readiness = ready
    party = {"shipping_agent": "agent", "terminal_operator": "terminal"}.get(role, "port_control")
    log(s, c, "readiness", "system", party, f"{'Done' if done else 'Reopened'}: {item['label']}.", ROLE_LABEL[role], now)


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")[:40] or "item"


def set_readiness_items(port: Port, items: list[dict]) -> None:
    if not 1 <= len(items) <= 12:
        raise ServiceError(422, "Keep between 1 and 12 checklist items.")
    seen, out = set(), []
    for raw in items:
        label = _text(raw.get("label"), "Item name", 80)
        if raw.get("owner") not in ROLES:
            raise ServiceError(422, f"Choose who is responsible for “{label}”.")
        key = raw.get("key") or _slug(label)
        while key in seen:
            key += "_2"
        seen.add(key)
        out.append({"key": key, "label": label, "owner": raw["owner"], "msw_term": _text(raw.get("msw_term"), "Single Window term", 20, False) or None})
    port.readiness_items = out


def assign(s: Session, c: PortCall, berth_code: str, start: datetime, by: str) -> str | None:
    """Put a call on a berth by hand: checks the berth fits, then plans it. Returns a problem, or None."""
    port = c.port
    b = next((x for x in port.berths if x.code.lower() == berth_code.strip().lower()), None)
    if b is None:
        return f"No berth {berth_code} at {port.name}."
    if c.status in ("alongside", "departed"):
        return f"{c.vessel.name} is already {c.status}."
    name = c.vessel.name.replace("MV Sample ", "").replace("MV ", "")
    if float(c.vessel.loa_m) > float(b.max_loa_m):
        return f"{name} is {float(c.vessel.loa_m):g} m long; Berth {b.code} takes up to {float(b.max_loa_m):g} m."
    if float(c.vessel.draught_m) > float(b.max_draught_m):
        return f"{name} draws {float(c.vessel.draught_m):g} m; Berth {b.code} has {float(b.max_draught_m):g} m."
    if c.cargo_type not in b.cargo_types:
        return f"Berth {b.code} does not handle {c.cargo_type} cargo."
    now = clock.now(s)
    if not now - timedelta(hours=2) <= start <= now + timedelta(days=14):
        return "The start must be within the next 14 days."
    c.planned_berth_id, c.planned_berth_start = b.id, start
    s.flush()
    s.refresh(c)
    mark_ready(c, "berth_confirmed", by, now)
    log(s, c, "plan", "system", "port_control", f"Planned at Berth {b.code} from {hhmm(start)}.", by, now)
    add_alert(s, port, c, "plan_confirmed", "info", f"Berth planned: {c.vessel.name}", f"Berth {b.code} from {hhmm(start)}.",
              EVERYONE, None, now)
    return None


def import_plan(s: Session, port: Port, rows: list[dict]) -> dict:
    if not rows:
        raise ServiceError(422, "The file has no rows.")
    if len(rows) > 200:
        raise ServiceError(422, "Import at most 200 rows at a time.")
    applied, problems = 0, []
    for i, raw in enumerate(rows, start=1):
        key = str(raw.get("call") or "").strip()
        k = key.lower()
        active = active_calls(s, port)
        short = lambda n: n.replace("MV Sample ", "").replace("MV ", "").lower()  # noqa: E731
        c = next((x for x in active if x.reference.lower() == k), None) or \
            next((x for x in active if x.vessel.name.lower() == k or short(x.vessel.name) == k), None)
        if c is None:
            problems.append({"row": i, "call": key, "message": "No active call with this reference or vessel name."})
            continue
        try:
            start = datetime.fromisoformat(str(raw.get("start")).replace("Z", "+00:00"))
            if start.tzinfo is None:
                raise ValueError
        except ValueError:
            problems.append({"row": i, "call": key, "message": "The start time is not a date and time."})
            continue
        problem = assign(s, c, str(raw.get("berth") or ""), start, "Port Authority (import)")
        if problem:
            problems.append({"row": i, "call": key, "message": problem})
        else:
            applied += 1
    return {"applied": applied, "problems": problems}


def add_contact(s: Session, port: Port, *, name: str, organisation: str, role: str, channel: str, address: str) -> Contact:
    if role not in ROLES:
        raise ServiceError(422, "Choose the role this contact plays.")
    if channel not in ("email", "sms", "whatsapp"):
        raise ServiceError(422, "Choose email, SMS or WhatsApp.")
    address = _text(address, "Email address" if channel == "email" else "Phone number", 120)
    ok = re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", address) if channel == "email" else re.fullmatch(r"\+?[\d\s-]{7,20}", address)
    if not ok:
        raise ServiceError(422, "Enter a valid email address." if channel == "email" else "Enter a phone number with country code.")
    ct = Contact(port_id=port.id, name=_text(name, "Name", 80), organisation=_text(organisation, "Organisation", 120),
                 role=role, channel=channel, address=address)
    s.add(ct)
    s.flush()
    return ct
