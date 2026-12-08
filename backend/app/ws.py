import asyncio
from collections import defaultdict
from fastapi import WebSocket


class ConnectionManager:
    """Manages active WebSocket connections keyed by user_id."""

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def connect(self, user_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections[user_id].add(websocket)

    async def disconnect(self, user_id: str, websocket: WebSocket) -> None:
        async with self._lock:
            sockets = self._connections.get(user_id)
            if sockets is not None:
                sockets.discard(websocket)
                if not sockets:
                    self._connections.pop(user_id, None)

    def is_online(self, user_id: str) -> bool:
        return bool(self._connections.get(user_id))

    def online_user_ids(self) -> set[str]:
        return {uid for uid, sockets in self._connections.items() if sockets}

    async def send_to_user(self, user_id: str, event: str, payload: dict) -> None:
        sockets = list(self._connections.get(user_id, set()))
        if not sockets:
            return
        message = {"event": event, "payload": payload}
        stale: list[WebSocket] = []
        for ws in sockets:
            try:
                await ws.send_json(message)
            except Exception:
                stale.append(ws)
        if stale:
            async with self._lock:
                user_sockets = self._connections.get(user_id)
                if user_sockets:
                    for ws in stale:
                        user_sockets.discard(ws)

    async def broadcast_to_users(self, user_ids: list[str] | set[str], event: str, payload: dict) -> None:
        for uid in set(user_ids):
            await self.send_to_user(uid, event, payload)


ws_manager = ConnectionManager()
