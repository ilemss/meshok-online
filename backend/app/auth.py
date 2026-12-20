"""Authentication helpers: Telegram initData HMAC verification, DEV profiles, and Bearer tokens."""

import base64
from dataclasses import dataclass
import hashlib
import hmac
import json
import time
from urllib.parse import parse_qsl

from .domain import AppError

DEV_PROFILES: dict[str, tuple[int, str, str]] = {
    "partner1": (100001, "Партнёр 1", "partner1"),
    "partner2": (100002, "Партнёр 2", "partner2"),
    "guest3": (100003, "Гость 3", "guest3"),
}


@dataclass(frozen=True)
class TelegramUserData:
    """Verified Telegram user identity extracted from initData or dev profile."""

    telegram_user_id: int
    display_name: str
    username: str | None


@dataclass(frozen=True)
class TokenPayload:
    """Decoded Bearer session payload."""

    user_id: int
    telegram_user_id: int
    exp: int


def verify_telegram_init_data(
    init_data: str,
    bot_token: str,
    *,
    max_age_seconds: int = 86400,
    now_ts: int | None = None,
) -> TelegramUserData:
    """Verify Telegram WebApp initData signature via HMAC-SHA256 and extract user."""
    if not bot_token:
        raise AppError(503, "bot_token_missing", "Авторизация Telegram не настроена на сервере.")
    if not init_data or not init_data.strip():
        raise AppError(401, "missing_init_data", "Отсутствуют данные авторизации Telegram.")

    try:
        pairs = parse_qsl(init_data, keep_blank_values=True, strict_parsing=True)
    except ValueError as exc:
        raise AppError(401, "invalid_init_data", "Некорректный формат initData.") from exc

    data = dict(pairs)
    received_hash = data.pop("hash", None)
    if not received_hash:
        raise AppError(401, "missing_hash", "Отсутствует подпись initData.")

    auth_date_raw = data.get("auth_date")
    if not auth_date_raw:
        raise AppError(401, "missing_auth_date", "Отсутствует время авторизации initData.")
    try:
        auth_date = int(auth_date_raw)
    except ValueError as exc:
        raise AppError(401, "invalid_auth_date", "Некорректное время авторизации.") from exc

    current_ts = int(time.time()) if now_ts is None else now_ts
    if current_ts - auth_date > max_age_seconds or auth_date - current_ts > 300:
        raise AppError(401, "expired_init_data", "Сессия Telegram устарела. Откройте приложение заново.")

    check_string = "\n".join(f"{key}={data[key]}" for key in sorted(data.keys()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    expected_hash = hmac.new(secret_key, check_string.encode("utf-8"), hashlib.sha256).hexdigest()

    if not hmac.compare_digest(expected_hash, received_hash):
        raise AppError(401, "invalid_signature", "Подпись Telegram не прошла проверку.")

    user_raw = data.get("user")
    if not user_raw:
        raise AppError(401, "missing_user", "В initData отсутствует профиль пользователя.")
    try:
        user_obj = json.loads(user_raw)
    except json.JSONDecodeError as exc:
        raise AppError(401, "invalid_user_json", "Некорректный JSON пользователя.") from exc

    tg_id = user_obj.get("id")
    if not isinstance(tg_id, int):
        raise AppError(401, "invalid_user_id", "Отсутствует идентификатор пользователя Telegram.")

    first = str(user_obj.get("first_name") or "").strip()
    last = str(user_obj.get("last_name") or "").strip()
    username = user_obj.get("username")
    display_name = " ".join(part for part in (first, last) if part) or (
        f"@{username}" if username else f"User {tg_id}"
    )

    return TelegramUserData(
        telegram_user_id=tg_id,
        display_name=display_name[:120],
        username=str(username)[:120] if username else None,
    )


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def create_access_token(
    user_id: int,
    telegram_user_id: int,
    secret: str,
    ttl_seconds: int = 86400 * 7,
) -> str:
    """Issue an HMAC-SHA256 signed session token."""
    payload = {
        "uid": user_id,
        "tg": telegram_user_id,
        "exp": int(time.time()) + ttl_seconds,
    }
    body = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(secret.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64url_encode(sig)}"


def decode_access_token(token: str, secret: str) -> TokenPayload:
    """Validate and decode a Bearer session token."""
    if not token or "." not in token:
        raise AppError(401, "invalid_token", "Требуется авторизация.")
    body, sig_part = token.split(".", 1)
    try:
        expected_sig = hmac.new(secret.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
        actual_sig = _b64url_decode(sig_part)
        if not hmac.compare_digest(expected_sig, actual_sig):
            raise AppError(401, "invalid_token", "Недействительный токен сессии.")
        data = json.loads(_b64url_decode(body).decode("utf-8"))
    except AppError:
        raise
    except (ValueError, json.JSONDecodeError) as exc:
        raise AppError(401, "invalid_token", "Некорректный токен сессии.") from exc

    exp = int(data.get("exp", 0))
    if exp < int(time.time()):
        raise AppError(401, "token_expired", "Сессия истекла. Войдите снова.")

    return TokenPayload(
        user_id=int(data["uid"]),
        telegram_user_id=int(data["tg"]),
        exp=exp,
    )
