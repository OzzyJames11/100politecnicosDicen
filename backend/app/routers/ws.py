import asyncio
import hmac

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from ..config import settings
from ..hub import hub

router = APIRouter()

CLOSE_UNAUTHORIZED = 4401
CLOSE_REPLACED = 4409
AUTH_TIMEOUT_S = 5
RELAYED_TYPES = {"STATE", "EVENT"}


async def _authenticate(ws: WebSocket) -> bool:
    try:
        msg = await asyncio.wait_for(ws.receive_json(), AUTH_TIMEOUT_S)
    except (asyncio.TimeoutError, WebSocketDisconnect, ValueError):
        return False
    if not isinstance(msg, dict) or msg.get("type") != "AUTH":
        return False
    return hmac.compare_digest(str(msg.get("pin", "")).encode(), settings.game_pin.encode())


async def _run_viewer(ws: WebSocket) -> None:
    await hub.add_viewer(ws)
    try:
        while True:
            await ws.receive_text()  # los viewers no emiten comandos
    except WebSocketDisconnect:
        pass
    finally:
        hub.remove_viewer(ws)


async def _run_host(ws: WebSocket) -> None:
    if not await _authenticate(ws):
        await ws.send_json({"type": "AUTH_FAIL"})
        await ws.close(code=CLOSE_UNAUTHORIZED)
        return
    await hub.set_host(ws, CLOSE_REPLACED)
    await ws.send_json({"type": "AUTH_OK", "state": hub.state, "ageMs": hub.age_ms})
    try:
        while True:
            msg = await ws.receive_json()
            if isinstance(msg, dict) and msg.get("type") in RELAYED_TYPES:
                await hub.relay(msg)
    except (WebSocketDisconnect, ValueError):
        pass
    finally:
        hub.release_host(ws)


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket, role: str = Query("viewer")):
    await ws.accept()
    await (_run_host(ws) if role == "host" else _run_viewer(ws))
