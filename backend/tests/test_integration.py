"""Integration tests against real PostgreSQL for privacy, round rules, WS, and draw race."""

import base64
from concurrent.futures import ThreadPoolExecutor
import json
import threading
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.config import Settings
from app.main import create_app


def _dev_login(client: TestClient, dev_key: str) -> tuple[str, dict]:
    resp = client.post("/api/auth/dev", json={"dev_key": dev_key})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    return data["access_token"], {"Authorization": f"Bearer {data['access_token']}"}


def test_full_two_round_lifecycle_privacy_and_duplicates(client: TestClient) -> None:
    _t1, h1 = _dev_login(client, "partner1")
    t2, h2 = _dev_login(client, "partner2")

    # Partner 1 creates a room
    create_resp = client.post("/api/rooms", headers=h1)
    assert create_resp.status_code == 201
    room = create_resp.json()
    room_id = room["id"]
    invite_code = room["invite_code"]
    assert room["bag_count"] == 0
    assert room["round_number"] == 1
    assert room["can_draw"] is False

    # Partner 2 joins by invite code
    join_resp = client.post("/api/rooms/join", json={"invite_code": invite_code}, headers=h2)
    assert join_resp.status_code == 200
    assert join_resp.json()["member_count"] == 2

    # Partner 1 adds a secret movie
    secret_movie = "Секретный Фильм Альфа"
    add1 = client.post(f"/api/rooms/{room_id}/movies", json={"title": secret_movie}, headers=h1)
    assert add1.status_code == 201
    assert add1.json()["bag_count"] == 1
    assert add1.json()["can_draw"] is False
    assert secret_movie not in add1.text

    # Partner 1 cannot add a second movie in the same round
    add1_again = client.post(f"/api/rooms/{room_id}/movies", json={"title": "Второй"}, headers=h1)
    assert add1_again.status_code == 409
    assert add1_again.json()["code"] == "already_added_in_round"

    # Privacy check over REST and WebSocket: Partner 2 cannot see secret_movie title
    p2_get = client.get(f"/api/rooms/{room_id}", headers=h2)
    assert p2_get.status_code == 200
    assert secret_movie not in p2_get.text
    assert p2_get.json()["bag_count"] == 1
    assert p2_get.json()["can_draw"] is False

    with client.websocket_connect(f"/ws/rooms/{room_id}") as ws2:
        ws2.send_json({"type": "auth", "token": t2})
        ws_msg = ws2.receive_json()
        assert ws_msg["type"] == "room_state"
        assert secret_movie not in json.dumps(ws_msg, ensure_ascii=False)
        assert ws_msg["room"]["bag_count"] == 1

    # Partner 2 adds duplicate title (allowed by spec) -> 2 movies in bag -> can_draw=True
    add2 = client.post(f"/api/rooms/{room_id}/movies", json={"title": secret_movie}, headers=h2)
    assert add2.status_code == 201
    assert add2.json()["bag_count"] == 2
    assert add2.json()["can_draw"] is True

    # Draw in round 1 -> 1 movie left, round 2 opened and locked until new 1+1
    draw1 = client.post(f"/api/rooms/{room_id}/draw", headers=h1)
    assert draw1.status_code == 200
    d1 = draw1.json()
    assert d1["bag_count"] == 1
    assert d1["round_number"] == 2
    assert d1["can_draw"] is False
    assert d1["my_added_in_round"] is False
    assert d1["last_draw"]["round_number"] == 1
    assert d1["last_draw"]["title"] == secret_movie

    # Immediate second draw before new 1+1 is rejected
    draw_early = client.post(f"/api/rooms/{room_id}/draw", headers=h2)
    assert draw_early.status_code == 409
    assert draw_early.json()["code"] == "draw_not_ready"

    # Round 2: 1+1 -> bag accumulates to 3 -> draw leaves 2 in bag
    r2_1 = client.post(f"/api/rooms/{room_id}/movies", json={"title": "Интерстеллар"}, headers=h1)
    assert r2_1.status_code == 201
    assert r2_1.json()["bag_count"] == 2
    assert r2_1.json()["can_draw"] is False

    r2_2 = client.post(f"/api/rooms/{room_id}/movies", json={"title": "Начало"}, headers=h2)
    assert r2_2.status_code == 201
    assert r2_2.json()["bag_count"] == 3
    assert r2_2.json()["can_draw"] is True

    draw2 = client.post(f"/api/rooms/{room_id}/draw", headers=h2)
    assert draw2.status_code == 200
    assert draw2.json()["bag_count"] == 2
    assert draw2.json()["round_number"] == 3
    assert draw2.json()["last_draw"]["round_number"] == 2

    # Returning user room listing preserves room and remaining bag count
    rooms_list = client.get("/api/rooms", headers=h1)
    assert rooms_list.status_code == 200
    assert len(rooms_list.json()) == 1
    assert rooms_list.json()[0]["id"] == room_id
    assert rooms_list.json()[0]["bag_count"] == 2


