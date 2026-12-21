"""FastAPI entry point exposing REST endpoints and WebSocket room hub."""

import asyncio
from contextlib import asynccontextmanager
import hashlib
import json
from uuid import UUID, uuid4
from fastapi import Depends, FastAPI, Header, Request, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .auth import (
    DEV_PROFILES,
    TokenPayload,
    create_access_token,
    decode_access_token,
    verify_telegram_init_data,
)
from .config import Settings, get_settings
from .db import ensure_schema, get_conn
from .domain import AppError
from .schemas import (
    AddMovieIn,
    AuthConfigOut,
    AuthSessionOut,
    DevLoginIn,
    EventIn,
    FeedbackIn,
    GuestLoginIn,
    JoinRoomIn,
    RoomStateOut,
    RoomSummaryOut,
    TelegramLoginIn,
    UserOut,
)
from .service import (
    add_movie,
    create_room,
    draw_movie,
    get_room_state,
    get_user_by_id,
    join_room_by_code,
    list_user_rooms,
    upsert_user,
)
from .ws import ConnectionManager


def create_app(custom_settings: Settings | None = None) -> FastAPI:
    """Create and configure a FastAPI application instance."""
    settings = custom_settings or get_settings()
    ws_manager = ConnectionManager()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        settings.validate_runtime_security()
        ensure_schema(settings.database_url)
        yield

    application = FastAPI(title="Meshok Online API", version="1.0.0", lifespan=lifespan)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.exception_handler(AppError)
    async def app_error_handler(_request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"code": exc.code, "detail": exc.message},
        )

    def current_token(authorization: str | None = Header(default=None)) -> TokenPayload:
        if not authorization or not authorization.startswith("Bearer "):
            raise AppError(401, "missing_bearer", "Требуется авторизация.")
        raw_token = authorization.removeprefix("Bearer ").strip()
        return decode_access_token(raw_token, settings.app_secret)

    @application.api_route("/api/health", methods=["GET", "HEAD"])
    def health() -> dict[str, str]:
        with get_conn(settings.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
        return {"status": "ok"}

    @application.get("/api/auth/config", response_model=AuthConfigOut)
    def auth_config() -> AuthConfigOut:
        return AuthConfigOut(
            dev_auth=settings.dev_auth,
            bot_username=settings.telegram_bot_username,
        )

    @application.post("/api/auth/dev", response_model=AuthSessionOut)
    def auth_dev(payload: DevLoginIn) -> AuthSessionOut:
        if not settings.dev_auth:
            raise AppError(403, "dev_auth_disabled", "DEV-вход отключён.")
        tg_id, display_name, username = DEV_PROFILES[payload.dev_key]
        with get_conn(settings.database_url) as conn:
            user = upsert_user(conn, tg_id, display_name, username)
        token = create_access_token(user.id, user.telegram_user_id, settings.app_secret)
        return AuthSessionOut(access_token=token, user=user)

    @application.post("/api/auth/telegram", response_model=AuthSessionOut)
    def auth_telegram(payload: TelegramLoginIn) -> AuthSessionOut:
        tg_user = verify_telegram_init_data(payload.init_data, settings.telegram_bot_token)
        with get_conn(settings.database_url) as conn:
            user = upsert_user(conn, tg_user.telegram_user_id, tg_user.display_name, tg_user.username)
        token = create_access_token(user.id, user.telegram_user_id, settings.app_secret)
        return AuthSessionOut(access_token=token, user=user)

    @application.post("/api/auth/guest", response_model=AuthSessionOut)
    def auth_guest(payload: GuestLoginIn) -> AuthSessionOut:
        raw_sid = (payload.session_id or "").strip() or str(uuid4())
        digest = hashlib.sha256(raw_sid.encode("utf-8")).digest()
        # Use a negative 63-bit integer so anonymous web sessions never collide with Telegram IDs.
        guest_tg_id = -(int.from_bytes(digest[:8], "big") & 0x7FFFFFFFFFFFFFFF or 1)
        short_tag = raw_sid.replace("-", "")[:4].upper()
        name = (payload.display_name or "").strip() or f"Гость {short_tag}"
        with get_conn(settings.database_url) as conn:
            user = upsert_user(conn, guest_tg_id, name, None)
        token = create_access_token(user.id, user.telegram_user_id, settings.app_secret)
        return AuthSessionOut(access_token=token, user=user)

    @application.get("/api/auth/me", response_model=UserOut)
    def auth_me(token: TokenPayload = Depends(current_token)) -> UserOut:
        with get_conn(settings.database_url) as conn:
            return get_user_by_id(conn, token.user_id)

    @application.post("/api/events", status_code=201)
    def post_event(payload: EventIn) -> dict[str, str]:
        with get_conn(settings.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO events (event_name, session_id, utm_source) VALUES (%s, %s, %s)",
                    (payload.event_name, payload.session_id, payload.utm_source),
                )
        return {"status": "ok"}

    @application.post("/api/feedback", status_code=201)
    def post_feedback(payload: FeedbackIn) -> dict[str, str]:
        if not payload.consent_accepted:
            raise AppError(400, "consent_required", "Подтвердите согласие на обработку обращения.")
        message = payload.message.strip()
        if not message:
            raise AppError(400, "empty_feedback", "Введите текст отзыва.")
        with get_conn(settings.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO feedback (message, session_id, consent_accepted) VALUES (%s, %s, %s)",
                    (message, payload.session_id, payload.consent_accepted),
                )
        return {"status": "ok"}

    @application.get("/api/rooms", response_model=list[RoomSummaryOut])
    def get_rooms(token: TokenPayload = Depends(current_token)) -> list[RoomSummaryOut]:
        with get_conn(settings.database_url) as conn:
            return list_user_rooms(conn, token.user_id)

    @application.post("/api/rooms", response_model=RoomStateOut, status_code=201)
    def post_room(token: TokenPayload = Depends(current_token)) -> RoomStateOut:
        with get_conn(settings.database_url) as conn:
            _snap, state = create_room(conn, token.user_id)
        return state

    @application.post("/api/rooms/join", response_model=RoomStateOut)
    async def post_join_room(
        payload: JoinRoomIn,
        token: TokenPayload = Depends(current_token),
    ) -> RoomStateOut:
        def _join() -> tuple:
            with get_conn(settings.database_url) as conn:
                return join_room_by_code(conn, token.user_id, payload.invite_code)

        snapshot, state = await asyncio.to_thread(_join)
        await ws_manager.broadcast_snapshot(snapshot)
        return state

    @application.get("/api/rooms/{room_id}", response_model=RoomStateOut)
    def get_room(room_id: UUID, token: TokenPayload = Depends(current_token)) -> RoomStateOut:
        with get_conn(settings.database_url) as conn:
            return get_room_state(conn, room_id, token.user_id)

    @application.post("/api/rooms/{room_id}/movies", response_model=RoomStateOut, status_code=201)
    async def post_movie(
        room_id: UUID,
        payload: AddMovieIn,
        token: TokenPayload = Depends(current_token),
    ) -> RoomStateOut:
        def _add() -> tuple:
            with get_conn(settings.database_url) as conn:
                return add_movie(conn, room_id, token.user_id, payload.title)

        snapshot, state = await asyncio.to_thread(_add)
        await ws_manager.broadcast_snapshot(snapshot)
        return state

    @application.post("/api/rooms/{room_id}/draw", response_model=RoomStateOut)
    async def post_draw(
        room_id: UUID,
        token: TokenPayload = Depends(current_token),
    ) -> RoomStateOut:
        def _draw() -> tuple:
            with get_conn(settings.database_url) as conn:
                return draw_movie(conn, room_id, token.user_id)

        snapshot, state = await asyncio.to_thread(_draw)
        await ws_manager.broadcast_snapshot(snapshot)
        return state

    @application.websocket("/ws/rooms/{room_id}")
    async def room_ws(
        websocket: WebSocket,
        room_id: UUID,
    ) -> None:
        await websocket.accept()
        try:
            raw_auth = await asyncio.wait_for(websocket.receive_text(), timeout=5.0)
            auth_msg = json.loads(raw_auth)
            if not isinstance(auth_msg, dict) or auth_msg.get("type") != "auth":
                raise AppError(401, "invalid_ws_auth", "Требуется авторизация WebSocket.")
            raw_token = auth_msg.get("token")
            if not isinstance(raw_token, str):
                raise AppError(401, "invalid_ws_auth", "Требуется токен авторизации.")
            payload = decode_access_token(raw_token, settings.app_secret)

            def _load_initial() -> RoomStateOut:
                with get_conn(settings.database_url) as conn:
                    return get_room_state(conn, room_id, payload.user_id, touch_seen=False)

            initial_state = await asyncio.to_thread(_load_initial)
        except (AppError, asyncio.TimeoutError, json.JSONDecodeError, ValueError):
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        except WebSocketDisconnect:
            return

        await ws_manager.connect(room_id, websocket, payload.user_id)
        try:
            await websocket.send_json(
                {"type": "room_state", "room": initial_state.model_dump(mode="json")}
            )
            while True:
                msg = await websocket.receive_text()
                if msg == "ping":
                    await websocket.send_json({"type": "pong"})
        except WebSocketDisconnect:
            pass
        finally:
            ws_manager.disconnect(room_id, websocket)

    return application


app = create_app()
