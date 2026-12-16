"""Carga cada backend/seed/<nombre>.json como un mazo (colección) en MongoDB.
Reemplaza por completo el mazo que tenga ese mismo nombre. Uso:
    docker compose exec politecnicos-backend python -m scripts.seed
Acepta una lista de preguntas o un objeto {"preguntas": [...]}.
"""
import asyncio
import json
from pathlib import Path

from app.db import get_db

SEED_DIR = Path(__file__).resolve().parent.parent / "seed"


async def main() -> None:
    db = get_db()
    for file in sorted(SEED_DIR.glob("*.json")):
        data = json.loads(file.read_text(encoding="utf-8"))
        questions = data["preguntas"] if isinstance(data, dict) else data
        deck = db[file.stem]
        await deck.delete_many({})
        await deck.insert_many(questions)
        print(f"Mazo '{file.stem}': {len(questions)} preguntas")


asyncio.run(main())
