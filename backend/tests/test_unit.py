"""Unit tests for domain rules and Telegram initData verification."""

import hashlib
import hmac
import json
from pathlib import Path
import sys
from urllib.parse import urlencode
from fastapi.testclient import TestClient
import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.auth import decode_access_token, verify_telegram_init_data
from app.config import Settings
from app.domain import AppError, can_draw_round, normalize_invite_code, normalize_movie_title
from app.main import create_app


def _build_signed_init_data(bot_token: str, user_payload: dict, auth_date: int) -> str:
    """Construct a valid Telegram WebApp initData query string per Telegram spec."""
    fields = {
        "auth_date": str(auth_date),
        "query_id": "AAHdF6IQAAAAAN0XohDhrOrc",
        "user": json.dumps(user_payload, separators=(",", ":")),
    }
    check_string = "\n".join(f"{k}={fields[k]}" for k in sorted(fields.keys()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    sig = hmac.new(secret_key, check_string.encode("utf-8"), hashlib.sha256).hexdigest()
    fields["hash"] = sig
    return urlencode(fields)


def test_normalize_movie_title_rules() -> None:
    assert normalize_movie_title("  Интерстеллар  ") == "Интерстеллар"
    assert normalize_movie_title("Начало") == "Начало"

    with pytest.raises(AppError) as empty_err:
        normalize_movie_title("   ")
    assert empty_err.value.code == "empty_title"

    with pytest.raises(AppError) as long_err:
        normalize_movie_title("А" * 201)
    assert long_err.value.code == "title_too_long"


def test_normalize_invite_code_rules() -> None:
    assert normalize_invite_code(" ab12cd34 ") == "AB12CD34"
    with pytest.raises(AppError) as err:
        normalize_invite_code("   ")
    assert err.value.code == "empty_invite_code"


def test_can_draw_round_state_machine() -> None:
    # 1 partner joined and added -> cannot draw
    assert can_draw_round(1, {1}, 1, "collecting") is False
    # 2 partners joined, only 1 added -> cannot draw
    assert can_draw_round(2, {1}, 1, "collecting") is False
    # Round 1: 2 partners, 1+1 added (2 in bag) -> can draw
    assert can_draw_round(2, {1, 2}, 2, "collecting") is True
    # Next round after draw: 1 film left in bag, 0 added in new round -> cannot draw
    assert can_draw_round(2, set(), 1, "collecting") is False
    # Drawn round -> cannot draw
    assert can_draw_round(2, {1, 2}, 2, "drawn") is False


def test_verify_telegram_init_data_valid_and_invalid() -> None:
    bot_token = "999888:ABC_TEST_TOKEN"
    now = 1_765_000_000
    signed = _build_signed_init_data(
        bot_token,
        {"id": 424242, "first_name": "Роман", "last_name": "Арефьев", "username": "ilemss"},
        auth_date=now - 60,
    )

    user = verify_telegram_init_data(signed, bot_token, now_ts=now)
    assert user.telegram_user_id == 424242
    assert user.display_name == "Роман Арефьев"
    assert user.username == "ilemss"

    # Tampered signature fails
    tampered = signed.replace("424242", "424243")
    with pytest.raises(AppError) as sig_err:
        verify_telegram_init_data(tampered, bot_token, now_ts=now)
    assert sig_err.value.code == "invalid_signature"

    # Expired initData fails
    expired = _build_signed_init_data(bot_token, {"id": 424242, "first_name": "Роман"}, now - 90000)
    with pytest.raises(AppError) as exp_err:
        verify_telegram_init_data(expired, bot_token, now_ts=now)
    assert exp_err.value.code == "expired_init_data"

    # Missing token fails loudly
    with pytest.raises(AppError) as tok_err:
        verify_telegram_init_data(signed, "", now_ts=now)
    assert tok_err.value.code == "bot_token_missing"

    # Non-ASCII Bearer token returns 401 invalid_token rather than UnicodeEncodeError
    with pytest.raises(AppError) as non_ascii_err:
        decode_access_token("é.é", "test-secret-key-at-least-32-characters-long")
    assert non_ascii_err.value.status_code == 401
    assert non_ascii_err.value.code == "invalid_token"


def test_production_security_guard_rejects_default_or_short_secret() -> None:
    # Default config without .env must keep DEV_AUTH disabled and fail fast on app lifespan start
    default_cfg = Settings(_env_file=None)
    assert default_cfg.dev_auth is False
    app_with_default = create_app(default_cfg)
    with pytest.raises(RuntimeError):
        with TestClient(app_with_default):
            pass

    # Production mode rejects placeholder and short APP_SECRET
    with pytest.raises(RuntimeError):
        default_cfg.validate_runtime_security()

    with pytest.raises(RuntimeError):
        Settings(_env_file=None, dev_auth=False, app_secret="short-secret").validate_runtime_security()

    with pytest.raises(RuntimeError):
        Settings(_env_file=None, dev_auth=False, app_secret=" " * 40).validate_runtime_security()

    with pytest.raises(RuntimeError):
        Settings(
            _env_file=None,
            dev_auth=False,
            app_secret="change-me-in-production-at-least-32-chars",
        ).validate_runtime_security()

    # Production mode accepts a strong 32+ char non-placeholder secret
    Settings(
        _env_file=None,
        dev_auth=False,
        app_secret="prod-random-secret-key-9f4e2a7c8b1d6035",
    ).validate_runtime_security()
