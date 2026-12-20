"""Pure domain validation rules and state helpers."""

import secrets

INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
MAX_TITLE_LENGTH = 200
MAX_ROOM_MEMBERS = 2


class AppError(Exception):
    """Base application error carrying HTTP status and machine-readable code."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


def normalize_movie_title(raw_title: str) -> str:
    """Trim whitespace and validate that movie title is non-empty and within length."""
    cleaned = raw_title.strip()
    if not cleaned:
        raise AppError(422, "empty_title", "Введите название фильма.")
    if len(cleaned) > MAX_TITLE_LENGTH:
        raise AppError(
            422,
            "title_too_long",
            f"Название фильма не должно превышать {MAX_TITLE_LENGTH} символов.",
        )
    return cleaned


def normalize_invite_code(raw_code: str) -> str:
    """Normalize invite code entered by a user."""
    cleaned = raw_code.strip().upper()
    if not cleaned:
        raise AppError(422, "empty_invite_code", "Введите код приглашения.")
    return cleaned


def generate_invite_code(length: int = 8) -> str:
    """Generate an unambiguous uppercase invite code."""
    return "".join(secrets.choice(INVITE_ALPHABET) for _ in range(length))


def can_draw_round(
    member_count: int,
    submitted_user_ids_in_round: set[int],
    bag_count: int,
    round_status: str,
) -> bool:
    """Return True iff the round is ready for an atomic random draw."""
    if round_status != "collecting":
        return False
    if member_count != MAX_ROOM_MEMBERS:
        return False
    if len(submitted_user_ids_in_round) < MAX_ROOM_MEMBERS:
        return False
    return bag_count >= 1
