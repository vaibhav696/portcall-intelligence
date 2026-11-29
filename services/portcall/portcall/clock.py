"""Module clock.

The demo runs a scenario day faster than real time so the map and alerts move
while someone watches. In production `sim_clock` is empty and this returns real
UTC time.

The clock row is read on every call (one primary-key lookup) rather than cached,
so a reset by another process takes effect immediately.
"""
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from portcall.models import SimClock


def anchor(session: Session) -> SimClock | None:
    return session.get(SimClock, True, populate_existing=True)


def now(session: Session) -> datetime:
    real = datetime.now(UTC)
    a = anchor(session)
    if a is None:
        return real
    return a.scenario_anchor + (real - a.real_anchor) * a.speed
