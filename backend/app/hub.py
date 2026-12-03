import asyncio

from fastapi import WebSocket


class Hub:
    """Un host (presentador) emite; N viewers (tableros) reciben. Conserva el último estado."""

    def __init__(self) -> None:
        self._viewers: set[WebSocket] = set()
        self._host: WebSocket | None = None
        self.state: dict | None = None

    async def add_viewer(self, ws: WebSocket) -> None:
        self._viewers.add(ws)
        if self.state is not None:
            await ws.send_json({"type": "STATE", "state": self.state})

    def remove_viewer(self, ws: WebSocket) -> None:
        self._viewers.discard(ws)

    async def set_host(self, ws: WebSocket, replaced_code: int) -> None:
        previous, self._host = self._host, ws
        if previous is not None:
            try:
                await previous.close(code=replaced_code)
            except RuntimeError:
                pass

    def release_host(self, ws: WebSocket) -> None:
        if self._host is ws:
            self._host = None

    async def relay(self, message: dict) -> None:
        if message["type"] == "STATE":
            self.state = message.get("state", self.state)
        viewers = list(self._viewers)
        results = await asyncio.gather(
            *(v.send_json(message) for v in viewers), return_exceptions=True
        )
        for viewer, result in zip(viewers, results):
            if isinstance(result, Exception):
                self._viewers.discard(viewer)


hub = Hub()
