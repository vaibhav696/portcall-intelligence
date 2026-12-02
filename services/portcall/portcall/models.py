"""ORM mappings for db/migrations. Geometry columns are generated in SQL and not mapped."""
from datetime import datetime

from sqlalchemy import ARRAY, Boolean, Float, ForeignKey, Integer, Numeric, Text, text
from sqlalchemy.dialects.postgresql import JSONB, TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

TS = TIMESTAMP(timezone=True)


class Base(DeclarativeBase):
    pass


class Port(Base):
    __tablename__ = "port"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(Text, unique=True)
    name: Mapped[str] = mapped_column(Text)
    pilot_lat: Mapped[float] = mapped_column(Float)
    pilot_lon: Mapped[float] = mapped_column(Float)
    anchorage_lat: Mapped[float] = mapped_column(Float)
    anchorage_lon: Mapped[float] = mapped_column(Float)
    eta_threshold_minutes: Mapped[int] = mapped_column(Integer, default=120)
    ref_prefix: Mapped[str] = mapped_column(Text, default="PC")
    ref_seq: Mapped[int] = mapped_column(Integer, default=600)
    readiness_items: Mapped[list[dict]] = mapped_column(JSONB, default=list)

    integrations: Mapped[list["PortIntegration"]] = relationship(back_populates="port", lazy="selectin")
    berths: Mapped[list["Berth"]] = relationship(back_populates="port", lazy="selectin", order_by="Berth.code")

    def has(self, system: str) -> bool:
        return any(i.system == system and i.enabled for i in self.integrations)

    @property
    def planning(self) -> bool:
        """Berth planning works once the berths are registered, with or without a PMS."""
        return bool(self.berths)

    @property
    def level(self) -> int:
        """0 logbook, 1 planned, 2 connected (PMS or TOS), 3 Single Window."""
        if self.has("msw"):
            return 3
        if self.has("pms") or self.has("tos"):
            return 2
        return 1 if self.planning else 0


class PortIntegration(Base):
    __tablename__ = "port_integration"
    port_id: Mapped[int] = mapped_column(ForeignKey("port.id"), primary_key=True)
    system: Mapped[str] = mapped_column(Text, primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    port: Mapped[Port] = relationship(back_populates="integrations")


class Berth(Base):
    __tablename__ = "berth"
    id: Mapped[int] = mapped_column(primary_key=True)
    port_id: Mapped[int] = mapped_column(ForeignKey("port.id"))
    code: Mapped[str] = mapped_column(Text)
    max_loa_m: Mapped[float] = mapped_column(Numeric(6, 1))
    max_draught_m: Mapped[float] = mapped_column(Numeric(4, 1))
    cargo_types: Mapped[list[str]] = mapped_column(ARRAY(Text))
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    port: Mapped[Port] = relationship(back_populates="berths")


class Vessel(Base):
    __tablename__ = "vessel"
    id: Mapped[int] = mapped_column(primary_key=True)
    imo: Mapped[str | None] = mapped_column(Text)
    mmsi: Mapped[int | None] = mapped_column(Integer, unique=True)
    name: Mapped[str] = mapped_column(Text)
    ship_type: Mapped[str] = mapped_column(Text)
    loa_m: Mapped[float] = mapped_column(Numeric(6, 1))
    draught_m: Mapped[float] = mapped_column(Numeric(4, 1))


class PortCall(Base):
    __tablename__ = "port_call"
    id: Mapped[int] = mapped_column(primary_key=True)
    port_id: Mapped[int] = mapped_column(ForeignKey("port.id"))
    vessel_id: Mapped[int] = mapped_column(ForeignKey("vessel.id"))
    reference: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text, default="manual")
    agent_name: Mapped[str] = mapped_column(Text)
    cargo_type: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="expected")
    reported_eta: Mapped[datetime] = mapped_column(TS)
    readiness: Mapped[dict] = mapped_column(JSONB, default=dict)
    release_source: Mapped[str | None] = mapped_column(Text)
    share_token: Mapped[str] = mapped_column(Text, server_default=text("substr(md5(random()::text || clock_timestamp()::text), 1, 18)"))
    planned_berth_id: Mapped[int | None] = mapped_column(ForeignKey("berth.id"))
    planned_berth_start: Mapped[datetime | None] = mapped_column(TS)
    ops_minutes: Mapped[int] = mapped_column(Integer)
    release_from: Mapped[datetime | None] = mapped_column(TS)
    release_to: Mapped[datetime | None] = mapped_column(TS)
    actual_arrival: Mapped[datetime | None] = mapped_column(TS)
    agreed_window_from: Mapped[datetime | None] = mapped_column(TS)
    agreed_window_to: Mapped[datetime | None] = mapped_column(TS)
    cause_note: Mapped[str | None] = mapped_column(Text)

    vessel: Mapped[Vessel] = relationship(lazy="joined")
    port: Mapped[Port] = relationship(lazy="joined")
    planned_berth: Mapped[Berth | None] = relationship(lazy="joined")


