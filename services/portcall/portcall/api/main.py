"""PortCall Intelligence API.

Run locally:  uvicorn portcall.api.main:app --reload --port 8090

Identity: with PORTCALL_SUPABASE_URL set, every data endpoint needs a Supabase
access token and the role comes from the user's profile (see api/auth.py).
Without it (open demo), the role comes from the X-Role header and the agency
from X-Agent.
"""
from datetime import timedelta
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import any_, exists, select
from sqlalchemy.orm import Session

from portcall import clock, service
from portcall.api import auth
from portcall.api import schemas as S
from portcall.config import settings
from portcall.db import get_session
from portcall.domain.planning import LOCAL_TZ, PILOTAGE, hhmm
from portcall.models import AisPosition, Alert, AlertAck, CallUpdate, Contact, EtaPrediction, Outbox, Port, PortCall, PortIntegration

app = FastAPI(title="PortCall Intelligence API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["*"], allow_headers=["*"])

DB = Annotated[Session, Depends(get_session)]


@app.exception_handler(service.ServiceError)
def _service_error(_: Request, e: service.ServiceError) -> JSONResponse:
    return JSONResponse(status_code=e.status, content={"detail": str(e)})


class User:
    def __init__(self, role: str, agent: str | None):
        self.role, self.agent = role, agent

    def sees(self, call: PortCall) -> bool:
        return self.role != "shipping_agent" or call.agent_name == self.agent


def current_user(authorization: Annotated[str | None, Header()] = None,
                 x_role: Annotated[S.Role, Header()] = "port_authority",
                 x_agent: Annotated[str | None, Header()] = "Sample Agency") -> User:
    if not auth.enabled():
        return User(x_role, x_agent)
    challenge = {"WWW-Authenticate": "Bearer"}
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(401, "Sign in to use PortCall Intelligence.", headers=challenge)
    try:
        claims = auth.verify(token.strip())
    except auth.AuthError as e:
        raise HTTPException(401, str(e), headers=challenge) from e
    try:
        role = auth.role_for(claims, token.strip())
    except OSError as e:
        raise HTTPException(503, "Could not reach the sign-in service. Try again in a moment.") from e
    if role is None:
        raise HTTPException(403, "Your account has no PortCall role yet. Choose one on your profile page.")
    return User(role, settings.demo_agent)


CurrentUser = Annotated[User, Depends(current_user)]


def require_port_authority(user: CurrentUser) -> User:
    if user.role != "port_authority":
        raise HTTPException(403, "Only a Port Authority user can do this.")
    return user


def get_port(s: Session, code: str) -> Port:
    port = s.scalar(select(Port).where(Port.code == code))
    if port is None:
        raise HTTPException(404, f"No port with code {code}.")
    return port


def features(port: Port) -> dict[str, bool]:
    """Berth features need only the berths; systems add automation, not permission."""
    return {
        "predicted_eta": port.has("ais"),
        "berth_planner": port.planning,
        "berth_conflicts": port.planning,
        "release_forecast": port.has("tos"),
        "nautical_checks": port.has("marine"),
        "congestion": port.planning,
        "msw_terms": port.has("msw"),
    }


def port_out(p: Port) -> S.PortOut:
    return S.PortOut(code=p.code, name=p.name, timezone=LOCAL_TZ.key, eta_threshold_minutes=p.eta_threshold_minutes,
                     level=p.level, level_name=service.LEVELS[p.level], reference_label="SCN" if p.has("msw") else "Reference",
                     integrations=[S.Integration(system=i.system, enabled=i.enabled) for i in sorted(p.integrations, key=lambda i: i.system)],
                     features=features(p), readiness_items=[S.ReadinessItem(**i) for i in p.readiness_items],
                     berths=[S.BerthInfo(code=b.code, max_loa_m=float(b.max_loa_m), max_draught_m=float(b.max_draught_m),
                                         cargo_types=list(b.cargo_types)) for b in p.berths])


def reason(v: service.CallView, threshold: int) -> str:
    c = v.call
    if c.status == "alongside":
        return f"Alongside Berth {v.berth}" if v.berth else "Alongside"
    if c.status == "arrived":
        if v.berth and v.wait_min:
            return f"Waiting for Berth {v.berth}, ready {hhmm(v.berth_ready)}"
        if not v.berth and c.port.planning:
            return (f"At anchor for {v.wait_min // 60} h {v.wait_min % 60} m, no berth planned" if v.wait_min
                    else "At anchor, no berth planned")
        return "Arrived at the pilot station"
    if v.conflict:
        return f"Berth {v.berth} busy until {hhmm(v.conflict_until)}, expected wait {v.wait_min // 60} h {v.wait_min % 60} m"
    if abs(v.delta_min) >= threshold:
        return f"ETA {'+' if v.delta_min > 0 else '-'}{abs(v.delta_min) // 60} h {abs(v.delta_min) % 60} m against reported"
    if not v.berth and c.port.planning:
        return "No berth planned yet"
    if v.wait_min:
        return f"Expected wait {v.wait_min} m at Berth {v.berth}"
    if v.decision and v.decision.accepted:
        return f"Plan confirmed: {v.decision.option['title']}"
    return "On plan"


def readiness(c: PortCall) -> S.ReadinessSummary:
    items = c.port.readiness_items
    done = sum(1 for i in items if i["key"] in c.readiness)
    return S.ReadinessSummary(done=done, total=len(items), next=next((i["label"] for i in items if i["key"] not in c.readiness), None))


def call_out(v: service.CallView, port: Port) -> dict:
    c, d = v.call, v.decision
    return dict(
        id=c.id, reference=c.reference, source=c.source, vessel=c.vessel.name, imo=c.vessel.imo, mmsi=c.vessel.mmsi,
        ship_type=c.vessel.ship_type, agent=c.agent_name, cargo_type=c.cargo_type, status=c.status, reported_eta=c.reported_eta,
        predicted_eta=v.eta, eta_source=v.eta_source, confidence_min=v.confidence_min, distance_nm=v.distance_nm, delta_min=v.delta_min,
        berth=v.berth, planned_berth_start=c.planned_berth_start if v.berth else None, berth_ready=v.berth_ready,
        wait_min=v.wait_min, conflict=v.conflict, conflict_until=v.conflict_until, risk=v.risk,
        reason=reason(v, port.eta_threshold_minutes),
        readiness=readiness(c),
        has_options=bool(v.options),
        decision=S.DecisionOut(option_key=d.option_key, title=d.option["title"], accepted=d.accepted, reason=d.reason,
                               decided_by=d.decided_by, decided_at=d.decided_at) if d else None,
    )


@app.get("/api/health")
def health(s: DB) -> dict:
    return {"status": "ok", "now": clock.now(s)}


@app.get("/api/ports", response_model=list[S.PortOut])
def ports(s: DB, _: CurrentUser) -> list[S.PortOut]:
    return [port_out(p) for p in s.scalars(select(Port).order_by(Port.id))]


@app.get("/api/ports/{code}", response_model=S.PortOut)
def port(code: str, s: DB, _: CurrentUser) -> S.PortOut:
    return port_out(get_port(s, code))


@app.patch("/api/ports/{code}", response_model=S.PortOut)
def update_port(code: str, body: S.PortSettingsIn, s: DB, _: Annotated[User, Depends(require_port_authority)]) -> S.PortOut:
    if not 30 <= body.eta_threshold_minutes <= 480:
        raise HTTPException(422, "The ETA threshold must be between 30 and 480 minutes.")
    p = get_port(s, code)
    p.eta_threshold_minutes = body.eta_threshold_minutes
    return port_out(p)


@app.put("/api/ports/{code}/integrations/{system}", response_model=S.PortOut)
def set_integration(code: str, system: str, body: S.IntegrationIn, s: DB,
                    _: Annotated[User, Depends(require_port_authority)]) -> S.PortOut:
    p = get_port(s, code)
    row = s.get(PortIntegration, (p.id, system))
    if row is None:
        raise HTTPException(404, f"Unknown system {system}.")
    row.enabled = body.enabled
    s.flush()
    s.refresh(p)
    return port_out(p)


@app.get("/api/ports/{code}/summary", response_model=S.Summary)
def summary(code: str, s: DB, user: CurrentUser) -> S.Summary:
    p = get_port(s, code)
    now = clock.now(s)
    views = [v for v in service.port_view(s, p, now) if user.sees(v.call)]
    planning = p.planning
    return S.Summary(
        now=now, calls=len(views),
        material_eta_changes=sum(1 for v in views if abs(v.delta_min) >= p.eta_threshold_minutes),
        conflicts=sum(1 for v in views if v.conflict) if planning else None,
        waiting_minutes=sum(v.wait_min for v in views) if planning else None,
        open_alerts=len([a for a in _alerts(s, p, user) if not a.acknowledged]),
    )


@app.get("/api/ports/{code}/calls", response_model=list[S.CallOut])
def calls(code: str, s: DB, user: CurrentUser) -> list[dict]:
    p = get_port(s, code)
    order = {"high": 0, "medium": 1, "low": 2}
    views = [v for v in service.port_view(s, p) if user.sees(v.call)]
    views.sort(key=lambda v: (v.call.status == "alongside", order[v.risk], v.eta))
    return [call_out(v, p) for v in views]


def _timeline(v: service.CallView, port: Port, now) -> list[S.TimelineItem]:
    c = v.call
    plan_source = "PMS" if port.has("pms") else "berth plan"
    origin = {"manual": "reported by the agent", "email": "arrival notice by email", "pms": "port management system",
              "msw": "Single Window"}[c.source]
    items = [S.TimelineItem(label="Arrival notice", detail=f"ETA {hhmm(c.reported_eta)} · {origin}", state="done")]
    arrived = c.status != "expected"
    how = "Actual" if arrived else "Predicted" if v.eta_source == "ais" else "Reported"
    conf = f" ±{v.confidence_min} m" if v.confidence_min and not arrived else ""
    src = "AIS" if v.eta_source == "ais" else "logged" if arrived else "no AIS"
    items.append(S.TimelineItem(label="Pilot boarding point", detail=f"{how} {hhmm(v.eta)}{conf} · {src}",
                                state="done" if arrived else "future"))
    if v.berth and c.planned_berth_start:
        if v.conflict:
            items.append(S.TimelineItem(label=f"Berthing planned {hhmm(c.planned_berth_start)}",
                                        detail=f"Berth {v.berth} busy until {hhmm(v.conflict_until)} · {plan_source}", state="blocked"))
        else:
            items.append(S.TimelineItem(label=f"Berthing {hhmm(max(c.planned_berth_start, v.berth_ready or c.planned_berth_start))}",
                                        detail=f"Berth {v.berth} · {plan_source}", state="done" if c.status == "alongside" else "future"))
    elif port.planning:
        items.append(S.TimelineItem(label="Berth", detail="Not planned yet", state="pending"))
    if c.release_to:
        by = "TOS" if c.release_source == "tos" else "reported by the terminal"
        items.append(S.TimelineItem(label="Berth free", detail=f"Expected {hhmm(c.release_from)} to {hhmm(c.release_to)} · {by}", state="pending"))
    items.append(S.TimelineItem(label="Departure", detail="Cleared to depart" if "departure_cleared" in c.readiness else "Not cleared yet",
                                state="future"))
    return items


def _call(s: Session, call_id: int, user: User) -> PortCall:
    c = s.get(PortCall, call_id)
    if c is None or not user.sees(c):
        raise HTTPException(404, "Port call not found.")
    return c


@app.get("/api/calls/{call_id}", response_model=S.CallDetail)
def call_detail(call_id: int, s: DB, user: CurrentUser) -> dict:
    c = s.get(PortCall, call_id)
    if c is None or not user.sees(c):
        raise HTTPException(404, "Port call not found.")
    p = c.port
    now = clock.now(s)
    v = next(v for v in service.port_view(s, p, now) if v.call.id == call_id) if c.status != "departed" else None
    if v is None:
        raise HTTPException(404, "This call has departed.")
    hist = s.scalars(select(EtaPrediction).where(EtaPrediction.call_id == c.id, EtaPrediction.predicted_at >= now - timedelta(hours=12))
                     .order_by(EtaPrediction.predicted_at)).all()
    ups = s.scalars(select(CallUpdate).where(CallUpdate.call_id == c.id).order_by(CallUpdate.at.desc(), CallUpdate.id.desc()).limit(50)).all()
    out = call_out(v, p)
    out.update(
        cause_note=c.cause_note, loa_m=float(c.vessel.loa_m), draught_m=float(c.vessel.draught_m),
        release_from=c.release_from, release_to=c.release_to, release_source=c.release_source,
        agreed_window_from=c.agreed_window_from, agreed_window_to=c.agreed_window_to,
        eta_history=[S.EtaPoint(predicted_at=h.predicted_at, eta=h.eta, confidence_min=h.confidence_min) for h in hist]
        if p.has("ais") else [],
        timeline=_timeline(v, p, now),
        options=[S.OptionOut(**o.__dict__) for o in v.options],
        readiness_items=[S.ReadinessState(**i, done=i["key"] in c.readiness, done_at=c.readiness.get(i["key"], {}).get("at"),
                                          done_by=c.readiness.get(i["key"], {}).get("by")) for i in p.readiness_items],
        updates=[S.CallUpdateOut(id=u.id, at=u.at, kind=u.kind, channel=u.channel, party=u.party, text=u.text, by=u.by_name) for u in ups],
        share_token=c.share_token,
    )
    return out


@app.post("/api/calls/{call_id}/decisions", response_model=S.CallDetail)
def decide(call_id: int, body: S.DecisionIn, s: DB, user: Annotated[User, Depends(require_port_authority)]) -> dict:
    try:
        service.decide(s, call_id, body.option_key, body.accept, body.reason, "Port Authority")
    except service.DecisionError as e:
        raise HTTPException(409, str(e)) from e
    return call_detail(call_id, s, user)


@app.get("/api/ports/{code}/schedule", response_model=S.Schedule)
def schedule(code: str, s: DB, user: CurrentUser) -> S.Schedule:
    p = get_port(s, code)
    if not p.planning:
        raise HTTPException(409, "No berths are registered at this port yet.")
    now = clock.now(s)
    views = service.port_view(s, p, now)
    rows = {b.code: S.BerthRow(code=b.code, max_loa_m=float(b.max_loa_m), max_draught_m=float(b.max_draught_m),
                               cargo_types=list(b.cargo_types), bars=[]) for b in p.berths}
    rows["unassigned"] = S.BerthRow(code="unassigned", max_loa_m=None, max_draught_m=None, cargo_types=[], bars=[])
    for v in views:
        c = v.call
        label = c.vessel.name.replace("MV ", "") if user.sees(c) else "Occupied"
        ops = timedelta(minutes=c.ops_minutes)
        if v.berth and c.planned_berth_start:
            start = c.planned_berth_start if c.status == "alongside" else max(c.planned_berth_start, v.berth_ready or c.planned_berth_start)
            end = c.release_to or start + ops
            kind = "alongside" if c.status == "alongside" else "confirmed" if (v.decision and v.decision.accepted) else "planned"
            rows[v.berth].bars.append(S.BerthBar(
                call_id=c.id, label=label, start=start, end=end, kind=kind, planned_start=c.planned_berth_start,
                release_from=c.release_from, release_to=c.release_to, conflict_until=v.conflict_until))
        elif c.status in ("expected", "arrived"):
            start = max(v.eta + PILOTAGE, now) if c.status == "arrived" else v.eta + PILOTAGE
            rows["unassigned"].bars.append(S.BerthBar(call_id=c.id, label=label, start=start, end=start + ops, kind="predicted"))
    return S.Schedule(now=now, plan_source="pms" if p.has("pms") else "manual", rows=list(rows.values()))


@app.get("/api/ports/{code}/positions")
def positions(code: str, s: DB, user: CurrentUser) -> dict:
    """Latest position per active call as GeoJSON. Vessels alongside are placed at their berth (from PMS)."""
    p = get_port(s, code)
    now = clock.now(s)
    feats = []
    berth_xy = {b.code: (b.lon, b.lat) for b in p.berths}
    for v in service.port_view(s, p, now):
        c = v.call
        if not user.sees(c):
            continue
        if c.status == "alongside" and v.berth:
            xy, sog, cog = berth_xy[v.berth], 0.0, None
        elif c.status in ("arrived", "alongside"):
            xy, sog, cog = (p.anchorage_lon, p.anchorage_lat), 0.0, None
        elif not p.has("ais") or c.vessel.mmsi is None:
            continue
        else:
            last = s.scalars(select(AisPosition).where(AisPosition.mmsi == c.vessel.mmsi, AisPosition.ts <= now)
                             .order_by(AisPosition.ts.desc()).limit(1)).first()
            if last is None:
                continue
            xy, sog, cog = (last.lon, last.lat), last.sog_kn, last.cog_deg
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": list(xy)},
                      "properties": {"call_id": c.id, "name": c.vessel.name, "risk": v.risk, "status": c.status,
                                     "sog": sog, "cog": cog}})
    return {"type": "FeatureCollection", "features": feats,
            "port": {"pilot": [p.pilot_lon, p.pilot_lat], "anchorage": [p.anchorage_lon, p.anchorage_lat],
                     "berths": [{"code": k, "coordinates": list(xy)} for k, xy in berth_xy.items()]}}


