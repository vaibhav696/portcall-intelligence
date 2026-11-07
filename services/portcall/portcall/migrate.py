"""Apply db/migrations/*.sql in order, once each."""
from sqlalchemy import text

from portcall.config import settings
from portcall.db import engine


def main() -> None:
    files = sorted(settings.migrations_dir.glob("*.sql"))
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE IF NOT EXISTS schema_migration (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"))
        done = {r[0] for r in conn.execute(text("SELECT name FROM schema_migration"))}
        for f in files:
            if f.name in done:
                continue
            conn.exec_driver_sql(f.read_text())
            conn.execute(text("INSERT INTO schema_migration (name) VALUES (:n)"), {"n": f.name})
            print(f"applied {f.name}")
    print(f"migrations up to date ({len(files)} files)")


if __name__ == "__main__":
    main()
