// import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
// import { Subject } from 'rxjs';
// import { GAME_CONFIG } from '../config/game.config';
// import {
//   GameEvent,
//   GameState,
//   LoadStatus,
//   Pregunta,
//   Respuesta,
//   Role,
//   SyncMessage,
//   TeamId,
// } from '../models/game.models';
// import { QuestionsRepository } from './questions.repository';
// import { SyncService } from './sync.service';

// const createInitialState = (): GameState => ({
//   questionIndex: 0,
//   revealed: [],
//   scores: { A: 0, B: 0 },
//   teamNames: { ...GAME_CONFIG.defaultTeamNames },
//   roundPoints: 0,
//   strikes: 0,
//   timerSeconds: GAME_CONFIG.timerSeconds,
//   timerRunning: false,
// });

// /**
//  * Estado del juego con Signals.
//  * - `host` (presenter): ejecuta acciones, es la fuente de verdad y publica el estado.
//  * - `viewer` (board): solo recibe estado/eventos; las acciones son no-ops.
//  * Ambas vistas cargan el mismo JSON de preguntas; el estado compartido solo lleva el índice.
//  */
// @Injectable({ providedIn: 'root' })
// export class GameService {
//   private readonly sync = inject(SyncService);
//   private readonly repository = inject(QuestionsRepository);

//   private readonly _state = signal<GameState>(createInitialState());
//   private readonly _questions = signal<readonly Pregunta[]>([]);
//   private readonly _loadStatus = signal<LoadStatus>('loading');
//   private readonly _transitioning = signal(false);
//   private readonly eventsSubject = new Subject<GameEvent>();

//   private role: Role | null = null;
//   private unlisten?: () => void;
//   private timerId?: ReturnType<typeof setInterval>;
//   private transitionTimeout?: ReturnType<typeof setTimeout>;

//   // ── Lectura ───────────────────────────────────────────────
//   readonly state = this._state.asReadonly();
//   readonly loadStatus = this._loadStatus.asReadonly();
//   /** true mientras se voltean las tarjetas antes de cambiar de pregunta (solo presentador). */
//   readonly transitioning = this._transitioning.asReadonly();
//   /** Eventos efímeros (reveal/strike/timeUp) recibidos del presentador. */
//   readonly events$ = this.eventsSubject.asObservable();

//   readonly totalQuestions = computed(() => this._questions().length);
//   readonly question = computed<Pregunta | undefined>(
//     () => this._questions()[this._state().questionIndex],
//   );
//   readonly answers = computed<readonly Respuesta[]>(() => this.question()?.respuestas ?? []);
//   readonly questionNumber = computed(() => this._state().questionIndex + 1);
//   readonly isFirstQuestion = computed(() => this._state().questionIndex <= 0);
//   readonly isLastQuestion = computed(
//     () => this._state().questionIndex >= this._questions().length - 1,
//   );
//   readonly strikesMaxed = computed(() => this._state().strikes >= GAME_CONFIG.maxStrikes);
//   private readonly revealedSet = computed(() => new Set(this._state().revealed));
//   readonly timerLabel = computed(() => {
//     const s = this._state().timerSeconds;
//     return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
//   });

//   constructor() {
//     this.loadQuestions();
//   }

//   isRevealed(index: number): boolean {
//     return this.revealedSet().has(index);
//   }

//   /** Nombre a mostrar del equipo; si el campo está vacío se usa el nombre por defecto. */
//   teamName(team: TeamId): string {
//     return this._state().teamNames[team].trim() || GAME_CONFIG.defaultTeamNames[team];
//   }

//   // ── Conexión ──────────────────────────────────────────────
//   connect(role: Role, destroyRef: DestroyRef): void {
//     this.disconnect();
//     this.role = role;
//     this.unlisten = this.sync.listen((msg) => this.handleMessage(msg));
//     destroyRef.onDestroy(() => this.disconnect());

//     if (role === 'host') {
//       this.publish();
//     } else {
//       this.sync.send({ type: 'REQUEST_STATE' });
//     }
//   }

//   disconnect(): void {
//     this.unlisten?.();
//     this.unlisten = undefined;
//     this.stopTimerLoop();
//     this.cancelTransition();
//     if (this._state().timerRunning) {
//       this._state.update((s) => ({ ...s, timerRunning: false }));
//     }
//     this.role = null;
//   }

