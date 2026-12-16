import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Observable, Subject, catchError, map, of, switchMap, tap } from 'rxjs';
import { GAME_CONFIG } from '../config/game.config';
import {
  GameEvent,
  GameState,
  LoadStatus,
  Pregunta,
  Respuesta,
  Role,
  RoundState,
  ScoreEntry,
  SyncMessage,
  TeamId,
} from '../models/game.models';
import { QuestionsRepository } from './questions.repository';
import { SyncService } from './sync.service';

const createInitialState = (): GameState => ({
  gameId: null,
  revision: 0,
  deck: null,
  questionIndex: 0,
  rounds: {},
  transitioning: false,
  scores: { A: 0, B: 0 },
  history: [],
  teamNames: { ...GAME_CONFIG.defaultTeamNames },
  timerDuration: GAME_CONFIG.timerSeconds,
  timerRemainingMs: GAME_CONFIG.timerSeconds * 1000,
  timerRunning: false,
});

/** Cada cuánto se recalcula el tiempo restante mientras el temporizador corre. */
const TIMER_REFRESH_MS = 100;
/** Si el fin del tiempo se detecta más tarde que esto (pestaña suspendida), ya no suena. */
const TIME_UP_TOLERANCE_MS = 2000;

const EMPTY_ROUND: RoundState = { revealed: [], missed: [], strikes: 0 };

/** Estado con ese tiempo restante; al llegar a 0 el temporizador se detiene. */
const withRemaining = (s: GameState, ms: number): GameState => ({
  ...s,
  timerRemainingMs: Math.max(0, ms),
  timerRunning: s.timerRunning && ms > 0,
});

interface DeckLoad {
  status: LoadStatus;
  questions: readonly Pregunta[];
}
const NO_DECK: DeckLoad = { status: 'ready', questions: [] };

/**
 * Estado del juego con Signals.
 * - `host` (presenter): ejecuta acciones, es la fuente de verdad y publica el estado.
 * - `viewer` (board): solo recibe estado/eventos; las acciones son no-ops.
 * Ambas vistas descargan las preguntas del mazo indicado en el estado compartido.
 */
@Injectable({ providedIn: 'root' })
export class GameService {
  private readonly sync = inject(SyncService);
  private readonly repository = inject(QuestionsRepository);

  private readonly _state = signal<GameState>(createInitialState());
  private readonly _questions = signal<readonly Pregunta[]>([]);
  private readonly _loadStatus = signal<LoadStatus>('loading');
  private readonly eventsSubject = new Subject<GameEvent>();

  private role: Role | null = null;
  private unlisten?: () => void;
  private timerId?: ReturnType<typeof setInterval>;
  /** Hora local en que termina el temporizador; null si está detenido. */
  private timerDeadline: number | null = null;
  private transitionTimeout?: ReturnType<typeof setTimeout>;

  // ── Lectura ───────────────────────────────────────────────
  readonly state = this._state.asReadonly();
  readonly loadStatus = this._loadStatus.asReadonly();
  readonly connectionStatus = this.sync.status;
  /** true mientras se voltean las tarjetas antes de cambiar de pregunta. */
  readonly transitioning = computed(() => this._state().transitioning);
  /** Eventos efímeros del tablero: reveal y strike llegan del presentador; timeUp es local. */
  readonly events$ = this.eventsSubject.asObservable();

  private readonly deck = computed(() => this._state().deck);
  readonly questions = this._questions.asReadonly();
  readonly totalQuestions = computed(() => this._questions().length);
  readonly question = computed<Pregunta | undefined>(
    () => this._questions()[this._state().questionIndex],
  );
  readonly answers = computed<readonly Respuesta[]>(() => this.question()?.respuestas ?? []);
  readonly questionNumber = computed(() => this._state().questionIndex + 1);
  readonly isFirstQuestion = computed(() => this._state().questionIndex <= 0);
  readonly isLastQuestion = computed(
    () => this._state().questionIndex >= this._questions().length - 1,
  );
  /** Ronda visible: vacía mientras se cambia de pregunta, para que las tarjetas se volteen. */
  readonly round = computed<RoundState>(() => {
    const { rounds, questionIndex, transitioning } = this._state();
    return (transitioning ? undefined : rounds[questionIndex]) ?? EMPTY_ROUND;
  });
  readonly strikesMaxed = computed(() => this.round().strikes >= GAME_CONFIG.maxStrikes);
  private readonly visibleAnswers = computed(
    () => new Set([...this.round().revealed, ...this.round().missed]),
  );
  /** Asignación vigente de la pregunta actual: cada pregunta da puntos una sola vez. */
  readonly award = computed<ScoreEntry | undefined>(() => {
    const { history, questionIndex } = this._state();
    return history.find((e) => e.kind === 'award' && e.questionIndex === questionIndex);
  });
  /** Puntos en juego: suma de las respuestas acertadas, o 0 si ya se asignaron. */
  readonly roundPoints = computed(() =>
    this.award()
      ? 0
      : this.round().revealed.reduce((sum, i) => sum + (this.answers()[i]?.puntos ?? 0), 0),
  );
  /** Segundos que se muestran. */
  readonly timerSeconds = computed(() => Math.ceil(this._state().timerRemainingMs / 1000));
  readonly timerLabel = computed(() => {
    const s = this.timerSeconds();
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  });

