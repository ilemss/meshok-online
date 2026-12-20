"""Transactional room, round, and random draw service layer."""

from dataclasses import dataclass
from datetime import datetime
import secrets
from uuid import UUID, uuid4
import psycopg
from psycopg.errors import UniqueViolation

from .domain import (
    MAX_ROOM_MEMBERS,
    AppError,
    can_draw_round,
    generate_invite_code,
    normalize_invite_code,
    normalize_movie_title,
)
from .schemas import (
    LastDrawOut,
    MemberStateOut,
    RoomStateOut,
    RoomSummaryOut,
    UserOut,
)


@dataclass(frozen=True)
class RoomSnapshot:
    """Internal room snapshot prior to viewer-specific personalization."""

    id: UUID
    invite_code: str
    bag_count: int
    round_number: int
    round_status: str
    submitted_user_ids: set[int]
    members: list[tuple[int, str, str]]
    last_draw: LastDrawOut | None


def upsert_user(
    conn: psycopg.Connection,
    telegram_user_id: int,
    display_name: str,
    username: str | None,
) -> UserOut:
    """Create or update a user by Telegram ID."""
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO users (telegram_user_id, display_name, username)
            VALUES (%s, %s, %s)
            ON CONFLICT (telegram_user_id)
            DO UPDATE SET display_name = EXCLUDED.display_name,
                          username = EXCLUDED.username
            RETURNING id, telegram_user_id, display_name, username
            """,
            (telegram_user_id, display_name, username),
        )
        row = cur.fetchone()
    conn.commit()
    return UserOut(**row)


def get_user_by_id(conn: psycopg.Connection, user_id: int) -> UserOut:
    """Load an existing user or raise 401."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, telegram_user_id, display_name, username FROM users WHERE id = %s",
            (user_id,),
        )
        row = cur.fetchone()
    if row is None:
        raise AppError(401, "user_not_found", "Пользователь не найден.")
    return UserOut(**row)


def _fetch_room_snapshot(conn: psycopg.Connection, room_id: UUID) -> RoomSnapshot:
    """Load room state without exposing any in-bag movie titles."""
    with conn.cursor() as cur:
        cur.execute("SELECT id, invite_code FROM rooms WHERE id = %s", (room_id,))
        room = cur.fetchone()
        if room is None:
            raise AppError(404, "room_not_found", "Комната не найдена.")

        cur.execute(
            """
            SELECT rm.user_id, u.display_name, rm.role
            FROM room_members rm
            JOIN users u ON u.id = rm.user_id
            WHERE rm.room_id = %s
            ORDER BY rm.joined_at ASC
            """,
            (room_id,),
        )
        member_rows = cur.fetchall()
        members = [(int(r["user_id"]), str(r["display_name"]), str(r["role"])) for r in member_rows]

        cur.execute(
            """
            SELECT id, round_number, status
            FROM rounds
            WHERE room_id = %s
            ORDER BY round_number DESC
            LIMIT 1
            """,
            (room_id,),
        )
        round_row = cur.fetchone()
        if round_row is None:
            raise AppError(500, "round_missing", "В комнате отсутствует активный раунд.")

        cur.execute(
            "SELECT added_by_user_id FROM movies WHERE round_id = %s",
            (round_row["id"],),
        )
        submitted_ids = {int(r["added_by_user_id"]) for r in cur.fetchall()}

        cur.execute(
            "SELECT COUNT(*) AS cnt FROM movies WHERE room_id = %s AND in_bag = TRUE",
            (room_id,),
        )
        bag_count = int(cur.fetchone()["cnt"])

        cur.execute(
            """
            SELECT r.round_number, m.title, r.drawn_at, u.display_name AS drawn_by_name
            FROM rounds r
            JOIN movies m ON m.id = r.drawn_movie_id
            JOIN users u ON u.id = r.drawn_by_user_id
            WHERE r.room_id = %s AND r.status = 'drawn'
            ORDER BY r.round_number DESC
            LIMIT 1
            """,
            (room_id,),
        )
        draw_row = cur.fetchone()
        last_draw = LastDrawOut(**draw_row) if draw_row is not None else None

    return RoomSnapshot(
        id=room["id"],
        invite_code=room["invite_code"],
        bag_count=bag_count,
        round_number=int(round_row["round_number"]),
        round_status=str(round_row["status"]),
        submitted_user_ids=submitted_ids,
        members=members,
        last_draw=last_draw,
    )