//   // ── Acciones del presentador ──────────────────────────────
//   reveal(index: number): void {
//     if (
//       !this.isHost ||
//       this._transitioning() ||
//       index < 0 ||
//       index >= this.answers().length ||
//       this.isRevealed(index)
//     ) {
//       return;
//     }
//     const puntos = this.answers()[index].puntos;
//     this.commit((s) => ({
//       ...s,
//       revealed: [...s.revealed, index],
//       roundPoints: s.roundPoints + puntos,
//     }));
//     this.emit({ kind: 'reveal', index });
//   }

//   /** Suma los puntos acumulados de la ronda al equipo y los reinicia a 0. */
//   assignPoints(team: TeamId): void {
//     if (!this.isHost || this._state().roundPoints === 0) return;
//     this.commit((s) => ({
//       ...s,
//       scores: { ...s.scores, [team]: s.scores[team] + s.roundPoints },
//       roundPoints: 0,
//     }));
//   }

//   /** Cambia el nombre del equipo (se refleja en el board en tiempo real). */
//   renameTeam(team: TeamId, name: string): void {
//     if (!this.isHost) return;
//     const value = name.slice(0, GAME_CONFIG.maxTeamNameLength);
//     this.commit((s) => ({ ...s, teamNames: { ...s.teamNames, [team]: value } }));
//   }

//   strike(): void {
//     if (!this.isHost || this.strikesMaxed()) return;
//     this.commit((s) => ({ ...s, strikes: s.strikes + 1 }));
//     this.emit({ kind: 'strike', count: this._state().strikes });
//   }

//   /** Limpia respuestas, puntos de ronda, strikes y temporizador. Conserva puntajes y nombres. */
//   clearBoard(): void {
//     if (!this.isHost) return;
//     this.stopTimerLoop();
//     this.commit((s) => this.resetRound(s));
//   }

//   nextQuestion(): void {
//     this.goToQuestion(this._state().questionIndex + 1);
//   }

//   previousQuestion(): void {
//     this.goToQuestion(this._state().questionIndex - 1);
//   }

//   startTimer(): void {
//     const { timerRunning, timerSeconds } = this._state();
//     if (!this.isHost || timerRunning || timerSeconds <= 0) return;
//     this.commit((s) => ({ ...s, timerRunning: true }));
//     this.timerId = setInterval(() => this.tick(), 1000);
//   }

//   pauseTimer(): void {
//     if (!this.isHost) return;
//     this.stopTimerLoop();
//     this.commit((s) => ({ ...s, timerRunning: false }));
//   }

//   resetTimer(): void {
//     if (!this.isHost) return;
//     this.stopTimerLoop();
//     this.commit((s) => ({ ...s, timerSeconds: GAME_CONFIG.timerSeconds, timerRunning: false }));
//   }

//   // ── Internos ──────────────────────────────────────────────
//   private get isHost(): boolean {
//     return this.role === 'host';
//   }

//   private loadQuestions(): void {
//     this.repository.load().subscribe({
//       next: (questions) => {
//         this._questions.set(questions);
//         this._loadStatus.set('ready');
//       },
//       error: (err) => {
//         console.error('[GameService] No se pudieron cargar las preguntas', err);
//         this._loadStatus.set('error');
//       },
//     });
//   }

//   /**
//    * Cambio de pregunta en dos fases:
//    * 1) Se voltean las tarjetas y se resetean los marcadores temporales (la pregunta actual sigue activa).
//    * 2) Al terminar la animación se cambia el índice y se notifica a las demás vistas.
//    */
//   private goToQuestion(target: number): void {
//     if (!this.isHost || this._transitioning() || target < 0 || target >= this._questions().length) {
//       return;
//     }

//     this.stopTimerLoop();
//     this._transitioning.set(true);
//     this.commit((s) => this.resetRound(s));

//     this.transitionTimeout = setTimeout(() => {
//       this.transitionTimeout = undefined;
//       this.commit((s) => ({ ...this.resetRound(s), questionIndex: target }));
//       this._transitioning.set(false);
//     }, GAME_CONFIG.questionChangeDelayMs);
//   }

//   private cancelTransition(): void {
//     clearTimeout(this.transitionTimeout);
//     this.transitionTimeout = undefined;
//     this._transitioning.set(false);
//   }

//   private resetRound(s: GameState): GameState {
//     return {
//       ...s,
//       revealed: [],
//       roundPoints: 0,
//       strikes: 0,
//       timerSeconds: GAME_CONFIG.timerSeconds,
//       timerRunning: false,
//     };
//   }