def _alerts(s: Session, p: Port, user: User) -> list[S.AlertOut]:
    rows = s.scalars(select(Alert).where(Alert.port_id == p.id, user.role == any_(Alert.audience)).order_by(Alert.created_at.desc(), Alert.id.desc())).all()
    out = []
    for a in rows:
        if a.call_id:
            c = s.get(PortCall, a.call_id)
            if c and not user.sees(c):
                continue
        acked = s.scalar(select(exists().where(AlertAck.alert_id == a.id, AlertAck.role == user.role)))
        out.append(S.AlertOut(id=a.id, call_id=a.call_id, kind=a.kind, severity=a.severity, title=a.title, body=a.body,
                              created_at=a.created_at, acknowledged=bool(acked)))
    return out


@app.get("/api/ports/{code}/alerts", response_model=list[S.AlertOut])
def alerts(code: str, s: DB, user: CurrentUser) -> list[S.AlertOut]:
    return _alerts(s, get_port(s, code), user)


@app.post("/api/alerts/{alert_id}/ack", status_code=204)
def ack(alert_id: int, s: DB, user: CurrentUser) -> None:
    if s.get(Alert, alert_id) is None:
        raise HTTPException(404, "Alert not found.")
    if s.get(AlertAck, (alert_id, user.role)) is None:
        s.add(AlertAck(alert_id=alert_id, role=user.role, acked_at=clock.now(s)))


