"""Ensure the isolated PostgreSQL test database exists and start the E2E backend server."""

from __future__ import annotations

import os
from pathlib import Path
import sys
from urllib.parse import urlparse, urlunparse
import psycopg
import uvicorn

ROOT_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def ensure_database_exists(dsn: str) -> None:
    """Create the target database on PostgreSQL if it does not already exist."""
    parsed = urlparse(dsn)
    db_name = parsed.path.lstrip("/")
    if not db_name or not db_name.replace("_", "").isalnum():
        raise ValueError(f"Unsafe test database name: {db_name!r}")
    admin_dsn = urlunparse(parsed._replace(path="/meshok_db"))
    with psycopg.connect(admin_dsn, autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 FROM pg_database WHERE datname = %s", (db_name,))
            if cur.fetchone() is None:
                cur.execute(f"CREATE DATABASE {db_name}")


def main() -> None:
    dsn = os.environ.get(
        "DATABASE_URL",
        "postgresql://meshok_user:meshok_password@localhost:5433/meshok_test_db",
    )
    port = int(os.environ.get("E2E_BACKEND_PORT", "8001"))
    ensure_database_exists(dsn)
    uvicorn.run("app.main:app", host="127.0.0.1", port=port)


if __name__ == "__main__":
    main()
