"""Pydantic request and response models for the API."""

from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, Field


class AuthConfigOut(BaseModel):
    """Public auth configuration returned to frontend."""

    dev_auth: bool
    bot_username: str


class DevLoginIn(BaseModel):
    """Request payload for local DEV profile login."""

    dev_key: Literal["partner1", "partner2", "guest3"]


class TelegramLoginIn(BaseModel):
    """Request payload for Telegram WebApp initData login."""

    init_data: str = Field(..., min_length=1)


class GuestLoginIn(BaseModel):
    """Request payload for anonymous web-session login."""

    session_id: str | None = Field(default=None, max_length=64)
    display_name: str | None = Field(default=None, max_length=40)


class UserOut(BaseModel):
    """Authenticated user details."""

    id: int
    telegram_user_id: int
    display_name: str
    username: str | None = None


class AuthSessionOut(BaseModel):
    """Session response with Bearer token and user info."""

    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserOut


class JoinRoomIn(BaseModel):
    """Request payload to join a room by invite code."""

    invite_code: str = Field(..., min_length=1, max_length=32)


class AddMovieIn(BaseModel):
    """Request payload to add a movie to the current round."""

    title: str


class MemberStateOut(BaseModel):
    """Room participant state without revealing private movie titles."""

    user_id: int
    display_name: str
    role: Literal["creator", "partner"]
    has_added_in_round: bool
    is_me: bool


class LastDrawOut(BaseModel):
    """Most recent completed draw in the room."""

    round_number: int
    title: str
    drawn_at: datetime
    drawn_by_name: str


class RoomStateOut(BaseModel):
    """Full room state safe to expose to a room member."""

    id: UUID
    invite_code: str
    bag_count: int
    round_number: int
    round_status: Literal["collecting", "drawn"]
    member_count: int
    my_added_in_round: bool
    can_draw: bool
    members: list[MemberStateOut]
    last_draw: LastDrawOut | None = None


class RoomSummaryOut(BaseModel):
    """Compact summary for returning user's room list and switcher."""

    id: UUID
    invite_code: str
    bag_count: int
    round_number: int
    member_count: int
    partner_names: list[str]
    can_draw: bool
    last_seen_at: datetime


class EventIn(BaseModel):
    """Anonymous product analytics event."""

    event_name: Literal[
        "landing_view",
        "sack_created",
        "sack_joined",
        "movie_added",
        "draw_completed",
        "feedback_sent",
    ]
    session_id: str | None = Field(default=None, max_length=64)
    utm_source: str | None = Field(default=None, max_length=64)


class FeedbackIn(BaseModel):
    """Anonymous user feedback payload."""

    message: str = Field(..., min_length=1, max_length=1000)
    session_id: str | None = Field(default=None, max_length=64)
    consent_accepted: bool = Field(...)
