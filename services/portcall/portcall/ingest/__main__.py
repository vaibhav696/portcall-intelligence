"""Ingestion worker.

    python -m portcall.ingest

Reads AIS from the configured source, stores positions and refreshes
predictions, call status and alerts.
"""
import asyncio
import time
from datetime import timedelta

from sqlalchemy import insert, select

from portcall import clock, service
from portcall.config import settings
from portcall.db import session_scope
from portcall.domain.planning import LOCAL_TZ
from portcall.models import AisPosition, Port
from portcall.ingest.sources import AisStreamSource, ReplaySource

TICK_SECONDS = 2.0


def _store(s, batch: list[dict]) -> None:
    if batch:
        s.execute(insert(AisPosition), batch)


def run_replay() -> None:
    with session_scope() as s:
        now = clock.now(s)
    day = now.astimezone(LOCAL_TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    src = ReplaySource(settings.sample_feed, day)
    print(f"replaying {len(src.lines)} feed lines from {settings.sample_feed.name}")
    while True:
        with session_scope() as s:
            batch = list(src.due(clock.now(s)))
            _store(s, batch)
            service.refresh(s)
        if batch:
            print(f"stored {len(batch)} positions")
        time.sleep(TICK_SECONDS)


async def run_aisstream() -> None:
    with session_scope() as s:
        boxes = [[[p.pilot_lat - 1.5, p.pilot_lon - 1.5], [p.pilot_lat + 1.5, p.pilot_lon + 1.5]] for p in s.scalars(select(Port))]
    src = AisStreamSource(settings.aisstream_api_key, boxes)
    batch, last = [], time.monotonic()
    async for pos in src.stream():
        batch.append(pos)
        if time.monotonic() - last >= 30:
            with session_scope() as s:
                _store(s, batch)
                service.refresh(s)
            batch, last = [], time.monotonic()


def main() -> None:
    if settings.ais_source == "aisstream":
        if not settings.aisstream_api_key:
            raise SystemExit("Set PORTCALL_AISSTREAM_API_KEY to use the aisstream source.")
        asyncio.run(run_aisstream())
    else:
        run_replay()


if __name__ == "__main__":
    main()
