from pydantic import BaseModel


class Respuesta(BaseModel):
    texto: str
    puntos: int


class Pregunta(BaseModel):
    id: int | str | None = None
    pregunta: str
    respuestas: list[Respuesta]
