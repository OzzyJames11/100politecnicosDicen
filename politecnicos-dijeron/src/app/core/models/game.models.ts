// ── Contrato del JSON de preguntas ─────────────────────────
export interface Respuesta {
  readonly texto: string;
  readonly puntos: number;
}

export interface Pregunta {
  readonly id: number | string;
  readonly pregunta: string;
  readonly respuestas: readonly Respuesta[];
}

export interface Corpus {
  readonly preguntas: readonly Pregunta[];
}

export type LoadStatus = 'loading' | 'ready' | 'error';
export type ConnectionStatus = 'closed' | 'connecting' | 'open' | 'denied';

export type TeamId = 'A' | 'B';
export type Role = 'host' | 'viewer';

/** Lo jugado en una pregunta. Se conserva para poder volver a ella tal como quedó. */
export interface RoundState {
  /** Índices de las respuestas acertadas: las únicas que suman puntos. */
  revealed: number[];
  /** Índices de las respuestas que nadie acertó y solo se mostraron: nunca suman. */
  missed: number[];
  strikes: number;
}

/** Cambio de puntaje. `points` es la diferencia aplicada, así que deshacer es restarla. */
export interface ScoreEntry {
  /** `award`: puntos de una pregunta; `edit`: corrección escrita a mano. */
  kind: 'award' | 'edit';
  team: TeamId;
  points: number;
  questionIndex: number;
  /** Fecha y hora en formato ISO. */
  at: string;
}

/** Estado serializable del juego: única fuente de verdad (la mantiene el presentador). */
export interface GameState {
  /** Identifica la partida en la base de datos; null = aún no empieza ninguna. */
  gameId: string | null;
  /** Aumenta con cada cambio: permite saber qué copia es la más reciente. */
  revision: number;
  /** Mazo (colección de MongoDB) activo; null = aún sin elegir. */
  deck: string | null;
  questionIndex: number;
  /** Rondas jugadas, por índice de pregunta. */
  rounds: Record<number, RoundState>;
  /** true mientras se voltean las tarjetas antes de cambiar de pregunta. */
  transitioning: boolean;
  scores: Record<TeamId, number>;
  /** Cambios de puntaje, del más antiguo al más reciente. */
  history: ScoreEntry[];
  /** Nombres editables de los equipos (puede quedar vacío: se usa el nombre por defecto). */
  teamNames: Record<TeamId, string>;
  /** Duración elegida por el presentador: valor al que vuelve el temporizador. */
  timerDuration: number;
  /** Tiempo restante al publicarse el estado; desde ahí cada vista sigue la cuenta. */
  timerRemainingMs: number;
  timerRunning: boolean;
}

/** Eventos efímeros (no son estado): disparan sonido/overlay en el board. */
export type GameEvent =
  | { kind: 'reveal'; index: number }
  | { kind: 'strike'; count: number }
  | { kind: 'timeUp' };

/**
 * Protocolo WebSocket (mismo contrato que implementa el backend).
 * `ageMs`: cuánto hace que el servidor recibió ese estado (solo en los que entrega al conectar).
 */
export type SyncMessage =
  | { type: 'STATE'; state: GameState; ageMs?: number }
  | { type: 'EVENT'; event: GameEvent }
  | { type: 'AUTH'; pin: string }
  | { type: 'AUTH_OK'; state: GameState | null; ageMs?: number }
  | { type: 'AUTH_FAIL' };
