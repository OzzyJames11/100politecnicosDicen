import { TeamId } from '../models/game.models';

export type SoundId = 'reveal' | 'strike' | 'timer' | 'timeUp';

export interface SoundConfig {
  /** Ruta del archivo (relativa a `public/`). */
  src: string;
  /** Volumen individual, de 0 a 1. */
  volume: number;
}

export interface GameConfig {
  /** Ubicación del JSON de preguntas (relativa a `public/`). */
  questionsUrl: string;
  /** Duración del giro de las tarjetas (también se aplica al CSS del board). */
  flipDurationMs: number;
  /** Espera antes de cambiar de pregunta: debe ser mayor que `flipDurationMs`. */
  questionChangeDelayMs: number;
  /** Duración inicial del temporizador, en segundos (el presentador puede cambiarla). */
  timerSeconds: number;
  /** Límites de la duración que puede elegir el presentador, en segundos. */
  timerMinSeconds: number;
  timerMaxSeconds: number;
  /** En los últimos N segundos el timer del board parpadea en rojo. */
  timerWarningSeconds: number;
  /** Cantidad de strikes que dispara el aviso de "máximo de strikes". */
  maxStrikes: number;
  /** Tiempo que permanece el overlay de la X gigante, en milisegundos. */
  strikeOverlayMs: number;
  /** Largo máximo del nombre de un equipo. */
  maxTeamNameLength: number;
  /** Nombres por defecto de los equipos (se usan si el campo queda vacío). */
  defaultTeamNames: Record<TeamId, string>;
  /** Filas mínimas del tablero; las sobrantes se muestran vacías. */
  minBoardSlots: number;
  /** Multiplicador global de volumen (0 = silencio total, 1 = normal). */
  masterVolume: number;
  sounds: Record<SoundId, SoundConfig>;
}

const FLIP_DURATION_MS = 700;

export const GAME_CONFIG: GameConfig = {
  questionsUrl: 'assets/data/preguntas.json',
  flipDurationMs: FLIP_DURATION_MS,
  questionChangeDelayMs: FLIP_DURATION_MS + 100,
  timerSeconds: 10,
  timerMinSeconds: 1,
  timerMaxSeconds: 300,
  timerWarningSeconds: 5,
  maxStrikes: 3,
  strikeOverlayMs: 2000,
  maxTeamNameLength: 16,
  defaultTeamNames: { A: 'EQUIPO A', B: 'EQUIPO B' },
  minBoardSlots: 6,
  masterVolume: 1,
  sounds: {
    reveal: { src: 'assets/sounds/reveal.mp3', volume: 1 },
    strike: { src: 'assets/sounds/strike.mp3', volume: 1 },
    // Reloj de los últimos segundos: se sincroniza para terminar justo en 0.
    timer: { src: 'assets/sounds/timer.mp3', volume: 1 },
    // Opcional (aún no existe el archivo): suena una vez al llegar a 0.
    timeUp: { src: 'assets/sounds/time-up.mp3', volume: 1 },
  },
};