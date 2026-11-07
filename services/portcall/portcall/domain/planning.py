"""Berth availability, conflicts, risk and recommended options.

Everything here works on plain values so the rules can be tested without a
database. Times are timezone-aware datetimes.
"""
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

LOCAL_TZ = ZoneInfo("Asia/Muscat")     # all demo ports are in Oman
PILOTAGE = timedelta(minutes=40)       # pilot boarding point to alongside
WINDOW_LEAD = timedelta(minutes=30)    # width of an adjusted arrival window
MAX_OPTIONS = 3


@dataclass(frozen=True)
class Window:
    call_id: int
    berth: str
    start: datetime
    end: datetime


@dataclass(frozen=True)
class BerthSpec:
    code: str
    max_loa_m: float
    max_draught_m: float
    cargo_types: tuple[str, ...]

    def fits(self, loa_m: float, draught_m: float, cargo_type: str) -> bool:
        return loa_m <= self.max_loa_m and draught_m <= self.max_draught_m and cargo_type in self.cargo_types


@dataclass
class Option:
    key: str
    kind: str                 # berth | hold | window
    title: str
    detail: str
    wait_min: int
    berth: str | None = None
    start: datetime | None = None
    window_from: datetime | None = None
    window_to: datetime | None = None
    recommended: bool = False
    checks: list[str] = field(default_factory=list)


def earliest_slot(windows: list[Window], berth: str, at: datetime, duration: timedelta, exclude_call: int | None = None) -> datetime:
    """First start time at or after `at` when `berth` is free for `duration`."""
    busy = sorted((w for w in windows if w.berth == berth and w.call_id != exclude_call), key=lambda w: w.start)
    t = at
    moved = True
    while moved:
        moved = False
        for w in busy:
            if w.start < t + duration and w.end > t:
                t = w.end
                moved = True
    return t


def minutes(td: timedelta) -> int:
    return round(td.total_seconds() / 60)


def risk_level(delta_min: int, wait_min: int, threshold_min: int) -> str:
    if wait_min >= 120 or abs(delta_min) >= threshold_min:
        return "high"
    if wait_min >= 30 or abs(delta_min) >= 60:
        return "medium"
    return "low"


def hhmm(t: datetime) -> str:
    return t.astimezone(LOCAL_TZ).strftime("%H:%M")


def recommend(
    *,
    call_id: int,
    eta_pilot: datetime,
    planned_berth: str | None,
    ops: timedelta,
    berths: list[BerthSpec],
    windows: list[Window],
    loa_m: float,
    draught_m: float,
    cargo_type: str,
    marine_checked: bool,
) -> list[Option]:
    """Rank feasible options by expected waiting time. A berth that does not fit the vessel is never offered."""
    eta_berth = eta_pilot + PILOTAGE
    checks = ["Berth length", "Draught", "Cargo type"] + (["Pilot and tug availability"] if marine_checked else [])
    opts: list[Option] = []
    for b in berths:
        if not b.fits(loa_m, draught_m, cargo_type):
            continue
        slot = earliest_slot(windows, b.code, eta_berth, ops, exclude_call=call_id)
        wait = minutes(slot - eta_berth)
        if b.code == planned_berth:
            if wait == 0:
                title, kind = f"Keep Berth {b.code} as planned", "berth"
            else:
                title, kind = f"Hold for Berth {b.code} until {hhmm(slot)}", "hold"
            detail = f"Berthing at {hhmm(slot)}. No change to the berth plan."
        else:
            title, kind = f"{'Reassign to' if planned_berth else 'Plan'} Berth {b.code} from {hhmm(slot)}", "berth"
            detail = f"Berth {b.code} is free for {minutes(ops) // 60} h {minutes(ops) % 60} m from {hhmm(slot)}."
        opts.append(Option(f"berth:{b.code}", kind, title, detail, wait, b.code, slot, checks=checks))

    planned = next((o for o in opts if o.berth == planned_berth), None)
    if planned and planned.wait_min >= 120 and planned.start:
        wf, wt = planned.start - PILOTAGE - WINDOW_LEAD, planned.start - PILOTAGE
        opts.append(Option(
            "window", "window", "Share an adjusted arrival window",
            f"Ask the agent to reach the pilot station between {hhmm(wf)} and {hhmm(wt)}. Needs the agent's acknowledgement.",
            30, planned_berth, planned.start, wf, wt, checks=checks + ["Agent acknowledgement"]))

    opts.sort(key=lambda o: (o.wait_min, o.berth != planned_berth, o.kind == "window"))
    opts = opts[:MAX_OPTIONS]
    if opts:
        opts[0].recommended = True
    return opts