  constructor() {
    // Los navegadores frenan las pestañas ocultas: al volver se recalcula de inmediato.
    const refresh = () => this.tick();
    document.addEventListener('visibilitychange', refresh);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', refresh));

    toObservable(this.deck)
      .pipe(
        tap(() => {
          this._questions.set([]);
          this._loadStatus.set('loading');
        }),
        switchMap((deck) => (deck ? this.fetchDeck(deck) : of(NO_DECK))),
        takeUntilDestroyed(),
      )
      .subscribe(({ status, questions }) => {
        this._questions.set(questions);
        this._loadStatus.set(status);
      });
  }

  /** true si la respuesta está a la vista, acertada o no. */
  isRevealed(index: number): boolean {
    return this.visibleAnswers().has(index);
  }

  /** true si la respuesta se mostró sin que nadie la acertara. */
  isMissed(index: number): boolean {
    return this.round().missed.includes(index);
  }

  /** true si la pregunta ya tiene respuestas reveladas o strikes. */
  wasPlayed(index: number): boolean {
    const round = this._state().rounds[index];
    return !!round && round.revealed.length + round.missed.length + round.strikes > 0;
  }

  /** true si ya hay algo jugado que se perdería de vista al empezar otra partida. */
  readonly inProgress = computed(
    () =>
      this._state().history.length > 0 ||
      Object.keys(this._state().rounds).some((i) => this.wasPlayed(Number(i))),
  );

  /** Nombre a mostrar del equipo; si el campo está vacío se usa el nombre por defecto. */
  teamName(team: TeamId): string {
    return this._state().teamNames[team].trim() || GAME_CONFIG.defaultTeamNames[team];
  }

  // ── Conexión ──────────────────────────────────────────────
  /** `host` requiere PIN; `viewer` no. */
  connect(role: Role, pin: string | null = null): void {
    this.disconnect();
    this.role = role;
    this.unlisten = this.sync.listen((msg) => this.handleMessage(msg));
    this.sync.connect(role === 'host' ? pin : null);
  }

  disconnect(): void {
    this.unlisten?.();
    this.unlisten = undefined;
    this.sync.disconnect();
    this.stopTimerLoop();
    this.cancelTransition();
    if (this._state().timerRunning) {
      this._state.update((s) => ({ ...s, timerRunning: false }));
    }
    this.role = null;
  }

  // ── Acciones del presentador ──────────────────────────────
  /** Elegir un mazo inicia una partida nueva (conserva los nombres de equipo y el tiempo elegido). */
  selectDeck(deck: string): void {
    if (!this.isHost || this.transitioning()) return;
    this.commit((s) =>
      this.withTimerReset({
        ...createInitialState(),
        teamNames: s.teamNames,
        timerDuration: s.timerDuration,
        revision: s.revision,
        gameId: new Date().toISOString(),
        deck,
      }),
    );
  }

  /** Empieza de cero con el mismo mazo. La partida anterior queda guardada en la base de datos. */
  newGame(): void {
    const { deck } = this._state();
    if (deck) this.selectDeck(deck);
  }

  /** Revela una acertada. Si los puntos ya se asignaron, solo la muestra (no suma ni suena). */
  reveal(index: number): void {
    if (
      !this.isHost ||
      this.transitioning() ||
      index < 0 ||
      index >= this.answers().length ||
      this.isRevealed(index)
    ) {
      return;
    }
    if (this.award()) {
      this.updateRound((r) => ({ ...r, missed: [...r.missed, index] }));
      return;
    }
    this.updateRound((r) => ({ ...r, revealed: [...r.revealed, index] }));
    this.emit({ kind: 'reveal', index });
  }

  /** Muestra las respuestas que nadie acertó, sin sumar sus puntos. */
  showMissed(): void {
    if (!this.isHost || this.transitioning()) return;
    const missing = this.answers().flatMap((_, i) => (this.isRevealed(i) ? [] : [i]));
    if (missing.length) this.updateRound((r) => ({ ...r, missed: [...r.missed, ...missing] }));
  }

  /** Suma al equipo los puntos de las respuestas acertadas. */
  assignPoints(team: TeamId): void {
    if (this.roundPoints() > 0) this.changeScore('award', team, this.roundPoints());
  }

