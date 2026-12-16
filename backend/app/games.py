"""Persistencia de las partidas: un documento por partida, con su último estado."""
from datetime import datetime, timezone

from .db import get_db

COLLECTION = "partidas"


async def load_latest() -> dict | None:
    """Estado de la partida modificada más recientemente."""
    game = await get_db()[COLLECTION].find_one(sort=[("actualizadaEn", -1)])
    return game["estado"] if game else None


async def save(state: dict) -> None:
    """Guarda el estado; si aún no se ha elegido mazo no hay partida que guardar."""
    game_id = state.get("gameId")
    if not isinstance(game_id, str):
        return
    now = datetime.now(timezone.utc)
    await get_db()[COLLECTION].update_one(
        {"_id": game_id},
        {
            "$set": {"mazo": state.get("deck"), "actualizadaEn": now, "estado": state},
            "$setOnInsert": {"creadaEn": now},
        },
        upsert=True,
    )
