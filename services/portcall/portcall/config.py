from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PORTCALL_", env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://portcall:portcall@localhost:55432/portcall"
    migrations_dir: Path = ROOT / "db" / "migrations"
    sample_feed: Path = ROOT / "data" / "sample" / "demo_feed.nmea"

    # Demo clock: scenario minutes run this many times faster than real time.
    # Set to 1 for real operation.
    demo_speed: float = 10.0

    # AIS source: "replay" reads the sample NMEA file, "aisstream" connects to aisstream.io.
    ais_source: str = "replay"
    aisstream_api_key: str = ""

    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:8080"]


settings = Settings()
