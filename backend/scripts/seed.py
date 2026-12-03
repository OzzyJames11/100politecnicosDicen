"""Carga cada backend/seed/<nombre>.json como un mazo (colección) en MongoDB.
Copia tu assets/data/preguntas.json a backend/seed/general.json y ejecuta:
    docker compose exec politecnicos-backend python -m scripts.seed
"""
import asyncio
import json
from pathlib import Path

from app.db import get_db

SEED_DIR = Path(__file__).resolve().parent.parent / "seed"


async def main() -> None:
    db = get_db()
    for file in sorted(SEED_DIR.glob("*.json")):
        questions = json.loads(file.read_text(encoding="utf-8"))["preguntas"]
        deck = db[file.stem]
        await deck.delete_many({})
        await deck.insert_many(questions)
        print(f"Mazo '{file.stem}': {len(questions)} preguntas")


asyncio.run(main())
