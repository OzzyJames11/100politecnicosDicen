import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI

from .hub import hub
from .routers import decks, ws


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Si Mongo no responde, el arranque falla y Docker lo reintenta: así nunca
    # se empieza con una partida vacía habiendo una guardada.
    await hub.restore()
    saver = asyncio.create_task(hub.run_saver())
    yield
    saver.cancel()
    await hub.flush()


app = FastAPI(title="100 Politécnicos Dijeron API", lifespan=lifespan)
app.include_router(decks.router)
app.include_router(ws.router)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