  /** Corrige a mano el puntaje de un equipo. */
  setScore(team: TeamId, score: number): void {
    if (!Number.isInteger(score) || score < 0) return;
    const difference = score - this._state().scores[team];
    if (difference !== 0) this.changeScore('edit', team, difference);
  }

  /** Revierte el último cambio de puntaje; si era una asignación, los puntos vuelven a estar en juego. */
  undoScore(): void {
    const last = this._state().history.at(-1);
    if (!this.isHost || !last) return;
    this.commit((s) => ({
      ...s,
      scores: { ...s.scores, [last.team]: s.scores[last.team] - last.points },
      history: s.history.slice(0, -1),
    }));
  }

  /** Cambia el nombre del equipo (se refleja en el board en tiempo real). */
  renameTeam(team: TeamId, name: string): void {
    if (!this.isHost) return;
    const value = name.slice(0, GAME_CONFIG.maxTeamNameLength);
    this.commit((s) => ({ ...s, teamNames: { ...s.teamNames, [team]: value } }));
  }

  strike(): void {
    if (!this.isHost || this.transitioning() || this.strikesMaxed()) return;
    this.updateRound((r) => ({ ...r, strikes: r.strikes + 1 }));
    this.emit({ kind: 'strike', count: this.round().strikes });
  }

  /** Strike del duelo 1 vs 1: solo sonido y animación, no consume los strikes del equipo. */
  duelStrike(): void {
    if (!this.isHost || this.transitioning()) return;
    this.emit({ kind: 'strike', count: 1 });
  }

  /** Vuelve los strikes a 0 (p. ej. cuando la pregunta pasa al otro equipo). */
  resetStrikes(): void {
    if (!this.isHost || this.round().strikes === 0) return;
    this.updateRound((r) => ({ ...r, strikes: 0 }));
  }

  /** Limpia la pregunta actual (respuestas, puntos de ronda y strikes) y el temporizador. Conserva puntajes y nombres. */
  clearBoard(): void {
    if (!this.isHost || this.transitioning()) return;
    this.commit((s) => this.withRound(this.withTimerReset(s), () => EMPTY_ROUND));
  }

  nextQuestion(): void {
    this.goToQuestion(this._state().questionIndex + 1);
  }

  previousQuestion(): void {
    this.goToQuestion(this._state().questionIndex - 1);
  }

  startTimer(): void {
    const { timerRunning, timerRemainingMs } = this._state();
    if (!this.isHost || timerRunning || timerRemainingMs <= 0) return;
    this.commit((s) => ({ ...s, timerRunning: true }));
  }

  pauseTimer(): void {
    if (!this.isHost) return;
    this.commit((s) => ({ ...s, timerRunning: false }));
  }

  resetTimer(): void {
    if (!this.isHost) return;
    this.commit((s) => this.withTimerReset(s));
  }

  /** Cambia la duración del temporizador y lo deja listo con ese tiempo. */
  setTimerDuration(seconds: number): void {
    if (!this.isHost || this._state().timerRunning || !Number.isFinite(seconds)) return;
    const timerDuration = Math.min(
      GAME_CONFIG.timerMaxSeconds,
      Math.max(GAME_CONFIG.timerMinSeconds, Math.round(seconds)),
    );
    this.commit((s) => this.withTimerReset({ ...s, timerDuration }));
  }

  // ── Internos ──────────────────────────────────────────────
  private get isHost(): boolean {
    return this.role === 'host';
  }

  private fetchDeck(deck: string): Observable<DeckLoad> {
    return this.repository.load(deck).pipe(
      map((questions): DeckLoad => ({ status: 'ready', questions })),
      catchError((err) => {
        console.error('[GameService] No se pudo cargar el mazo', deck, err);
        return of<DeckLoad>({ status: 'error', questions: [] });
      }),
    );
  }

  /**
   * Cambio de pregunta en dos fases:
   * 1) Se voltean las tarjetas (la pregunta actual sigue activa y su ronda queda guardada).
   * 2) Al terminar la animación se cambia el índice; si la pregunta ya se jugó, aparece como quedó.
   */
  goToQuestion(target: number): void {
    if (
      !this.isHost ||
      this.transitioning() ||
      target === this._state().questionIndex ||
      target < 0 ||
      target >= this._questions().length
    ) {
      return;
    }

    this.commit((s) => ({ ...this.withTimerReset(s), transitioning: true }));

    this.transitionTimeout = setTimeout(() => {
      this.transitionTimeout = undefined;
      this.commit((s) => ({ ...s, questionIndex: target, transitioning: false }));
    }, GAME_CONFIG.questionChangeDelayMs);
  }

  private cancelTransition(): void {
    clearTimeout(this.transitionTimeout);
    this.transitionTimeout = undefined;
    if (this.transitioning()) this._state.update((s) => ({ ...s, transitioning: false }));
  }

