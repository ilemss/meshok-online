"""Pytest configuration and shared PostgreSQL test fixtures."""

from pathlib import Path
import sys
from urllib.parse import urlparse, urlunparse
import psycopg
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import Settings
from app.db import ensure_schema
from app.main import create_app


def _ensure_test_database_exists(test_dsn: str) -> None:
    """Create the test database if it does not exist on the PostgreSQL server."""
    parsed = urlparse(test_dsn)
    db_name = parsed.path.lstrip("/")
    if not db_name.replace("_", "").isalnum():
        raise ValueError(f"Unsafe test database name: {db_name}")
    admin_dsn = urlunparse(parsed._replace(path="/meshok_db"))
    with psycopg.connect(admin_dsn, autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 FROM pg_database WHERE datname = %s", (db_name,))
            if cur.fetchone() is None:
                cur.execute(f"CREATE DATABASE {db_name}")


@pytest.fixture(scope="session")
def test_settings() -> Settings:
    """Settings bound to the isolated test PostgreSQL database."""
    base = Settings()
    _ensure_test_database_exists(base.test_database_url)
    ensure_schema(base.test_database_url)
    return Settings(
        database_url=base.test_database_url,
        test_database_url=base.test_database_url,
        app_secret="test-secret-key-at-least-32-characters-long",
        telegram_bot_token="123456:TEST_BOT_TOKEN",
        telegram_bot_username="meshok_test_bot",
        dev_auth=True,
    )


@pytest.fixture
def clean_db(test_settings: Settings) -> None:
    """Truncate all domain tables before each integration test."""
    with psycopg.connect(test_settings.database_url, autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "TRUNCATE TABLE movies, rounds, room_members, rooms, users, events, feedback RESTART IDENTITY CASCADE"
            )


@pytest.fixture
def client(test_settings: Settings, clean_db: None) -> TestClient:
    """Return a FastAPI TestClient wired to a clean PostgreSQL database."""
    app = create_app(test_settings)
    with TestClient(app) as tc:
        yield tc