def personalize_snapshot(snapshot: RoomSnapshot, viewer_user_id: int) -> RoomStateOut:
    """Convert an internal snapshot into a viewer-specific RoomStateOut."""
    member_ids = {uid for uid, _, _ in snapshot.members}
    if viewer_user_id not in member_ids:
        raise AppError(403, "not_room_member", "У вас нет доступа к этой комнате.")

    member_states = [
        MemberStateOut(
            user_id=uid,
            display_name=name,
            role=role,  # type: ignore[arg-type]
            has_added_in_round=uid in snapshot.submitted_user_ids,
            is_me=(uid == viewer_user_id),
        )
        for uid, name, role in snapshot.members
    ]
    can_draw = can_draw_round(
        member_count=len(snapshot.members),
        submitted_user_ids_in_round=snapshot.submitted_user_ids,
        bag_count=snapshot.bag_count,
        round_status=snapshot.round_status,
    )
    return RoomStateOut(
        id=snapshot.id,
        invite_code=snapshot.invite_code,
        bag_count=snapshot.bag_count,
        round_number=snapshot.round_number,
        round_status=snapshot.round_status,  # type: ignore[arg-type]
        member_count=len(snapshot.members),
        my_added_in_round=viewer_user_id in snapshot.submitted_user_ids,
        can_draw=can_draw,
        members=member_states,
        last_draw=snapshot.last_draw,
    )


def list_user_rooms(conn: psycopg.Connection, user_id: int) -> list[RoomSummaryOut]:
    """List rooms user participates in, ordered by most recently opened."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT rm.room_id, rm.last_seen_at
            FROM room_members rm
            WHERE rm.user_id = %s
            ORDER BY rm.last_seen_at DESC, rm.joined_at DESC
            """,
            (user_id,),
        )
        rows = cur.fetchall()

    summaries: list[RoomSummaryOut] = []
    for row in rows:
        snap = _fetch_room_snapshot(conn, row["room_id"])
        can_draw = can_draw_round(
            member_count=len(snap.members),
            submitted_user_ids_in_round=snap.submitted_user_ids,
            bag_count=snap.bag_count,
            round_status=snap.round_status,
        )
        summaries.append(
            RoomSummaryOut(
                id=snap.id,
                invite_code=snap.invite_code,
                bag_count=snap.bag_count,
                round_number=snap.round_number,
                member_count=len(snap.members),
                partner_names=[name for uid, name, _ in snap.members if uid != user_id],
                can_draw=can_draw,
                last_seen_at=row["last_seen_at"],
            )
        )
    return summaries