//   private tick(): void {
//     const seconds = Math.max(0, this._state().timerSeconds - 1);
//     const finished = seconds === 0;
//     if (finished) this.stopTimerLoop();
//     this.commit((s) => ({ ...s, timerSeconds: seconds, timerRunning: !finished }));
//     if (finished) this.emit({ kind: 'timeUp' });
//   }

//   private stopTimerLoop(): void {
//     if (this.timerId !== undefined) {
//       clearInterval(this.timerId);
//       this.timerId = undefined;
//     }
//   }

//   /** Aplica un cambio de estado y lo publica a las demás vistas. */
//   private commit(update: (s: GameState) => GameState): void {
//     this._state.update(update);
//     this.publish();
//   }

//   private publish(): void {
//     this.sync.send({ type: 'STATE', state: this._state() });
//   }

//   private emit(event: GameEvent): void {
//     this.sync.send({ type: 'EVENT', event });
//   }

//   private handleMessage(msg: SyncMessage): void {
//     switch (msg.type) {
//       case 'REQUEST_STATE':
//         if (this.isHost) this.publish();
//         break;
//       case 'STATE':
//         if (this.role === 'viewer') this._state.set(msg.state);
//         break;
//       case 'EVENT':
//         if (this.role === 'viewer') this.eventsSubject.next(msg.event);
//         break;
//     }
//   }
// }




import { Injectable, computed, inject, signal } from '@angular/core';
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
  SyncMessage,
  TeamId,
} from '../models/game.models';
import { QuestionsRepository } from './questions.repository';
import { SyncService } from './sync.service';

