"""Kinematic ETA baseline.

Distance to the pilot boarding point divided by recent speed over ground, with a
confidence window that widens with time to go and with speed variation. This is
the baseline a learned model (see docs/architecture.md) has to beat.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta
from statistics import mean, pstdev

from portcall.domain.geo import sea_distance_nm

MODEL = "kinematic-v1"
ARRIVED_NM = 1.0
SPEED_WINDOW = timedelta(minutes=60)
MIN_SPEED_KN = 0.5
AT_ANCHOR, MOORED = 1, 5


@dataclass(frozen=True)
class Fix:
    ts: datetime
    lat: float
    lon: float
    sog_kn: float | None
    nav_status: int | None = None


@dataclass(frozen=True)
class EtaResult:
    eta: datetime
    confidence_min: int
    distance_nm: float
    arrived: bool
    model: str = MODEL


def predict_eta(fixes: list[Fix], pilot_lat: float, pilot_lon: float) -> EtaResult | None:
    """Predict arrival at the pilot boarding point from a vessel's recent fixes."""
    if not fixes:
        return None
    fixes = sorted(fixes, key=lambda f: f.ts)
    last = fixes[-1]
    dist = sea_distance_nm(last.lat, last.lon, pilot_lat, pilot_lon)
    if dist <= ARRIVED_NM or last.nav_status in (AT_ANCHOR, MOORED):
        return EtaResult(last.ts, 0, round(dist, 2), True)

    recent = [f.sog_kn for f in fixes if f.sog_kn is not None and last.ts - f.ts <= SPEED_WINDOW]
    speeds = [s for s in recent if s >= MIN_SPEED_KN]
    if not speeds:
        return None
    speed = mean(speeds)
    hours = dist / speed
    variation = pstdev(speeds) / speed if len(speeds) > 1 else 0.0
    confidence = min(180, round(8 + 5 * hours + 120 * variation))
    return EtaResult(last.ts + timedelta(hours=hours), confidence, round(dist, 2), False)
