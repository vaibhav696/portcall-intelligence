from datetime import datetime
from typing import Literal

from pydantic import BaseModel

Role = Literal["port_authority", "shipping_agent", "terminal_operator", "marine"]
Risk = Literal["high", "medium", "low"]


class Integration(BaseModel):
    system: str
    enabled: bool


class ReadinessItem(BaseModel):
    key: str = ""
    label: str
    owner: Role
    msw_term: str | None = None


class BerthInfo(BaseModel):
    code: str
    max_loa_m: float
    max_draught_m: float
    cargo_types: list[str]


class PortOut(BaseModel):
    code: str
    name: str
    timezone: str
    eta_threshold_minutes: int
    level: int
    level_name: str
    reference_label: str
    integrations: list[Integration]
    features: dict[str, bool]
    readiness_items: list[ReadinessItem]
    berths: list[BerthInfo]


class ReadinessSummary(BaseModel):
    done: int
    total: int
    next: str | None


class OptionOut(BaseModel):
    key: str
    kind: str
    title: str
    detail: str
    wait_min: int
    berth: str | None
    start: datetime | None
    window_from: datetime | None
    window_to: datetime | None
    recommended: bool
    checks: list[str]


class DecisionOut(BaseModel):
    option_key: str
    title: str
    accepted: bool
    reason: str | None
    decided_by: str
    decided_at: datetime


class CallOut(BaseModel):
    id: int
    reference: str
    source: str
    vessel: str
    imo: str | None
    mmsi: int | None
    ship_type: str
    agent: str
    cargo_type: str
    status: str
    reported_eta: datetime
    predicted_eta: datetime
    eta_source: Literal["ais", "reported", "actual"]
    confidence_min: int | None
    distance_nm: float | None
    delta_min: int
    berth: str | None
    planned_berth_start: datetime | None
    berth_ready: datetime | None
    wait_min: int
    conflict: bool
    conflict_until: datetime | None
    risk: Risk
    reason: str
    readiness: ReadinessSummary
    has_options: bool
    decision: DecisionOut | None


class EtaPoint(BaseModel):
    predicted_at: datetime
    eta: datetime
    confidence_min: int


class TimelineItem(BaseModel):
    label: str
    detail: str
    state: Literal["done", "pending", "blocked", "future"]


class ReadinessState(ReadinessItem):
    done: bool
    done_at: datetime | None
    done_by: str | None


class CallUpdateOut(BaseModel):
    id: int
    at: datetime
    kind: str
    channel: str
    party: str
    text: str
    by: str


class CallDetail(CallOut):
    cause_note: str | None
    loa_m: float
    draught_m: float
    release_from: datetime | None
    release_to: datetime | None
    release_source: str | None
    agreed_window_from: datetime | None
    agreed_window_to: datetime | None
    eta_history: list[EtaPoint]
    timeline: list[TimelineItem]
    options: list[OptionOut]
    readiness_items: list[ReadinessState]
    updates: list[CallUpdateOut]
    share_token: str


class DecisionIn(BaseModel):
    option_key: str
    accept: bool
    reason: str | None = None


class AlertOut(BaseModel):
    id: int
    call_id: int | None
    kind: str
    severity: Literal["critical", "warning", "info"]
    title: str
    body: str
    created_at: datetime
    acknowledged: bool


class BerthBar(BaseModel):
    call_id: int
    label: str
    start: datetime
    end: datetime
    kind: Literal["alongside", "confirmed", "planned", "predicted"]
    planned_start: datetime | None = None
    release_from: datetime | None = None
    release_to: datetime | None = None
    conflict_until: datetime | None = None


class BerthRow(BaseModel):
    code: str
    max_loa_m: float | None
    max_draught_m: float | None
    cargo_types: list[str]
    bars: list[BerthBar]


class Schedule(BaseModel):
    now: datetime
    plan_source: Literal["pms", "manual"]
    rows: list[BerthRow]


