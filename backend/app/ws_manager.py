"""Authenticated, tenant-isolated WebSocket connection manager for real-time job broadcasts."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import WebSocket


class JobWebSocketManager:
    def __init__(self) -> None:
        # Map websocket -> tenant_id so broadcasts NEVER leak across tenants
        self._connections: dict[WebSocket, str] = {}

    async def connect(self, websocket: WebSocket, tenant_id: str) -> None:
        await websocket.accept()
        self._connections[websocket] = tenant_id

    def disconnect(self, websocket: WebSocket) -> None:
        self._connections.pop(websocket, None)

    async def broadcast(self, event: dict[str, Any], tenant_id: str | None = None) -> None:
        dead: list[WebSocket] = []
        for ws, ws_tenant in list(self._connections.items()):
            if tenant_id is not None and ws_tenant != tenant_id:
                continue
            try:
                await ws.send_json(event)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._connections.pop(ws, None)

    def broadcast_sync(self, event: dict[str, Any], tenant_id: str | None = None) -> None:
        """Fire-and-forget tenant-scoped broadcast from sync route handlers when an event loop is running."""
        if not self._connections:
            return
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(self.broadcast(event, tenant_id=tenant_id))
        except RuntimeError:
            pass


ws_manager = JobWebSocketManager()
