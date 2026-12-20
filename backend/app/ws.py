"""In-memory WebSocket connection manager for real-time room updates."""

from collections import defaultdict
import logging
from uuid import UUID
from fastapi import WebSocket, WebSocketDisconnect

from .service import RoomSnapshot, personalize_snapshot

logger = logging.getLogger(__name__)


class ConnectionManager:
    """Tracks active WebSocket clients per room and broadcasts personalized snapshots."""

    def __init__(self) -> None:
        self._rooms: dict[UUID, list[tuple[WebSocket, int]]] = defaultdict(list)

    async def connect(self, room_id: UUID, websocket: WebSocket, user_id: int) -> None:
        """Register an accepted WebSocket connection for a room member."""
        self._rooms[room_id].append((websocket, user_id))

    def disconnect(self, room_id: UUID, websocket: WebSocket) -> None:
        """Remove a closed WebSocket connection."""
        entries = self._rooms.get(room_id)
        if not entries:
            return
        self._rooms[room_id] = [(ws, uid) for ws, uid in entries if ws is not websocket]
        if not self._rooms[room_id]:
            del self._rooms[room_id]

    async def broadcast_snapshot(self, snapshot: RoomSnapshot) -> None:
        """Send viewer-personalized room state to every active client in the room."""
        entries = list(self._rooms.get(snapshot.id, []))
        stale: list[WebSocket] = []
        for ws, uid in entries:
            try:
                state = personalize_snapshot(snapshot, uid)
                await ws.send_json({"type": "room_state", "room": state.model_dump(mode="json")})
            except (WebSocketDisconnect, RuntimeError, OSError) as exc:
                logger.debug("Dropping disconnected WS client for room %s: %s", snapshot.id, exc)
                stale.append(ws)
        for ws in stale:
            self.disconnect(snapshot.id, ws)
