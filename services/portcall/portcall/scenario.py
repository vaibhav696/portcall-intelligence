"""Demo scenario: three ports, one day of sample port calls.

Every name, identifier, coordinate, contact and time here is sample data, not
navigational or commercial data. Times are minutes after local midnight of the
scenario day; negative means the day before. Mirrored in apps/web/src/demo/scenario.ts.

The three ports show three starting points:
  Duqm     runs on phone calls, VHF and a berth plan typed in at the berthing meeting
  Sohar    has its own port and terminal systems (PMS, TOS, marine)
  Salalah  is also connected to a Maritime Single Window, so its screens use MSW terms
"""
from dataclasses import dataclass, field


@dataclass(frozen=True)
class PortSpec:
    code: str
    name: str
    ref_prefix: str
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
class Log:
    at: int
    channel: str   # vhf | phone | email | whatsapp | in_person | system
    party: str     # master | agent | terminal | pilot | port_control | system
    text: str


@dataclass(frozen=True)
class CallSpec:
    port: str
    ref: str
    source: str                      # manual | email | pms | msw
    vessel: str
    mmsi: int
    imo: str
    ship_type: str
    loa: float
    draught: float
    agent: str
    cargo: str
    declared: int                    # ETA first reported by the agent
    ops: int
    arrive: int | None = None        # actual arrival at the pilot station (drives the AIS feed)
    track: Track | None = None
    berth: str | None = None
    berth_start: int | None = None
    status: str = "expected"
    release: tuple[int, int] | None = None
    pending: tuple[str, ...] = ()    # readiness items not done yet
    cause: str | None = None
    log: tuple[Log, ...] = ()
    extra: dict = field(default_factory=dict)


# Default readiness checklist; each port can rename, add or remove items.
READINESS = (
    {"key": "arrival_notice", "label": "Arrival notice received", "owner": "shipping_agent", "msw_term": "SCN"},
    {"key": "documents", "label": "Crew, cargo and health documents received", "owner": "shipping_agent", "msw_term": "PAN"},
    {"key": "berth_confirmed", "label": "Berth confirmed", "owner": "port_authority", "msw_term": None},
    {"key": "pilot_booked", "label": "Pilot and tugs booked", "owner": "marine", "msw_term": None},
    {"key": "arrival_recorded", "label": "Arrival recorded", "owner": "port_authority", "msw_term": "AC"},
    {"key": "departure_cleared", "label": "Cleared to depart", "owner": "port_authority", "msw_term": "DC"},
)

# (port, name, organisation, role, channel, address)
CONTACTS = (
    ("OMDQM", "Operations desk", "Gulf Marine Agency", "shipping_agent", "email", "ops@gulfmarine.example"),
    ("OMDQM", "Duty agent", "Sample Agency", "shipping_agent", "whatsapp", "+968 9000 0101"),
    ("OMDQM", "Berth supervisor", "Duqm Terminal", "terminal_operator", "sms", "+968 9000 0102"),
    ("OMDQM", "Pilot station", "Duqm Marine Services", "marine", "sms", "+968 9000 0103"),
    ("OMSOH", "Operations desk", "Coastal Agency", "shipping_agent", "email", "ops@coastal.example"),
    ("OMSOH", "Pilot station", "Sohar Marine Services", "marine", "sms", "+968 9000 0201"),
    ("OMSLL", "Operations desk", "Sample Agency", "shipping_agent", "email", "ops@sampleagency.example"),
)

SYSTEMS = ("ais", "weather", "pms", "tos", "marine", "msw")
PLANNED_PORT = ("ais", "weather")
SYSTEMS_PORT = ("ais", "weather", "pms", "tos", "marine")
SINGLE_WINDOW_PORT = SYSTEMS_PORT + ("msw",)

PORTS = (
    PortSpec("OMSOH", "Port of Sohar", "SOH", (24.600, 56.720), (24.640, 56.700), SYSTEMS_PORT, (
        ("B1", 300, 14.0, ("container", "general"), 24.5130, 56.6230),
        ("B2", 280, 13.5, ("container", "bulk"), 24.5090, 56.6290),
        ("B3", 260, 12.5, ("container", "tanker"), 24.5050, 56.6350),
        ("B4", 220, 11.0, ("general", "container"), 24.5010, 56.6410),
    )),
    PortSpec("OMDQM", "Port of Duqm", "DQM", (19.640, 57.770), (19.680, 57.800), PLANNED_PORT, (
        ("Q1", 250, 13.0, ("tanker", "bulk"), 19.6680, 57.7280),
        ("Q2", 300, 14.0, ("general", "container", "bulk"), 19.6640, 57.7330),
    )),
    PortSpec("OMSLL", "Port of Salalah", "SLL", (16.900, 54.040), (16.870, 54.080), SINGLE_WINDOW_PORT, (
        ("B1", 400, 16.0, ("container",), 16.9480, 54.0010),
        ("B2", 400, 16.0, ("container",), 16.9440, 54.0060),
        ("B3", 400, 16.0, ("container",), 16.9400, 54.0110),
    )),
)

A, G, C = "Sample Agency", "Gulf Marine Agency", "Coastal Agency"

