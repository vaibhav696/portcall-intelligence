"""Demo scenario: three ports, one day of sample port calls.

Every name, identifier, coordinate and time here is sample data, not
navigational or commercial data. Times are minutes after local midnight of the
scenario day; negative means the day before.
"""
from dataclasses import dataclass, field


@dataclass(frozen=True)
class PortSpec:
    code: str
    name: str
    pilot: tuple[float, float]
    anchorage: tuple[float, float]
    systems: tuple[str, ...]
    berths: tuple[tuple, ...] = ()   # (code, max_loa, max_draught, cargo_types, lat, lon)


@dataclass(frozen=True)
class Track:
    bearing_from_pilot: float        # direction the vessel approaches from
    legs: tuple[tuple[int, float], ...]  # (from_minute, sog_kn) speed changes, oldest first
    history_min: int = 600           # how far back the feed starts before arrival


@dataclass(frozen=True)
class CallSpec:
    port: str
    scn: str
    vessel: str
    mmsi: int
    imo: str
    ship_type: str
    loa: float
    draught: float
    agent: str
    cargo: str
    declared: int
    ops: int
    arrive: int | None = None        # actual arrival at the pilot station (drives the AIS feed)
    track: Track | None = None
    berth: str | None = None
    berth_start: int | None = None
    status: str = "expected"
    release: tuple[int, int] | None = None
    pan: str = "approved"
    ac: str = "not_filed"
    cause: str | None = None
    extra: dict = field(default_factory=dict)


ALL = ("msw", "ais", "weather", "pms", "tos", "marine")

PORTS = (
    PortSpec("OMSOH", "Port of Sohar", (24.600, 56.720), (24.640, 56.700), ALL, (
        ("B1", 300, 14.0, ("container", "general"), 24.5130, 56.6230),
        ("B2", 280, 13.5, ("container", "bulk"), 24.5090, 56.6290),
        ("B3", 260, 12.5, ("container", "tanker"), 24.5050, 56.6350),
        ("B4", 220, 11.0, ("general", "container"), 24.5010, 56.6410),
    )),
    PortSpec("OMDQM", "Port of Duqm", (19.640, 57.770), (19.680, 57.800), ("msw", "ais", "weather")),
    PortSpec("OMSLL", "Port of Salalah", (16.900, 54.040), (16.870, 54.080), ALL, (
        ("B1", 400, 16.0, ("container",), 16.9480, 54.0010),
        ("B2", 400, 16.0, ("container",), 16.9440, 54.0060),
        ("B3", 400, 16.0, ("container",), 16.9400, 54.0110),
    )),
)

A, G, C = "Sample Agency", "Gulf Marine Agency", "Coastal Agency"

CALLS = (
    # --- Sohar ---------------------------------------------------------------
    CallSpec("OMSOH", "2026/0398", "MV Sample Cobalt", 461000107, "9900107", "Container ship", 250, 12.0, C, "container",
             declared=-200, ops=900, berth="B1", berth_start=-120, status="alongside", release=(720, 840)),
    CallSpec("OMSOH", "2026/0399", "MV Sample Delta", 461000108, "9900108", "General cargo", 160, 8.5, G, "general",
             declared=-150, ops=800, berth="B4", berth_start=-60, status="alongside", release=(740, 820)),
    CallSpec("OMSOH", "2026/0412", "MV Sample Meridian", 461000101, "9900101", "Container ship, 2,800 TEU", 222, 11.5, A, "container",
             declared=480, ops=390, arrive=470, track=Track(330, ((0, 12.4),)), berth="B1", berth_start=510, ac="submitted"),
    CallSpec("OMSOH", "2026/0418", "MV Sample Pearl", 461000102, "9900102", "Bulk carrier", 229, 12.8, G, "bulk",
             declared=1080, ops=480, arrive=1350, track=Track(110, ((0, 13.5), (300, 9.8)), history_min=1200),
             pan="port_approved", cause="Swell on the approach, speed reduced to 9.8 kn"),
    CallSpec("OMSOH", "2026/0409", "MV Sample Horizon", 461000103, "9900103", "General cargo", 180, 9.5, A, "general",
             declared=690, ops=465, arrive=735, track=Track(75, ((0, 11.0),)), berth="B4", berth_start=720),
    CallSpec("OMSOH", "2026/0401", "MV Sample Aurora", 461000104, "9900104", "Container ship, 1,900 TEU", 200, 10.5, G, "container",
             declared=390, ops=420, arrive=375, track=Track(60, ((0, 13.0),)), berth="B2", berth_start=420, ac="submitted"),
    CallSpec("OMSOH", "2026/0421", "MV Sample Orion", 461000105, "9900105", "Tanker", 183, 11.0, C, "tanker",
             declared=900, ops=390, arrive=905, track=Track(100, ((0, 12.0),)), berth="B3", berth_start=930),
    # --- Duqm (no PMS: ETA and risk only) -----------------------------------
    CallSpec("OMDQM", "2026/0377", "MV Sample Nadir", 461000201, "9900201", "Tanker", 190, 11.0, G, "tanker",
             declared=560, ops=360, arrive=585, track=Track(80, ((0, 12.0),))),
    CallSpec("OMDQM", "2026/0380", "MV Sample Falcon", 461000202, "9900202", "Ro-ro", 200, 9.0, A, "general",
             declared=840, ops=300, arrive=1010, track=Track(150, ((0, 14.0), (200, 10.5)), history_min=1100),
             pan="port_approved", cause="Adverse weather, route changed"),
    CallSpec("OMDQM", "2026/0384", "MV Sample Tern", 461000203, "9900203", "Bulk carrier", 190, 11.5, C, "bulk",
             declared=1200, ops=420, arrive=1195, track=Track(40, ((0, 12.5),))),
    # --- Salalah -------------------------------------------------------------
    CallSpec("OMSLL", "2026/0498", "MV Sample Mirbat", 461000300, "9900300", "Container ship, 8,000 TEU", 330, 14.0, C, "container",
             declared=-100, ops=700, berth="B2", berth_start=-60, status="alongside", release=(600, 640)),
    CallSpec("OMSLL", "2026/0502", "MV Sample Dhofar", 461000301, "9900301", "Container ship, 6,100 TEU", 300, 13.5, A, "container",
             declared=450, ops=480, arrive=520, track=Track(200, ((0, 15.0), (300, 12.0))), berth="B2", berth_start=480,
             cause="Queue at the pilot station"),
    CallSpec("OMSLL", "2026/0505", "MV Sample Qara", 461000302, "9900302", "Container ship, 3,400 TEU", 260, 12.0, G, "container",
             declared=700, ops=420, arrive=705, track=Track(170, ((0, 14.0),)), berth="B1", berth_start=730),
    CallSpec("OMSLL", "2026/0509", "MV Sample Raysut", 461000303, "9900303", "Container ship, 4,800 TEU", 294, 13.0, C, "container",
             declared=960, ops=420, arrive=1020, track=Track(230, ((0, 14.5), (500, 12.5))), berth="B3", berth_start=990,
             pan="port_approved"),
)

DAY_START_MINUTE = 330  # the demo opens at 05:30 local time
