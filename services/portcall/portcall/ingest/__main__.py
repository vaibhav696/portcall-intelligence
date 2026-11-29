"""Ingestion worker.

    python -m portcall.ingest

Reads AIS from the configured source, stores positions and refreshes
predictions, call status and alerts.
"""
import asyncio
import time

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


def _replay_for(s) -> tuple[ReplaySource, object]:
    a = clock.anchor(s)
    day = clock.now(s).astimezone(LOCAL_TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    if a is not None:
        day = a.scenario_anchor.astimezone(LOCAL_TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    return ReplaySource(settings.sample_feed, day), (a.real_anchor if a else None)


def run_replay() -> None:
    with session_scope() as s:
        src, started = _replay_for(s)
    print(f"replaying {len(src.lines)} feed lines from {settings.sample_feed.name}")
    while True:
        with session_scope() as s:
            a = clock.anchor(s)
            if a is not None and a.real_anchor != started:
                # The scenario was reset by `portcall.seed --reset`: start the feed again.
                src, started = _replay_for(s)
                print("demo clock reset, replaying the feed from the start")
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
