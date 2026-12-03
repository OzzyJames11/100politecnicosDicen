// export interface Respuesta { texto: string; puntos: number; }
// export interface Pregunta { id: number; pregunta: string; respuestas: Respuesta[]; }
// export interface Corpus { preguntas: Pregunta[]; }

// ── Contrato del JSON de preguntas ─────────────────────────
export interface Respuesta {
  readonly texto: string;
  readonly puntos: number;
}

export interface Pregunta {
  readonly id: number;
  readonly pregunta: string;
  readonly respuestas: readonly Respuesta[];
}

export interface Corpus {
  readonly preguntas: readonly Pregunta[];
}

// export type LoadStatus = 'loading' | 'ready' | 'error';

// export type TeamId = 'A' | 'B';
// export type Role = 'host' | 'viewer';

// /** Estado serializable del juego: única fuente de verdad (la mantiene el presentador). */
// export interface GameState {
//   questionIndex: number;
//   /** Índices de las respuestas reveladas. */
//   revealed: number[];
//   scores: Record<TeamId, number>;
//   /** Nombres editables de los equipos (puede quedar vacío: se usa el nombre por defecto). */
//   teamNames: Record<TeamId, string>;
//   /** Puntos acumulados de la ronda, aún sin asignar a un equipo. */
//   roundPoints: number;
//   strikes: number;
//   timerSeconds: number;
//   timerRunning: boolean;
// }

// /** Eventos efímeros (no son estado): disparan sonido/overlay en el board. */
// export type GameEvent =
//   | { kind: 'reveal'; index: number }
//   | { kind: 'strike'; count: number }
//   | { kind: 'timeUp' };

// /** Protocolo de mensajes entre vistas (mismo contrato servirá para WebSockets). */
// export type SyncMessage =
//   | { type: 'STATE'; state: GameState }
//   | { type: 'REQUEST_STATE' }
//   | { type: 'EVENT'; event: GameEvent };

export type LoadStatus = 'loading' | 'ready' | 'error';
export type ConnectionStatus = 'closed' | 'connecting' | 'open' | 'denied';

export type TeamId = 'A' | 'B';
export type Role = 'host' | 'viewer';

/** Estado serializable del juego: única fuente de verdad (la mantiene el presentador). */
export interface GameState {
  /** Mazo (colección de MongoDB) activo; null = aún sin elegir. */
  deck: string | null;
  questionIndex: number;
  /** Índices de las respuestas reveladas. */
  revealed: number[];
  scores: Record<TeamId, number>;
  /** Nombres editables de los equipos (puede quedar vacío: se usa el nombre por defecto). */
  teamNames: Record<TeamId, string>;
  /** Puntos acumulados de la ronda, aún sin asignar a un equipo. */
  roundPoints: number;
  strikes: number;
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