CALLS = (
    # --- Sohar: plan from PMS, cargo finish times from TOS -----------------------
    CallSpec("OMSOH", "SOH-0398", "pms", "MV Sample Cobalt", 461000107, "9900107", "Container ship", 250, 12.0, C, "container",
             declared=-200, ops=900, berth="B1", berth_start=-120, status="alongside", release=(720, 840),
             log=(Log(300, "phone", "terminal", "Terminal planner: cargo work on track, berth free between 12:00 and 14:00."),)),
    CallSpec("OMSOH", "SOH-0399", "pms", "MV Sample Delta", 461000108, "9900108", "General cargo", 160, 8.5, G, "general",
             declared=-150, ops=800, berth="B4", berth_start=-60, status="alongside", release=(740, 820)),
    CallSpec("OMSOH", "SOH-0412", "email", "MV Sample Meridian", 461000101, "9900101", "Container ship, 2,800 TEU", 222, 11.5, A, "container",
             declared=480, ops=390, arrive=470, track=Track(330, ((0, 12.4),)), berth="B1", berth_start=510,
             log=(Log(120, "email", "agent", "Arrival notice: ETA 08:00 at the pilot station, 2,800 TEU for Berth B1."),)),
    CallSpec("OMSOH", "SOH-0418", "email", "MV Sample Pearl", 461000102, "9900102", "Bulk carrier", 229, 12.8, G, "bulk",
             declared=1080, ops=480, arrive=1350, track=Track(110, ((0, 13.5), (300, 9.8)), history_min=1200),
             pending=("documents", "pilot_booked"), cause="Swell on the approach, speed reduced to 9.8 kn",
             log=(Log(-300, "email", "agent", "Arrival notice: ETA 18:00. Documents to follow."),)),
    CallSpec("OMSOH", "SOH-0409", "pms", "MV Sample Horizon", 461000103, "9900103", "General cargo", 180, 9.5, A, "general",
             declared=690, ops=465, arrive=735, track=Track(75, ((0, 11.0),)), berth="B4", berth_start=720, pending=("pilot_booked",)),
    CallSpec("OMSOH", "SOH-0401", "pms", "MV Sample Aurora", 461000104, "9900104", "Container ship, 1,900 TEU", 200, 10.5, G, "container",
             declared=390, ops=420, arrive=375, track=Track(60, ((0, 13.0),)), berth="B2", berth_start=420,
             log=(Log(315, "vhf", "master", "Master on VHF: 15 nm out, expects the pilot station at 06:15."),)),
    CallSpec("OMSOH", "SOH-0421", "pms", "MV Sample Orion", 461000105, "9900105", "Tanker", 183, 11.0, C, "tanker",
             declared=900, ops=390, arrive=905, track=Track(100, ((0, 12.0),)), berth="B3", berth_start=930, pending=("pilot_booked",)),
    # --- Duqm: phone, VHF and WhatsApp; berth plan typed in at the berthing meeting ---
    CallSpec("OMDQM", "DQM-0377", "manual", "MV Sample Nadir", 461000201, "9900201", "Tanker", 190, 11.0, G, "tanker",
             declared=560, ops=360, arrive=585, track=Track(80, ((0, 12.0),)), berth="Q1", berth_start=630,
             log=(Log(-420, "phone", "agent", "Agent phoned the harbour master: tanker, ETA 09:20."),
                  Log(270, "in_person", "port_control", "Morning berthing meeting: Nadir to Q1 at 10:30."))),
    CallSpec("OMDQM", "DQM-0380", "manual", "MV Sample Falcon", 461000202, "9900202", "Ro-ro", 200, 9.0, A, "general",
             declared=840, ops=170, arrive=1010, track=Track(150, ((0, 14.0), (200, 10.5)), history_min=1100),
             pending=("documents", "berth_confirmed", "pilot_booked"), cause="Adverse weather, route changed",
             log=(Log(200, "phone", "agent", "Agent phoned: ro-ro, ETA 14:00. Berth not discussed yet."),)),
    CallSpec("OMDQM", "DQM-0384", "manual", "MV Sample Tern", 461000203, "9900203", "Bulk carrier", 190, 11.5, C, "bulk",
             declared=1200, ops=420, arrive=1195, track=Track(40, ((0, 12.5),)), berth="Q2", berth_start=1230, pending=("pilot_booked",),
             log=(Log(250, "whatsapp", "agent", "Agent on WhatsApp: bulk carrier, ETA 20:00."),)),
    # --- Salalah: calls and approvals come from the Single Window --------------
    CallSpec("OMSLL", "2026/0498", "msw", "MV Sample Mirbat", 461000300, "9900300", "Container ship, 8,000 TEU", 330, 14.0, C, "container",
             declared=-100, ops=700, berth="B2", berth_start=-60, status="alongside", release=(600, 640)),
    CallSpec("OMSLL", "2026/0502", "msw", "MV Sample Dhofar", 461000301, "9900301", "Container ship, 6,100 TEU", 300, 13.5, A, "container",
             declared=450, ops=480, arrive=520, track=Track(200, ((0, 15.0), (300, 12.0))), berth="B2", berth_start=480,
             cause="Queue at the pilot station"),
    CallSpec("OMSLL", "2026/0505", "msw", "MV Sample Qara", 461000302, "9900302", "Container ship, 3,400 TEU", 260, 12.0, G, "container",
             declared=700, ops=420, arrive=705, track=Track(170, ((0, 14.0),)), berth="B1", berth_start=730, pending=("pilot_booked",)),
    CallSpec("OMSLL", "2026/0509", "msw", "MV Sample Raysut", 461000303, "9900303", "Container ship, 4,800 TEU", 294, 13.0, C, "container",
             declared=960, ops=420, arrive=1020, track=Track(230, ((0, 14.5), (500, 12.5))), berth="B3", berth_start=990,
             pending=("documents", "pilot_booked")),
)

DAY_START_MINUTE = 330  # the demo opens at 05:30 local time