def _signed(m: int) -> str:
    h, r = divmod(abs(m), 60)
    return ("+" if m >= 0 else "−") + " ".join(x for x in (f"{h} h" if h else "", f"{r} m" if r else "") if x)


@app.post("/api/ports/{code}/whatif", response_model=S.WhatIfOut)
def whatif(code: str, body: S.WhatIfIn, s: DB, user: CurrentUser) -> dict:
    """Re-run the plan with the changes applied and compare it with the live plan. Nothing is saved."""
    p = get_port(s, code)
    now = clock.now(s)
    if len(body.changes) > 10:
        raise HTTPException(422, "Use at most 10 changes in one scenario.")
    active = {c.id: c for c in service.active_calls(s, p)}
    sim = service.Scenario()
    labels: list[str] = []

    def call_in(cid: int | None) -> PortCall:
        c = active.get(cid or -1)
        if c is None or not user.sees(c):
            raise HTTPException(404, "That vessel is not an active call at this port.")
        return c

    for ch in body.changes:
        if abs(ch.minutes) > 24 * 60:
            raise HTTPException(422, "Move a time by at most 24 hours.")
        if ch.type == "delay":
            c = call_in(ch.call_id)
            if c.status != "expected":
                raise HTTPException(422, f"{c.vessel.name} has already arrived, so its arrival cannot be moved.")
            sim.eta_shift[c.id] = sim.eta_shift.get(c.id, timedelta()) + timedelta(minutes=ch.minutes)
            labels.append(f"{c.vessel.name.replace('MV Sample ', '')} arrives {_signed(ch.minutes)}")
        elif ch.type == "release":
            c = call_in(ch.call_id)
            if not c.planned_berth or not c.planned_berth_start:
                raise HTTPException(422, f"{c.vessel.name} has no berth slot to move.")
            sim.release_shift[c.id] = sim.release_shift.get(c.id, timedelta()) + timedelta(minutes=ch.minutes)
            labels.append(f"{c.vessel.name.replace('MV Sample ', '')} leaves Berth {c.planned_berth.code} {_signed(ch.minutes)}")
        else:
            if not p.planning:
                raise HTTPException(409, "Closing a berth needs a berth plan at this port.")
            if ch.berth not in {b.code for b in p.berths}:
                raise HTTPException(422, f"No berth {ch.berth} at this port.")
            if not 0 < ch.hours <= 48:
                raise HTTPException(422, "Close a berth for between 1 and 48 hours.")
            start = now + timedelta(minutes=max(0, ch.start_in_minutes))
            end = start + timedelta(hours=ch.hours)
            sim.closures.append(service.Window(-1 - len(sim.closures), ch.berth, start, end))
            labels.append(f"Berth {ch.berth} closed {hhmm(start)}–{hhmm(end)}")

    before = [v for v in service.port_view(s, p, now) if user.sees(v.call)]
    after = [v for v in service.port_view(s, p, now, sim) if user.sees(v.call)]

    def totals(vs: list[service.CallView]) -> dict:
        return {"waiting_minutes": sum(v.wait_min for v in vs), "conflicts": sum(v.conflict for v in vs),
                "high_risk": sum(v.risk == "high" for v in vs)}

    def bars(vs: list[service.CallView], scen: service.Scenario | None) -> list[dict]:
        out = []
        for v in vs:
            c = v.call
            if not (v.berth and c.planned_berth_start):
                continue
            start = c.planned_berth_start if c.status == "alongside" else max(c.planned_berth_start, v.berth_ready or c.planned_berth_start)
            end = (c.release_to or start + timedelta(minutes=c.ops_minutes)) + (scen.release_shift.get(c.id, timedelta()) if scen else timedelta())
            out.append({"call_id": c.id, "label": c.vessel.name.replace("MV Sample ", ""), "berth": v.berth, "start": start, "end": end,
                        "conflict": v.conflict})
        return out

    def top(v: service.CallView) -> dict | None:
        o = next((o for o in v.options if o.recommended), None)
        return {"title": o.title, "wait_min": o.wait_min} if o else None

    rows = []
    for a in after:
        b0 = next(x for x in before if x.call.id == a.call.id)
        changed = (b0.wait_min, b0.conflict, b0.risk, b0.eta, b0.berth_ready, (top(b0) or {}).get("title")) != \
                  (a.wait_min, a.conflict, a.risk, a.eta, a.berth_ready, (top(a) or {}).get("title"))
        rows.append({"id": a.call.id, "vessel": a.call.vessel.name, "status": a.call.status, "berth": a.berth,
                     "eta_before": b0.eta, "eta_after": a.eta, "ready_before": b0.berth_ready, "ready_after": a.berth_ready,
                     "wait_before": b0.wait_min, "wait_after": a.wait_min, "conflict_before": b0.conflict, "conflict_after": a.conflict,
                     "risk_before": b0.risk, "risk_after": a.risk, "changed": changed,
                     "recommendation_before": top(b0), "recommendation": top(a)})
    rows.sort(key=lambda r: (not r["changed"], -(r["wait_after"] - r["wait_before"])))
    return {"now": now, "labels": labels, "baseline": totals(before), "scenario": totals(after), "calls": rows,
            "timeline": {"berths": [b.code for b in p.berths], "before": bars(before, None), "after": bars(after, sim),
                         "closures": [{"berth": w.berth, "start": w.start, "end": w.end} for w in sim.closures]}}



