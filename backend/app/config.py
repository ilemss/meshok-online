"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[2]
INSECURE_DEFAULT_SECRETS: frozenset[str] = frozenset(
    {
        "",
        "dev-only-secret-change-in-production-32bytes",
        "change-me-in-production-at-least-32-chars",
    }
)


class Settings(BaseSettings):
    """Runtime settings for FastAPI backend."""

    database_url: str = "postgresql://meshok_user:meshok_password@localhost:5433/meshok_db"
    test_database_url: str = "postgresql://meshok_user:meshok_password@localhost:5433/meshok_test_db"
    app_secret: str = "dev-only-secret-change-in-production-32bytes"
    telegram_bot_token: str = ""
    telegram_bot_username: str = "meshok_online_bot"
    dev_auth: bool = False
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> list[str]:
        """Return parsed list of allowed CORS origins."""
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    def validate_runtime_security(self) -> None:
        """Fail fast in production mode when APP_SECRET is missing, weak, or a placeholder."""
        secret = self.app_secret.strip()
        if not self.dev_auth and (
            secret in INSECURE_DEFAULT_SECRETS or len(secret) < 32
        ):
            raise RuntimeError(
                "APP_SECRET must be at least 32 non-whitespace characters and not a default placeholder when DEV_AUTH=false."
            )


@lru_cache
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
