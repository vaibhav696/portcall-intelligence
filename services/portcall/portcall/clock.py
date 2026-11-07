"""Module clock.

The demo runs a scenario day faster than real time so the map and alerts move
while someone watches. In production `sim_clock` is empty and this returns real
UTC time.
"""
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from portcall.models import SimClock

_cache: SimClock | None = None


def now(session: Session) -> datetime:
    global _cache
    if _cache is None:
        _cache = session.get(SimClock, True)
    real = datetime.now(UTC)
    if _cache is None:
        return real
    return _cache.scenario_anchor + (real - _cache.real_anchor) * _cache.speed


def reset_cache() -> None:
    global _cache
    _cache = None
