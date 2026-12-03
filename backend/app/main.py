from fastapi import FastAPI

from .routers import decks, ws

app = FastAPI(title="100 Politécnicos Dijeron API")
app.include_router(decks.router)
app.include_router(ws.router)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