# ---------- manual entry: works at a port with no systems connected ----------

@app.post("/api/ports/{code}/calls", response_model=S.CallDetail)
def add_call(code: str, body: S.NewCallIn, s: DB, user: CurrentUser) -> dict:
    p = get_port(s, code)
    c = service.add_call(s, p, user.role, user.agent or settings.demo_agent, **body.model_dump())
    return call_detail(c.id, s, user)


@app.post("/api/calls/{call_id}/updates", response_model=S.CallDetail | S.Departed)
def log_update(call_id: int, body: S.UpdateIn, s: DB, user: CurrentUser) -> dict:
    c = _call(s, call_id, user)
    service.log_update(s, c, user.role, **body.model_dump())
    s.flush()
    # A departed call leaves the active views, so there is no detail to return.
    return {"id": c.id, "departed": True} if c.status == "departed" else call_detail(c.id, s, user)


@app.put("/api/calls/{call_id}/readiness/{key}", response_model=S.CallDetail)
def set_ready(call_id: int, key: str, body: S.ReadyIn, s: DB, user: CurrentUser) -> dict:
    c = _call(s, call_id, user)
    service.set_ready(s, c, key, body.done, user.role)
    s.flush()
    return call_detail(c.id, s, user)


@app.put("/api/calls/{call_id}/berth", response_model=S.CallDetail)
def assign_berth(call_id: int, body: S.BerthIn, s: DB, user: Annotated[User, Depends(require_port_authority)]) -> dict:
    c = _call(s, call_id, user)
    problem = service.assign(s, c, body.berth, body.start, "Port Authority")
    if problem:
        raise HTTPException(422, problem)
    return call_detail(c.id, s, user)