const createInitialState = (): GameState => ({
  deck: null,
  questionIndex: 0,
  revealed: [],
  scores: { A: 0, B: 0 },
  teamNames: { ...GAME_CONFIG.defaultTeamNames },
  roundPoints: 0,
  strikes: 0,
  timerSeconds: GAME_CONFIG.timerSeconds,
  timerRunning: false,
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
  private readonly _transitioning = signal(false);
  private readonly eventsSubject = new Subject<GameEvent>();

  private role: Role | null = null;
  private unlisten?: () => void;
  private timerId?: ReturnType<typeof setInterval>;
  private transitionTimeout?: ReturnType<typeof setTimeout>;

  // ── Lectura ───────────────────────────────────────────────
  readonly state = this._state.asReadonly();
  readonly loadStatus = this._loadStatus.asReadonly();
  readonly connectionStatus = this.sync.status;
  /** true mientras se voltean las tarjetas antes de cambiar de pregunta (solo presentador). */
  readonly transitioning = this._transitioning.asReadonly();
  /** Eventos efímeros (reveal/strike/timeUp) recibidos del presentador. */
  readonly events$ = this.eventsSubject.asObservable();

  private readonly deck = computed(() => this._state().deck);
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
  readonly strikesMaxed = computed(() => this._state().strikes >= GAME_CONFIG.maxStrikes);
  private readonly revealedSet = computed(() => new Set(this._state().revealed));
  readonly timerLabel = computed(() => {
    const s = this._state().timerSeconds;
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  });

  constructor() {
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

  isRevealed(index: number): boolean {
    return this.revealedSet().has(index);
  }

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
  /** Elegir un mazo inicia una partida nueva (conserva los nombres de equipo). */
  selectDeck(deck: string): void {
    if (!this.isHost || this._transitioning()) return;
    this.stopTimerLoop();
    this.commit((s) => ({ ...createInitialState(), teamNames: s.teamNames, deck }));
  }

  reveal(index: number): void {
    if (
      !this.isHost ||
      this._transitioning() ||
      index < 0 ||
      index >= this.answers().length ||
      this.isRevealed(index)
    ) {
      return;
    }
    const puntos = this.answers()[index].puntos;
    this.commit((s) => ({
      ...s,
      revealed: [...s.revealed, index],
      roundPoints: s.roundPoints + puntos,
    }));
    this.emit({ kind: 'reveal', index });
  }

  /** Suma los puntos acumulados de la ronda al equipo y los reinicia a 0. */
  assignPoints(team: TeamId): void {
    if (!this.isHost || this._state().roundPoints === 0) return;
    this.commit((s) => ({
      ...s,
      scores: { ...s.scores, [team]: s.scores[team] + s.roundPoints },
      roundPoints: 0,
    }));
  }

  /** Cambia el nombre del equipo (se refleja en el board en tiempo real). */
  renameTeam(team: TeamId, name: string): void {
    if (!this.isHost) return;
    const value = name.slice(0, GAME_CONFIG.maxTeamNameLength);
    this.commit((s) => ({ ...s, teamNames: { ...s.teamNames, [team]: value } }));
  }

  strike(): void {
    if (!this.isHost || this.strikesMaxed()) return;
    this.commit((s) => ({ ...s, strikes: s.strikes + 1 }));
    this.emit({ kind: 'strike', count: this._state().strikes });
  }

  /** Limpia respuestas, puntos de ronda, strikes y temporizador. Conserva puntajes y nombres. */
  clearBoard(): void {
    if (!this.isHost) return;
    this.stopTimerLoop();
    this.commit((s) => this.resetRound(s));
  }

  nextQuestion(): void {
    this.goToQuestion(this._state().questionIndex + 1);
  }

  previousQuestion(): void {
    this.goToQuestion(this._state().questionIndex - 1);
  }

  startTimer(): void {
    const { timerRunning, timerSeconds } = this._state();
    if (!this.isHost || timerRunning || timerSeconds <= 0) return;
    this.commit((s) => ({ ...s, timerRunning: true }));
    this.timerId = setInterval(() => this.tick(), 1000);
  }

  pauseTimer(): void {
    if (!this.isHost) return;
    this.stopTimerLoop();
    this.commit((s) => ({ ...s, timerRunning: false }));
  }

  resetTimer(): void {
    if (!this.isHost) return;
    this.stopTimerLoop();
    this.commit((s) => ({ ...s, timerSeconds: GAME_CONFIG.timerSeconds, timerRunning: false }));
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
   * 1) Se voltean las tarjetas y se resetean los marcadores temporales (la pregunta actual sigue activa).
   * 2) Al terminar la animación se cambia el índice y se notifica a las demás vistas.
   */
  private goToQuestion(target: number): void {
    if (!this.isHost || this._transitioning() || target < 0 || target >= this._questions().length) {
      return;
    }

    this.stopTimerLoop();
    this._transitioning.set(true);
    this.commit((s) => this.resetRound(s));

    this.transitionTimeout = setTimeout(() => {
      this.transitionTimeout = undefined;
      this.commit((s) => ({ ...this.resetRound(s), questionIndex: target }));
      this._transitioning.set(false);
    }, GAME_CONFIG.questionChangeDelayMs);
  }

  private cancelTransition(): void {
    clearTimeout(this.transitionTimeout);
    this.transitionTimeout = undefined;
    this._transitioning.set(false);
  }

  private resetRound(s: GameState): GameState {
    return {
      ...s,
      revealed: [],
      roundPoints: 0,
      strikes: 0,
      timerSeconds: GAME_CONFIG.timerSeconds,
      timerRunning: false,
    };
  }

  private tick(): void {
    const seconds = Math.max(0, this._state().timerSeconds - 1);
    const finished = seconds === 0;
    if (finished) this.stopTimerLoop();
    this.commit((s) => ({ ...s, timerSeconds: seconds, timerRunning: !finished }));
    if (finished) this.emit({ kind: 'timeUp' });
  }

  private stopTimerLoop(): void {
    if (this.timerId !== undefined) {
      clearInterval(this.timerId);
      this.timerId = undefined;
    }
  }

  /** Aplica un cambio de estado y lo publica a las demás vistas. */
  private commit(update: (s: GameState) => GameState): void {
    this._state.update(update);
    this.publish();
  }

  private publish(): void {
    this.sync.send({ type: 'STATE', state: this._state() });
  }

  private emit(event: GameEvent): void {
    this.sync.send({ type: 'EVENT', event });
  }

  /** Al (re)autenticarse, el host retoma el estado guardado en el servidor, si existe. */
  private adopt(snapshot: GameState | null): void {
    this.stopTimerLoop();
    this.commit((s) => (snapshot ? { ...snapshot, timerRunning: false } : s));
  }

  private handleMessage(msg: SyncMessage): void {
    switch (msg.type) {
      case 'AUTH_OK':
        if (this.isHost) this.adopt(msg.state);
        break;
      case 'STATE':
        if (this.role === 'viewer') this._state.set(msg.state);
        break;
      case 'EVENT':
        if (this.role === 'viewer') this.eventsSubject.next(msg.event);
        break;
    }
  }
}