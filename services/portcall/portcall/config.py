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
    # Address of the web app, used in links sent to people outside the app.
    public_app_url: str = "http://localhost:8080/"

    # Sign-in with Supabase Auth. Leave supabase_url empty for the open demo, where the
    # role comes from the X-Role header. See portcall/api/auth.py.
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    supabase_jwt_secret: str = ""  # only for older projects that sign tokens with HS256
    # Agency a signed-in shipping agent acts for. In production this comes from the
    # agent's organisation in MSW/PCS.
    demo_agent: str = "Sample Agency"


settings = Settings()
