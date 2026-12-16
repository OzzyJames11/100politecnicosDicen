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
  /** Índices de las respuestas acertadas. */
  revealed: number[];
  /** Puntos acumulados de la ronda, aún sin asignar a un equipo. */
  roundPoints: number;
  strikes: number;
}

/** Estado serializable del juego: única fuente de verdad (la mantiene el presentador). */
export interface GameState {
  /** Mazo (colección de MongoDB) activo; null = aún sin elegir. */
  deck: string | null;
  questionIndex: number;
  /** Rondas jugadas, por índice de pregunta. */
  rounds: Record<number, RoundState>;
  /** true mientras se voltean las tarjetas antes de cambiar de pregunta. */
  transitioning: boolean;
  scores: Record<TeamId, number>;
  /** Nombres editables de los equipos (puede quedar vacío: se usa el nombre por defecto). */
  teamNames: Record<TeamId, string>;
  /** Duración elegida por el presentador: valor al que vuelve el temporizador. */
  timerDuration: number;
  timerSeconds: number;
  timerRunning: boolean;
}

/** Eventos efímeros (no son estado): disparan sonido/overlay en el board. */
export type GameEvent =
  | { kind: 'reveal'; index: number }
  | { kind: 'strike'; count: number }
  | { kind: 'timeUp' };

/** Protocolo WebSocket (mismo contrato que implementa el backend). */
export type SyncMessage =
  | { type: 'STATE'; state: GameState }
  | { type: 'EVENT'; event: GameEvent }
  | { type: 'AUTH'; pin: string }
  | { type: 'AUTH_OK'; state: GameState | null }
  | { type: 'AUTH_FAIL' };