def test_third_user_blocked_and_realtime_ws_broadcast(client: TestClient) -> None:
    t1, h1 = _dev_login(client, "partner1")
    _t2, h2 = _dev_login(client, "partner2")
    t3, h3 = _dev_login(client, "guest3")

    room = client.post("/api/rooms", headers=h1).json()
    room_id = room["id"]
    invite_code = room["invite_code"]

    assert client.post("/api/rooms/join", json={"invite_code": invite_code}, headers=h2).status_code == 200

    # Existing member rejoining a full room is idempotent (FR-002 -> 200, not 409)
    rejoin = client.post("/api/rooms/join", json={"invite_code": invite_code}, headers=h1)
    assert rejoin.status_code == 200
    assert rejoin.json()["id"] == room_id
    assert rejoin.json()["member_count"] == 2

    # Guest 3 cannot join a 2-person room
    g3_join = client.post("/api/rooms/join", json={"invite_code": invite_code}, headers=h3)
    assert g3_join.status_code == 409
    assert g3_join.json()["code"] == "room_full"
    assert "В комнате уже два участника" in g3_join.json()["detail"]

    # Guest 3 cannot read room or connect to WS
    assert client.get(f"/api/rooms/{room_id}", headers=h3).status_code == 403
    try:
        with client.websocket_connect(f"/ws/rooms/{room_id}") as ws3:
            ws3.send_json({"type": "auth", "token": t3})
            ws3.receive_json()
        assert False, "Non-member WebSocket connection must be rejected"
    except WebSocketDisconnect as exc:
        assert exc.code == 1008

    # Partner 1 receives WS update when Partner 2 adds a movie without leaking title
    with client.websocket_connect(f"/ws/rooms/{room_id}") as ws1:
        ws1.send_json({"type": "auth", "token": t1})
        initial = ws1.receive_json()
        assert initial["room"]["bag_count"] == 0

        client.post(f"/api/rooms/{room_id}/movies", json={"title": "Скрытый Хит"}, headers=h2)
        updated = ws1.receive_json()
        assert updated["type"] == "room_state"
        assert updated["room"]["bag_count"] == 1
        assert "Скрытый Хит" not in json.dumps(updated, ensure_ascii=False)


def test_concurrent_draw_race_allows_only_one_winner(client: TestClient) -> None:
    _t1, h1 = _dev_login(client, "partner1")
    _t2, h2 = _dev_login(client, "partner2")

    room = client.post("/api/rooms", headers=h1).json()
    room_id = room["id"]
    client.post("/api/rooms/join", json={"invite_code": room["invite_code"]}, headers=h2)
    client.post(f"/api/rooms/{room_id}/movies", json={"title": "Фильм 1"}, headers=h1)
    client.post(f"/api/rooms/{room_id}/movies", json={"title": "Фильм 2"}, headers=h2)

    barrier = threading.Barrier(2)

    def fire_draw(headers: dict) -> int:
        barrier.wait(timeout=5)
        return client.post(f"/api/rooms/{room_id}/draw", headers=headers).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(fire_draw, h1)
        f2 = pool.submit(fire_draw, h2)
        statuses = sorted([f1.result(), f2.result()])

    assert statuses == [200, 409]
    state = client.get(f"/api/rooms/{room_id}", headers=h1).json()
    assert state["bag_count"] == 1
    assert state["round_number"] == 2