def create_room(conn: psycopg.Connection, user_id: int) -> tuple[RoomSnapshot, RoomStateOut]:
    """Create a new room with initial collecting round and add creator."""
    room_id = uuid4()
    for _ in range(5):
        invite_code = generate_invite_code()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO rooms (id, invite_code, created_by_user_id)
                    VALUES (%s, %s, %s)
                    """,
                    (room_id, invite_code, user_id),
                )
                cur.execute(
                    """
                    INSERT INTO room_members (room_id, user_id, role)
                    VALUES (%s, %s, 'creator')
                    """,
                    (room_id, user_id),
                )
                cur.execute(
                    """
                    INSERT INTO rounds (room_id, round_number, status)
                    VALUES (%s, 1, 'collecting')
                    """,
                    (room_id,),
                )
            snapshot = _fetch_room_snapshot(conn, room_id)
            conn.commit()
            return snapshot, personalize_snapshot(snapshot, user_id)
        except UniqueViolation:
            conn.rollback()
    raise AppError(500, "invite_generation_failed", "Не удалось создать код комнаты.")


def join_room_by_code(
    conn: psycopg.Connection,
    user_id: int,
    raw_invite_code: str,
) -> tuple[RoomSnapshot, RoomStateOut]:
    """Join an existing room by invite code if fewer than 2 users belong to it."""
    invite_code = normalize_invite_code(raw_invite_code)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id FROM rooms WHERE invite_code = %s FOR UPDATE",
            (invite_code,),
        )
        room = cur.fetchone()
        if room is None:
            raise AppError(404, "room_not_found", "Мешок с таким кодом не найден.")
        room_id: UUID = room["id"]

        cur.execute(
            "SELECT user_id FROM room_members WHERE room_id = %s",
            (room_id,),
        )
        member_ids = {int(r["user_id"]) for r in cur.fetchall()}

        if user_id in member_ids:
            cur.execute(
                "UPDATE room_members SET last_seen_at = NOW() WHERE room_id = %s AND user_id = %s",
                (room_id, user_id),
            )
        elif len(member_ids) >= MAX_ROOM_MEMBERS:
            conn.rollback()
            raise AppError(
                409,
                "room_full",
                (
                    "В комнате уже два участника. Если это ваш мешок — откройте его "
                    "с того же аккаунта Telegram. Если это не ваш мешок — создайте свой."
                ),
            )
        else:
            cur.execute(
                """
                INSERT INTO room_members (room_id, user_id, role)
                VALUES (%s, %s, 'partner')
                """,
                (room_id, user_id),
            )
    snapshot = _fetch_room_snapshot(conn, room_id)
    conn.commit()
    return snapshot, personalize_snapshot(snapshot, user_id)


def get_room_state(
    conn: psycopg.Connection,
    room_id: UUID,
    user_id: int,
    *,
    touch_seen: bool = True,
) -> RoomStateOut:
    """Return personalized room state for a member."""
    if touch_seen:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE room_members SET last_seen_at = NOW() WHERE room_id = %s AND user_id = %s",
                (room_id, user_id),
            )
        conn.commit()
    snapshot = _fetch_room_snapshot(conn, room_id)
    return personalize_snapshot(snapshot, user_id)


def add_movie(
    conn: psycopg.Connection,
    room_id: UUID,
    user_id: int,
    raw_title: str,
) -> tuple[RoomSnapshot, RoomStateOut]:
    """Add strictly one hidden movie per user for the current collecting round."""
    title = normalize_movie_title(raw_title)
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM rooms WHERE id = %s FOR UPDATE", (room_id,))
            if cur.fetchone() is None:
                raise AppError(404, "room_not_found", "Комната не найдена.")

            cur.execute(
                "SELECT 1 FROM room_members WHERE room_id = %s AND user_id = %s",
                (room_id, user_id),
            )
            if cur.fetchone() is None:
                raise AppError(403, "not_room_member", "Вы не участник этого мешка.")

            cur.execute(
                """
                SELECT id, status
                FROM rounds
                WHERE room_id = %s
                ORDER BY round_number DESC
                LIMIT 1
                FOR UPDATE
                """,
                (room_id,),
            )
            round_row = cur.fetchone()
            if round_row is None or round_row["status"] != "collecting":
                raise AppError(409, "round_not_collecting", "Раунд сейчас не принимает фильмы.")

            cur.execute(
                "SELECT 1 FROM movies WHERE round_id = %s AND added_by_user_id = %s",
                (round_row["id"], user_id),
            )
            if cur.fetchone() is not None:
                raise AppError(
                    409,
                    "already_added_in_round",
                    "Вы уже добавили фильм в этом раунде.",
                )

            cur.execute(
                """
                INSERT INTO movies (room_id, round_id, added_by_user_id, title, in_bag)
                VALUES (%s, %s, %s, %s, TRUE)
                """,
                (room_id, round_row["id"], user_id, title),
            )
            cur.execute(
                "UPDATE room_members SET last_seen_at = NOW() WHERE room_id = %s AND user_id = %s",
                (room_id, user_id),
            )
        snapshot = _fetch_room_snapshot(conn, room_id)
        conn.commit()
    except UniqueViolation as exc:
        conn.rollback()
        raise AppError(
            409,
            "already_added_in_round",
            "Вы уже добавили фильм в этом раунде.",
        ) from exc

    return snapshot, personalize_snapshot(snapshot, user_id)


def draw_movie(
    conn: psycopg.Connection,
    room_id: UUID,
    user_id: int,
) -> tuple[RoomSnapshot, RoomStateOut]:
    """Atomically draw one random movie from the bag and open the next collecting round."""
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM rooms WHERE id = %s FOR UPDATE", (room_id,))
        if cur.fetchone() is None:
            raise AppError(404, "room_not_found", "Комната не найдена.")

        cur.execute("SELECT user_id FROM room_members WHERE room_id = %s", (room_id,))
        member_ids = {int(r["user_id"]) for r in cur.fetchall()}
        if user_id not in member_ids:
            raise AppError(403, "not_room_member", "Вы не участник этого мешка.")

        cur.execute(
            """
            SELECT id, round_number, status
            FROM rounds
            WHERE room_id = %s
            ORDER BY round_number DESC
            LIMIT 1
            FOR UPDATE
            """,
            (room_id,),
        )
        round_row = cur.fetchone()
        if round_row is None:
            raise AppError(500, "round_missing", "Активный раунд не найден.")

        cur.execute(
            "SELECT added_by_user_id FROM movies WHERE round_id = %s",
            (round_row["id"],),
        )
        submitted_ids = {int(r["added_by_user_id"]) for r in cur.fetchall()}

        cur.execute(
            "SELECT id FROM movies WHERE room_id = %s AND in_bag = TRUE ORDER BY id ASC",
            (room_id,),
        )
        bag_ids = [int(r["id"]) for r in cur.fetchall()]

        if not can_draw_round(
            member_count=len(member_ids),
            submitted_user_ids_in_round=submitted_ids,
            bag_count=len(bag_ids),
            round_status=str(round_row["status"]),
        ):
            conn.rollback()
            raise AppError(
                409,
                "draw_not_ready",
                "Для розыгрыша оба партнёра должны добавить по 1 фильму в этом раунде.",
            )

        chosen_movie_id = secrets.choice(bag_ids)
        cur.execute("UPDATE movies SET in_bag = FALSE WHERE id = %s", (chosen_movie_id,))
        cur.execute(
            """
            UPDATE rounds
            SET status = 'drawn',
                drawn_movie_id = %s,
                drawn_by_user_id = %s,
                drawn_at = NOW()
            WHERE id = %s
            """,
            (chosen_movie_id, user_id, round_row["id"]),
        )
        cur.execute(
            """
            INSERT INTO rounds (room_id, round_number, status)
            VALUES (%s, %s, 'collecting')
            """,
            (room_id, int(round_row["round_number"]) + 1),
        )
        cur.execute(
            "UPDATE room_members SET last_seen_at = NOW() WHERE room_id = %s AND user_id = %s",
            (room_id, user_id),
        )
    snapshot = _fetch_room_snapshot(conn, room_id)
    conn.commit()
    return snapshot, personalize_snapshot(snapshot, user_id)
