"""Generate the sample AIS feed from the scenario.

Writes real AIVDM sentences (encoded with pyais) so the ingestion path is the
same one a receiver or provider feed would use. Each line is
`<scenario minute>|<sentence>[|<sentence>...]`.

    python -m portcall.ingest.sample
"""
from pyais.encode import encode_dict

from portcall.config import settings
from portcall.domain.geo import destination
from portcall.scenario import CALLS, PORTS, CallSpec

STEP_MIN = 6
SHIP_TYPE = {"container": 70, "general": 70, "bulk": 70, "tanker": 80}


def _vdm(data: dict) -> list[str]:
    return encode_dict(data, talker_id="AI", sentence_type="VDM", radio_channel="B")


def _distance_to_go(c: CallSpec, minute: int) -> float:
    """Nautical miles still to run at `minute`, integrating the speed legs back from arrival."""
    legs = list(c.track.legs)
    dist = 0.0
    for i, (start, sog) in enumerate(legs):
        end = legs[i + 1][0] if i + 1 < len(legs) else c.arrive
        lo, hi = max(minute, start if i else -10_000), min(end, c.arrive)
        if hi > lo:
            dist += sog * (hi - lo) / 60
    return dist


def _speed_at(c: CallSpec, minute: int) -> float:
    sog = c.track.legs[0][1]
    for start, s in c.track.legs:
        if minute >= start:
            sog = s
    return sog


def build_lines() -> list[tuple[int, list[str]]]:
    ports = {p.code: p for p in PORTS}
    out: list[tuple[int, list[str]]] = []
    for c in CALLS:
        if not c.track:
            continue
        p = ports[c.port]
        first = c.arrive - c.track.history_min
        out.append((first, _vdm({
            "type": 5, "mmsi": c.mmsi, "imo": int(c.imo), "shipname": c.vessel.replace("MV ", "").upper()[:20],
            "callsign": f"A4{c.mmsi % 10000:04d}", "ship_type": SHIP_TYPE[c.cargo], "draught": c.draught,
            "destination": c.port, "to_bow": int(c.loa * 0.8), "to_stern": int(c.loa * 0.2),
        })))
        course = (c.track.bearing_from_pilot + 180) % 360
        for m in range(first, c.arrive + 1, STEP_MIN):
            lat, lon = destination(*p.pilot, c.track.bearing_from_pilot, _distance_to_go(c, m))
            sog = _speed_at(c, m)
            out.append((m, _vdm({"type": 1, "mmsi": c.mmsi, "status": 0, "speed": sog, "lat": lat, "lon": lon,
                                 "course": course, "heading": round(course) % 360, "second": 0})))
        # After the pilot station the vessel waits at anchor until the port moves it.
        for m in range(c.arrive + STEP_MIN, c.arrive + 12 * 60, 30):
            out.append((m, _vdm({"type": 1, "mmsi": c.mmsi, "status": 1, "speed": 0, "lat": p.anchorage[0],
                                 "lon": p.anchorage[1], "course": 0, "heading": 511, "second": 0})))
    out.sort(key=lambda x: x[0])
    return out


def main() -> None:
    lines = build_lines()
    settings.sample_feed.parent.mkdir(parents=True, exist_ok=True)
    with settings.sample_feed.open("w") as f:
        for m, sentences in lines:
            f.write(f"{m}|{'|'.join(sentences)}\n")
    print(f"wrote {len(lines)} lines to {settings.sample_feed}")


if __name__ == "__main__":
    main()