def test_security_idor_forged_token_ws_auth_and_sqli(
    client: TestClient,
    test_settings: Settings,
) -> None:
    _t1, h1 = _dev_login(client, "partner1")
    _t2, h2 = _dev_login(client, "partner2")
    t3, h3 = _dev_login(client, "guest3")

    me1 = client.get("/api/auth/me", headers=h1).json()
    room = client.post("/api/rooms", headers=h1).json()
    room_id = room["id"]
    client.post("/api/rooms/join", json={"invite_code": room["invite_code"]}, headers=h2)

    # 1. Unauthenticated request is rejected with 401
    no_auth = client.get(f"/api/rooms/{room_id}")
    assert no_auth.status_code == 401
    assert no_auth.json()["code"] == "missing_bearer"

    # 2. Non-member IDOR checks across GET, POST movies, and POST draw -> all 403
    assert client.get(f"/api/rooms/{room_id}", headers=h3).status_code == 403
    add_idor = client.post(f"/api/rooms/{room_id}/movies", json={"title": "Чужой"}, headers=h3)
    assert add_idor.status_code == 403
    assert add_idor.json()["code"] == "not_room_member"
    draw_idor = client.post(f"/api/rooms/{room_id}/draw", headers=h3)
    assert draw_idor.status_code == 403
    assert draw_idor.json()["code"] == "not_room_member"

    # 3. Tampering with Bearer payload uid without valid HMAC -> 401
    body_b64, sig_b64 = t3.split(".", 1)
    pad = "=" * (-len(body_b64) % 4)
    payload = json.loads(base64.urlsafe_b64decode(body_b64 + pad).decode("utf-8"))
    payload["uid"] = me1["id"]
    forged_body = (
        base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
        .rstrip(b"=")
        .decode("ascii")
    )
    forged_headers = {"Authorization": f"Bearer {forged_body}.{sig_b64}"}
    forged_resp = client.get(f"/api/rooms/{room_id}", headers=forged_headers)
    assert forged_resp.status_code == 401
    assert forged_resp.json()["code"] == "invalid_token"

    # 3b. Non-ASCII token in WS auth frame is cleanly rejected with 1008 (not 500)
    try:
        with client.websocket_connect(f"/ws/rooms/{room_id}") as ws_non_ascii:
            ws_non_ascii.send_json({"type": "auth", "token": "é.é"})
            ws_non_ascii.receive_json()
        assert False, "Non-ASCII WS token must be rejected"
    except WebSocketDisconnect as exc:
        assert exc.code == 1008

    # 4. WebSocket rejects malformed first auth message with 1008
    try:
        with client.websocket_connect(f"/ws/rooms/{room_id}") as ws_bad:
            ws_bad.send_json({"type": "hello"})
            ws_bad.receive_json()
        assert False, "Malformed WS auth frame must be rejected"
    except WebSocketDisconnect as exc:
        assert exc.code == 1008

    # 5. SQL injection payload in movie title is stored as literal text; tables stay intact
    sqli_payload = "'; DROP TABLE movies; --"
    assert client.post(f"/api/rooms/{room_id}/movies", json={"title": sqli_payload}, headers=h1).status_code == 201
    assert client.post(f"/api/rooms/{room_id}/movies", json={"title": sqli_payload}, headers=h2).status_code == 201
    drawn = client.post(f"/api/rooms/{room_id}/draw", headers=h1)
    assert drawn.status_code == 200
    assert drawn.json()["last_draw"]["title"] == sqli_payload
    assert drawn.json()["bag_count"] == 1

    # 6. Production mode (dev_auth=False) blocks /api/auth/dev with 403
    prod_settings = Settings(
        _env_file=None,
        database_url=test_settings.database_url,
        test_database_url=test_settings.test_database_url,
        app_secret="prod-random-secret-key-9f4e2a7c8b1d6035",
        telegram_bot_token=test_settings.telegram_bot_token,
        telegram_bot_username=test_settings.telegram_bot_username,
        dev_auth=False,
    )
    with TestClient(create_app(prod_settings)) as prod_client:
        dev_blocked = prod_client.post("/api/auth/dev", json={"dev_key": "partner1"})
        assert dev_blocked.status_code == 403
        assert dev_blocked.json()["code"] == "dev_auth_disabled"


def test_km4_guest_events_and_feedback(client: TestClient) -> None:
    # 1. Anonymous guest login returns negative ID and working Bearer token
    guest_resp = client.post(
        "/api/auth/guest",
        json={"session_id": "11111111-2222-3333-4444-555555555555"},
    )
    assert guest_resp.status_code == 200, guest_resp.text
    guest_data = guest_resp.json()
    assert guest_data["user"]["telegram_user_id"] < 0
    me_resp = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {guest_data['access_token']}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["id"] == guest_data["user"]["id"]

    # 2. Product analytics events accept known funnel events and reject unknown ones
    ev_ok = client.post(
        "/api/events",
        json={
            "event_name": "sack_created",
            "session_id": "11111111-2222-3333-4444-555555555555",
            "utm_source": "test",
        },
    )
    assert ev_ok.status_code == 201
    ev_bad = client.post(
        "/api/events",
        json={"event_name": "unknown_event"},
    )
    assert ev_bad.status_code == 422

    # 3. Feedback enforces explicit consent and non-empty message
    fb_no_consent = client.post(
        "/api/feedback",
        json={"message": "Непонятна кнопка", "consent_accepted": False},
    )
    assert fb_no_consent.status_code == 400
    assert fb_no_consent.json()["code"] == "consent_required"

    fb_empty = client.post(
        "/api/feedback",
        json={"message": "   ", "consent_accepted": True},
    )
    assert fb_empty.status_code == 400
    assert fb_empty.json()["code"] == "empty_feedback"

    fb_ok = client.post(
        "/api/feedback",
        json={
            "message": "Удобно, всё быстро",
            "session_id": "11111111-2222-3333-4444-555555555555",
            "consent_accepted": True,
        },
    )
    assert fb_ok.status_code == 201