@app.post("/api/ports/{code}/berth-plan", response_model=S.PlanOut)
def import_plan(code: str, body: S.PlanIn, s: DB, _: Annotated[User, Depends(require_port_authority)]) -> dict:
    return service.import_plan(s, get_port(s, code), [r.model_dump() for r in body.rows])


@app.put("/api/ports/{code}/readiness", response_model=S.PortOut)
def set_readiness_items(code: str, body: S.ReadinessItemsIn, s: DB, _: Annotated[User, Depends(require_port_authority)]) -> S.PortOut:
    p = get_port(s, code)
    service.set_readiness_items(p, [i.model_dump() for i in body.items])
    s.flush()
    return port_out(p)


@app.get("/api/ports/{code}/contacts", response_model=list[S.ContactOut])
def contacts(code: str, s: DB, _: Annotated[User, Depends(require_port_authority)]) -> list[Contact]:
    p = get_port(s, code)
    return list(s.scalars(select(Contact).where(Contact.port_id == p.id).order_by(Contact.id)))


@app.post("/api/ports/{code}/contacts", response_model=S.ContactOut)
def add_contact(code: str, body: S.ContactIn, s: DB, _: Annotated[User, Depends(require_port_authority)]) -> Contact:
    return service.add_contact(s, get_port(s, code), **body.model_dump())