class AisPosition(Base):
    __tablename__ = "ais_position"
    id: Mapped[int] = mapped_column(primary_key=True)
    mmsi: Mapped[int] = mapped_column(Integer)
    ts: Mapped[datetime] = mapped_column(TS)
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    sog_kn: Mapped[float | None] = mapped_column(Float)
    cog_deg: Mapped[float | None] = mapped_column(Float)
    heading_deg: Mapped[float | None] = mapped_column(Float)
    nav_status: Mapped[int | None] = mapped_column(Integer)
    raw: Mapped[str | None] = mapped_column(Text)


class EtaPrediction(Base):
    __tablename__ = "eta_prediction"
    id: Mapped[int] = mapped_column(primary_key=True)
    call_id: Mapped[int] = mapped_column(ForeignKey("port_call.id"))
    predicted_at: Mapped[datetime] = mapped_column(TS)
    eta: Mapped[datetime] = mapped_column(TS)
    confidence_min: Mapped[int] = mapped_column(Integer)
    distance_nm: Mapped[float | None] = mapped_column(Float)
    model: Mapped[str] = mapped_column(Text)


class Decision(Base):
    __tablename__ = "decision"
    id: Mapped[int] = mapped_column(primary_key=True)
    call_id: Mapped[int] = mapped_column(ForeignKey("port_call.id"))
    option_key: Mapped[str] = mapped_column(Text)
    option: Mapped[dict] = mapped_column(JSONB)
    accepted: Mapped[bool] = mapped_column(Boolean)
    reason: Mapped[str | None] = mapped_column(Text)
    decided_by: Mapped[str] = mapped_column(Text)
    decided_at: Mapped[datetime] = mapped_column(TS)


class Alert(Base):
    __tablename__ = "alert"
    id: Mapped[int] = mapped_column(primary_key=True)
    port_id: Mapped[int] = mapped_column(ForeignKey("port.id"))
    call_id: Mapped[int | None] = mapped_column(ForeignKey("port_call.id"))
    kind: Mapped[str] = mapped_column(Text)
    severity: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text)
    audience: Mapped[list[str]] = mapped_column(ARRAY(Text))
    dedupe_key: Mapped[str | None] = mapped_column(Text, unique=True)
    created_at: Mapped[datetime] = mapped_column(TS)


class AlertAck(Base):
    __tablename__ = "alert_ack"
    alert_id: Mapped[int] = mapped_column(ForeignKey("alert.id"), primary_key=True)
    role: Mapped[str] = mapped_column(Text, primary_key=True)
    acked_at: Mapped[datetime] = mapped_column(TS)


class SimClock(Base):
    __tablename__ = "sim_clock"
    id: Mapped[bool] = mapped_column(Boolean, primary_key=True, default=True)
    real_anchor: Mapped[datetime] = mapped_column(TS)
    scenario_anchor: Mapped[datetime] = mapped_column(TS)
    speed: Mapped[float] = mapped_column(Float)


class CallUpdate(Base):
    __tablename__ = "call_update"
    id: Mapped[int] = mapped_column(primary_key=True)
    call_id: Mapped[int] = mapped_column(ForeignKey("port_call.id"))
    at: Mapped[datetime] = mapped_column(TS)
    kind: Mapped[str] = mapped_column(Text)
    channel: Mapped[str] = mapped_column(Text)
    party: Mapped[str] = mapped_column(Text)
    text: Mapped[str] = mapped_column(Text)
    by_name: Mapped[str] = mapped_column(Text)


class Contact(Base):
    __tablename__ = "contact"
    id: Mapped[int] = mapped_column(primary_key=True)
    port_id: Mapped[int] = mapped_column(ForeignKey("port.id"))
    name: Mapped[str] = mapped_column(Text)
    organisation: Mapped[str] = mapped_column(Text)
    role: Mapped[str] = mapped_column(Text)
    channel: Mapped[str] = mapped_column(Text)
    address: Mapped[str] = mapped_column(Text)


class Outbox(Base):
    __tablename__ = "outbox"
    id: Mapped[int] = mapped_column(primary_key=True)
    port_id: Mapped[int] = mapped_column(ForeignKey("port.id"))
    call_id: Mapped[int | None] = mapped_column(ForeignKey("port_call.id"))
    at: Mapped[datetime] = mapped_column(TS)
    channel: Mapped[str] = mapped_column(Text)
    address: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    organisation: Mapped[str] = mapped_column(Text)
    subject: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(Text)
    sent_at: Mapped[datetime | None] = mapped_column(TS)