class Summary(BaseModel):
    now: datetime
    calls: int
    material_eta_changes: int
    conflicts: int | None
    waiting_minutes: int | None
    open_alerts: int


class IntegrationIn(BaseModel):
    enabled: bool


class PortSettingsIn(BaseModel):
    eta_threshold_minutes: int


class WhatIfChange(BaseModel):
    type: Literal["delay", "release", "close_berth"]
    call_id: int | None = None
    minutes: int = 0
    berth: str | None = None
    start_in_minutes: int = 0
    hours: float = 0


class WhatIfIn(BaseModel):
    changes: list[WhatIfChange]


class WhatIfTotals(BaseModel):
    waiting_minutes: int
    conflicts: int
    high_risk: int


class Recommendation(BaseModel):
    title: str
    wait_min: int


class WhatIfCall(BaseModel):
    id: int
    vessel: str
    status: str
    berth: str | None
    eta_before: datetime
    eta_after: datetime
    ready_before: datetime | None
    ready_after: datetime | None
    wait_before: int
    wait_after: int
    conflict_before: bool
    conflict_after: bool
    risk_before: Risk
    risk_after: Risk
    changed: bool
    recommendation_before: Recommendation | None
    recommendation: Recommendation | None


class WhatIfBar(BaseModel):
    call_id: int
    label: str
    berth: str
    start: datetime
    end: datetime
    conflict: bool


class WhatIfClosure(BaseModel):
    berth: str
    start: datetime
    end: datetime


class WhatIfTimeline(BaseModel):
    berths: list[str]
    before: list[WhatIfBar]
    after: list[WhatIfBar]
    closures: list[WhatIfClosure]


class WhatIfOut(BaseModel):
    now: datetime
    labels: list[str]
    baseline: WhatIfTotals
    scenario: WhatIfTotals
    calls: list[WhatIfCall]
    timeline: WhatIfTimeline


Channel = Literal["vhf", "phone", "email", "whatsapp", "in_person", "system"]
Party = Literal["master", "agent", "terminal", "pilot", "port_control", "system"]


class NewCallIn(BaseModel):
    vessel_name: str
    imo: str | None = None
    ship_type: str
    loa_m: float
    draught_m: float
    cargo_type: str
    agent: str | None = None
    reported_eta: datetime
    ops_hours: float
    reference: str | None = None
    channel: Channel = "phone"
    note: str | None = None


class UpdateIn(BaseModel):
    kind: Literal["eta", "arrived", "finish", "departed", "note"]
    channel: Channel
    party: Party
    time: datetime | None = None
    note: str | None = None


class Departed(BaseModel):
    id: int
    departed: bool = True


class ReadyIn(BaseModel):
    done: bool


class BerthIn(BaseModel):
    berth: str
    start: datetime


class PlanRow(BaseModel):
    call: str
    berth: str
    start: str


class PlanIn(BaseModel):
    rows: list[PlanRow]


class PlanProblem(BaseModel):
    row: int
    call: str
    message: str


class PlanOut(BaseModel):
    applied: int
    problems: list[PlanProblem]


class ReadinessItemsIn(BaseModel):
    items: list[ReadinessItem]


class ContactIn(BaseModel):
    name: str
    organisation: str
    role: Role
    channel: Literal["email", "sms", "whatsapp"]
    address: str


class ContactOut(ContactIn):
    id: int


class OutboxOut(BaseModel):
    id: int
    at: datetime
    channel: str
    to: str
    name: str
    organisation: str
    subject: str
    body: str
    call_id: int | None
    link: str | None


class SharedOut(BaseModel):
    reference: str
    reference_label: str
    vessel: str
    ship_type: str
    port: str
    status: str
    reported_eta: datetime
    predicted_eta: datetime
    eta_source: str
    berth: str | None
    berth_start: datetime | None
    wait_min: int
    as_of: datetime