  private withTimerReset(s: GameState): GameState {
    return { ...s, timerRemainingMs: s.timerDuration * 1000, timerRunning: false };
  }

  /** Copia del estado con la ronda de la pregunta actual modificada. */
  private withRound(s: GameState, update: (r: RoundState) => RoundState): GameState {
    const current = s.rounds[s.questionIndex] ?? EMPTY_ROUND;
    return { ...s, rounds: { ...s.rounds, [s.questionIndex]: update(current) } };
  }

  private changeScore(kind: ScoreEntry['kind'], team: TeamId, points: number): void {
    if (!this.isHost) return;
    this.commit((s) => ({
      ...s,
      scores: { ...s.scores, [team]: s.scores[team] + points },
      history: [
        ...s.history,
        { kind, team, points, questionIndex: s.questionIndex, at: new Date().toISOString() },
      ],
    }));
  }

  private updateRound(update: (r: RoundState) => RoundState): void {
    this.commit((s) => this.withRound(s, update));
  }

  /**
   * Cada vista cuenta contra su propio reloj a partir del último estado recibido, así
   * el tablero sigue aunque el navegador suspenda la pestaña del presentador.
   */
  private syncTimer(): void {
    this.stopTimerLoop();
    const { timerRunning, timerRemainingMs } = this._state();
    if (!timerRunning) return;
    this.timerDeadline = Date.now() + timerRemainingMs;
    this.timerId = setInterval(() => this.tick(), TIMER_REFRESH_MS);
  }

  private tick(): void {
    const deadline = this.timerDeadline;
    if (deadline === null) return;
    if (Date.now() < deadline) {
      this._state.update((s) => this.withCurrentTimer(s));
    } else if (this.isHost) {
      this.commit((s) => s); // publica que el tiempo terminó
    } else {
      this._state.update((s) => this.withCurrentTimer(s));
      this.stopTimerLoop();
      this.announceTimeUp(deadline);
    }
  }

  private withCurrentTimer(s: GameState): GameState {
    return this.timerDeadline === null ? s : withRemaining(s, this.timerDeadline - Date.now());
  }

  private announceTimeUp(deadline: number): void {
    if (Date.now() - deadline <= TIME_UP_TOLERANCE_MS) this.eventsSubject.next({ kind: 'timeUp' });
  }

  private stopTimerLoop(): void {
    this.timerDeadline = null;
    if (this.timerId !== undefined) {
      clearInterval(this.timerId);
      this.timerId = undefined;
    }
  }

  /** Aplica un cambio de estado y lo publica a las demás vistas. */
  private commit(update: (s: GameState) => GameState): void {
    this._state.update((s) => ({ ...update(this.withCurrentTimer(s)), revision: s.revision + 1 }));
    this.syncTimer();
    this.publish();
  }

  private publish(): void {
    this.sync.send({ type: 'STATE', state: this._state() });
  }

  private emit(event: GameEvent): void {
    this.sync.send({ type: 'EVENT', event });
  }

  /**
   * Al (re)autenticarse, el host retoma el estado guardado en el servidor, si existe.
   * Si solo se cortó la conexión, conserva lo que hizo mientras estaba sin red.
   */
  private adopt(snapshot: GameState | null, ageMs: number): void {
    this.cancelTransition();
    this.commit((s) => {
      const localIsNewer =
        !snapshot || (s.gameId === snapshot.gameId && s.revision > snapshot.revision);
      const latest = localIsNewer ? s : this.received(snapshot, ageMs);
      return { ...latest, transitioning: false };
    });
  }

  /** Estado recibido, con el temporizador descontando el tiempo que lleva publicado. */
  private received(state: GameState, ageMs: number): GameState {
    const complete = { ...createInitialState(), ...state };
    return complete.timerRunning
      ? withRemaining(complete, complete.timerRemainingMs - ageMs)
      : complete;
  }

  /** Muestra en el tablero un estado recibido. */
  private show(state: GameState): void {
    const deadline = this.timerDeadline;
    this._state.set(state);
    this.syncTimer();
    // El aviso del presentador puede llegar justo antes de que termine la cuenta local.
    if (deadline !== null && !state.timerRunning && state.timerRemainingMs === 0) {
      this.announceTimeUp(deadline);
    }
  }

  private handleMessage(msg: SyncMessage): void {
    switch (msg.type) {
      case 'AUTH_OK':
        if (this.isHost) this.adopt(msg.state, msg.ageMs ?? 0);
        break;
      case 'STATE':
        if (this.role === 'viewer') this.show(this.received(msg.state, msg.ageMs ?? 0));
        break;
      case 'EVENT':
        if (this.role === 'viewer') this.eventsSubject.next(msg.event);
        break;
    }
  }
}
