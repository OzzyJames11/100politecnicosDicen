import asyncio
import logging

from fastapi import WebSocket
from pymongo.errors import PyMongoError

from . import games

logger = logging.getLogger("uvicorn.error")
SAVE_RETRY_S = 2


class Hub:
    """Un host (presentador) emite; N viewers (tableros) reciben. Conserva y persiste el último estado."""

    def __init__(self) -> None:
        self._viewers: set[WebSocket] = set()
        self._host: WebSocket | None = None
        self.state: dict | None = None
        self._unsaved = asyncio.Event()

    async def restore(self) -> None:
        self.state = await games.load_latest()

    async def flush(self) -> None:
        """Guarda el último estado si hay cambios pendientes."""
        if self.state is None or not self._unsaved.is_set():
            return
        self._unsaved.clear()
        try:
            await games.save(self.state)
        except PyMongoError:
            self._unsaved.set()
            logger.exception("No se pudo guardar la partida")

    async def run_saver(self) -> None:
        """Guarda en segundo plano para que Mongo nunca retrase el juego."""
        while True:
            await self._unsaved.wait()
            await self.flush()
            if self._unsaved.is_set():
                await asyncio.sleep(SAVE_RETRY_S)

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
            self._unsaved.set()
        viewers = list(self._viewers)
        results = await asyncio.gather(
            *(v.send_json(message) for v in viewers), return_exceptions=True
        )
        for viewer, result in zip(viewers, results):
            if isinstance(result, Exception):
                self._viewers.discard(viewer)


hub = Hub()
