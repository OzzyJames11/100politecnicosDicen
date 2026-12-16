from fastapi import APIRouter, Depends, HTTPException
from pymongo.asynchronous.database import AsyncDatabase

from ..db import get_db
from ..games import COLLECTION as GAMES_COLLECTION
from ..schemas import Pregunta

router = APIRouter(prefix="/api/decks", tags=["decks"])


async def _deck_names(db: AsyncDatabase) -> list[str]:
    names = await db.list_collection_names()
    return sorted(n for n in names if not n.startswith("system.") and n != GAMES_COLLECTION)


@router.get("", response_model=list[str])
async def list_decks(db: AsyncDatabase = Depends(get_db)):
    return await _deck_names(db)


@router.get("/{deck}/questions", response_model=list[Pregunta])
async def get_questions(deck: str, db: AsyncDatabase = Depends(get_db)):
    if deck not in await _deck_names(db):
        raise HTTPException(status_code=404, detail="Mazo no encontrado")
    return await db[deck].find({}, {"_id": 0}).sort("id", 1).to_list()
