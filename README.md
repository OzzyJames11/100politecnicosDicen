# 100 Politécnicos Dijeron

Juego de preguntas al estilo "100 mexicanos dijeron" con dos pantallas sincronizadas en tiempo real:

- **`/presenter`**: controles del presentador, en celular o computadora. Pide un PIN.
- **`/board`**: tablero para el proyector. Solo muestra lo que decide el presentador.

| Parte | Tecnología | Carpeta |
| --- | --- | --- |
| Frontend | Angular + Tailwind, servido con nginx | `politecnicos-dijeron/` |
| Backend | FastAPI (REST + WebSocket) | `backend/` |
| Base de datos | MongoDB 8 | volumen `mongo_data` |

## Levantar con Docker

1. Crea un archivo `.env` en la raíz del proyecto (no se sube a git):

   ```dotenv
   GAME_PIN=0000          # PIN para entrar a /presenter
   HTTP_PORT=8080         # puerto de la aplicación
   MONGO_USER=usuario
   MONGO_PASS=contraseña  # sin caracteres especiales de URL (@ : / ?)
   MONGO_PORT=27018       # puerto para conectarse con MongoDB Compass
   ```

2. Construye y arranca:

   ```bash
   docker compose up -d --build
   ```

3. Abre `http://localhost:8080/presenter` y `http://localhost:8080/board` (con el puerto que pusiste en `HTTP_PORT`). Desde otro dispositivo de la red, cambia `localhost` por la IP de la computadora.

Para actualizar después de un `git pull`, repite el paso 2. Los datos se conservan en el volumen; `docker compose down -v` sí los borra.

## Cargar mazos

Cada mazo es una **colección** de la base `politecnicos`, y su nombre es el que aparece en el presentador. Cada documento es una pregunta:

```json
{
  "id": 1,
  "pregunta": "¿Qué hace un politécnico entre clases?",
  "respuestas": [
    { "texto": "Ir a la cafetería", "puntos": 32 },
    { "texto": "Estudiar en la biblioteca", "puntos": 24 }
  ]
}
```

Las preguntas se juegan ordenadas por `id`.

**Con MongoDB Compass:** conéctate a `mongodb://USUARIO:CONTRASEÑA@localhost:27018/?authSource=admin`, crea la colección e importa el JSON (una lista de preguntas).

**Con el script:** copia los archivos a `backend/seed/<nombre del mazo>.json` y ejecuta:

```bash
docker compose up -d --build politecnicos-backend
docker compose exec politecnicos-backend python -m scripts.seed
```

El script carga todos los archivos de esa carpeta y **reemplaza por completo** los mazos que tengan el mismo nombre.

No uses `partidas` como nombre de mazo: es la colección donde se guardan los juegos.

## Cómo se juega

1. En el tablero, pulsa **Activar sonido** una vez (el navegador lo exige).
2. En el presentador, entra con el PIN, elige el mazo y escribe los nombres de los equipos.
3. **Duelo 1 vs 1:** si alguien falla, pulsa **Strike de duelo**. Suena y se ve en el tablero, pero no cuenta para los 3 strikes.
4. **Juega el equipo:** toca cada respuesta acertada para revelarla y usa **Strike al equipo** en cada error. Si la pregunta pasa al otro equipo, **Strikes a 0** le da sus 3 strikes sin borrar las respuestas.
5. **Puntos:** pulsa **Dar puntos a** y el equipo que ganó. Solo suman las respuestas acertadas, y cada pregunta da puntos una sola vez.
6. **Mostrar faltantes** enseña las respuestas que nadie acertó. Nunca suman puntos ni suenan.
7. Pasa a la **Siguiente** pregunta.

**Temporizador:** empieza en 10 segundos. Cámbialo escribiendo el tiempo o con los botones −5 y +5 mientras está detenido.

**Volver a una pregunta:** usa **Anterior**, el desplegable **Ir a la pregunta** (✓ = ya jugada) o **Ir a la 1**. La pregunta aparece como quedó. **Limpiar tablero** borra lo jugado en la pregunta actual, pero no toca los puntajes.

### Corregir un puntaje

- **Deshacer último puntaje** revierte el cambio más reciente. Si era una asignación, los puntos vuelven a estar en juego para dárselos al otro equipo.
- **Corregir puntajes** permite escribir el puntaje de cada equipo. También queda en el historial y se puede deshacer.

## Partidas guardadas

Cada partida se guarda sola en la colección `partidas`: equipos, puntajes, historial y estado de cada pregunta. Si el servidor se reinicia, retoma la última. **Nueva partida con este mazo**, o elegir otro mazo, empieza de cero; la anterior queda en la base como registro.

Corrige los puntajes desde el presentador y no desde Compass: el servidor solo lee esa colección al arrancar.

## Sonidos

Están en `politecnicos-dijeron/public/assets/sounds/`: `reveal.mp3` (acierto), `strike.mp3` y `time-up.mp3` (el temporizador llega a 0). Si falta alguno, el juego sigue funcionando sin ese sonido. Después de agregar uno hay que reconstruir el frontend.

Volúmenes, límites del temporizador y otros ajustes: `politecnicos-dijeron/src/app/core/config/game.config.ts`.

## Desarrollo

`ng serve` sirve solo el frontend y necesita el backend en `localhost:8000`, que normalmente no se publica. Si no lo encuentra, la terminal muestra `ECONNREFUSED` y el PIN no entra. Para publicarlo, agrega esta línea al `.env` de tu equipo (no al del servidor):

```dotenv
COMPOSE_FILE=docker-compose.yml:docker-compose.dev.yml
```

Luego, desde la raíz del proyecto:

```bash
docker compose up -d --build
```

Y en otra terminal:

```bash
cd politecnicos-dijeron
npm ci
npx ng serve --proxy-config proxy.conf.json   # http://localhost:4200
npm test -- --watch=false                     # reglas del juego
```
