"""AIS sources. Each yields position reports as plain dicts.

- ReplaySource: the sample NMEA feed, decoded with pyais and released as the
  demo clock passes each line's scenario minute.
- AisStreamSource: live positions from aisstream.io over a websocket. Needs an
  API key and the `live` extra (`pip install .[live]`). Not exercised by tests.

A licensed provider (Spire, Kpler, Lloyd's List Intelligence and similar) plugs
in as another source with the same output shape.
"""
import asyncio
import json
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

from pyais import decode

POSITION_TYPES = {1, 2, 3, 18, 19}


def decode_sentences(sentences: list[str]) -> dict | None:
    """Decode one AIS message (one or more NMEA fragments) into a position dict, or None."""
    msg = decode(*sentences).asdict()
    if msg.get("msg_type") not in POSITION_TYPES:
        return None
    lat, lon = msg.get("lat"), msg.get("lon")
    if lat is None or lon is None or abs(lat) > 90 or abs(lon) > 180:
        return None
    heading = msg.get("heading")
    status = msg.get("status")
    return {
        "mmsi": int(msg["mmsi"]),
        "lat": float(lat),
        "lon": float(lon),
        "sog_kn": float(msg["speed"]) if msg.get("speed") is not None else None,
        "cog_deg": float(msg["course"]) if msg.get("course") is not None else None,
        "heading_deg": None if heading in (None, 511) else float(heading),
        "nav_status": int(status) if status is not None else None,
        "raw": "|".join(sentences),
    }


class ReplaySource:
    def __init__(self, path: Path, day_start: datetime):
        self.lines = [ln.rstrip("\n").split("|") for ln in path.read_text().splitlines() if ln.strip()]
        self.day_start = day_start
        self.pos = 0

    def due(self, now: datetime) -> Iterator[dict]:
        """Positions whose scenario minute is at or before `now`, stamped with that minute."""
        while self.pos < len(self.lines):
            minute, *sentences = self.lines[self.pos]
            ts = self.day_start + timedelta(minutes=int(minute))
            if ts > now:
                break
            self.pos += 1
            pos = decode_sentences(sentences)
            if pos:
                pos["ts"] = ts
                yield pos


class AisStreamSource:
    URL = "wss://stream.aisstream.io/v0/stream"

    def __init__(self, api_key: str, boxes: list[list[list[float]]]):
        self.api_key, self.boxes = api_key, boxes

    async def stream(self) -> AsyncIterator[dict]:
        import websockets  # optional dependency

        async for ws in websockets.connect(self.URL):
            try:
                await ws.send(json.dumps({"APIKey": self.api_key, "BoundingBoxes": self.boxes,
                                          "FilterMessageTypes": ["PositionReport"]}))
                async for raw in ws:
                    m = json.loads(raw)
                    r = m.get("Message", {}).get("PositionReport")
                    if not r:
                        continue
                    yield {
                        "mmsi": int(r["UserID"]), "lat": r["Latitude"], "lon": r["Longitude"],
                        "sog_kn": r.get("Sog"), "cog_deg": r.get("Cog"),
                        "heading_deg": None if r.get("TrueHeading") in (None, 511) else r["TrueHeading"],
                        "nav_status": r.get("NavigationalStatus"), "raw": None, "ts": datetime.now(UTC),
                    }
            except websockets.ConnectionClosed:
                await asyncio.sleep(2)