@app.delete("/api/contacts/{contact_id}", status_code=204)
def delete_contact(contact_id: int, s: DB, _: Annotated[User, Depends(require_port_authority)]) -> None:
    ct = s.get(Contact, contact_id)
    if ct is None:
        raise HTTPException(404, "Contact not found.")
    s.delete(ct)


@app.get("/api/ports/{code}/outbox", response_model=list[S.OutboxOut])
def outbox(code: str, s: DB, _: Annotated[User, Depends(require_port_authority)]) -> list[dict]:
    p = get_port(s, code)
    rows = s.scalars(select(Outbox).where(Outbox.port_id == p.id).order_by(Outbox.at.desc(), Outbox.id.desc()).limit(200))
    return [dict(id=o.id, at=o.at, channel=o.channel, to=o.address, name=o.name, organisation=o.organisation, subject=o.subject,
                 body=o.body, call_id=o.call_id, link=o.link) for o in rows]


@app.get("/api/share/{token}", response_model=S.SharedOut)
def shared(token: str, s: DB) -> dict:
    """What anyone with the link sees, without signing in: status, ETA and berth. No notes, no agent details."""
    c = s.scalar(select(PortCall).where(PortCall.share_token == token, PortCall.status != "departed"))
    if c is None:
        raise HTTPException(404, "This link has expired or the ship has left.")
    p = c.port
    now = clock.now(s)
    v = next(v for v in service.port_view(s, p, now) if v.call.id == c.id)
    start = (c.planned_berth_start if c.status == "alongside" else v.berth_ready or c.planned_berth_start) if v.berth else None
    return dict(reference=c.reference, reference_label="SCN" if p.has("msw") else "Reference", vessel=c.vessel.name,
                ship_type=c.vessel.ship_type, port=p.name, status=c.status, reported_eta=c.reported_eta, predicted_eta=v.eta,
                eta_source=v.eta_source, berth=v.berth, berth_start=start, wait_min=v.wait_min, as_of=now)
