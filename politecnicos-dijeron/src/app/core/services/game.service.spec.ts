import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { GAME_CONFIG } from '../config/game.config';
import { GameEvent, GameState, Pregunta, SyncMessage } from '../models/game.models';
import { GameService } from './game.service';
import { QuestionsRepository } from './questions.repository';
import { SyncService } from './sync.service';

const QUESTIONS: Pregunta[] = [1, 2, 3].map((id) => ({
  id,
  pregunta: `Pregunta ${id}`,
  respuestas: [40, 30, 20, 10].map((puntos) => ({ texto: `R${puntos}`, puntos })),
}));

/** Transporte falso: guarda lo enviado y permite simular mensajes del servidor. */
class FakeSync {
  readonly sent: SyncMessage[] = [];
  readonly status = () => 'open';
  private handler: (message: SyncMessage) => void = () => undefined;

  connect(): void {}
  disconnect(): void {}
  send(message: SyncMessage): void {
    this.sent.push(structuredClone(message));
  }
  listen(handler: (message: SyncMessage) => void): () => void {
    this.handler = handler;
    return () => undefined;
  }
  receive(message: SyncMessage): void {
    this.handler(message);
  }
  get events(): GameEvent[] {
    return this.sent.flatMap((m) => (m.type === 'EVENT' ? [m.event] : []));
  }
}

describe('GameService (presentador)', () => {
  let game: GameService;
  let sync: FakeSync;

  const goTo = (index: number): void => {
    game.goToQuestion(index);
    vi.advanceTimersByTime(GAME_CONFIG.questionChangeDelayMs);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    sync = new FakeSync();
    TestBed.configureTestingModule({
      providers: [
        { provide: SyncService, useValue: sync },
        { provide: QuestionsRepository, useValue: { load: () => of(QUESTIONS) } },
      ],
    });
    game = TestBed.inject(GameService);
    game.connect('host', 'pin');
    game.selectDeck('Partida_01');
    TestBed.tick();
  });

  afterEach(() => vi.useRealTimers());

  describe('navegación', () => {
    it('salta a cualquier pregunta y al volver conserva lo jugado', () => {
      game.reveal(1);
      game.strike();
      goTo(2);
      expect(game.questionNumber()).toBe(3);
      expect(game.round().revealed).toEqual([]);
      expect(game.round().strikes).toBe(0);

      goTo(0);
      expect(game.round().revealed).toEqual([1]);
      expect(game.round().strikes).toBe(1);
      expect(game.roundPoints()).toBe(30);
    });

    it('oculta las tarjetas mientras cambia de pregunta', () => {
      game.reveal(0);
      game.goToQuestion(1);
      expect(game.transitioning()).toBe(true);
      expect(game.isRevealed(0)).toBe(false);
    });

    it('ignora destinos fuera de rango', () => {
      goTo(99);
      goTo(-1);
      expect(game.questionNumber()).toBe(1);
    });
  });

  describe('puntajes', () => {
    it('solo suma las respuestas acertadas y solo al asignarlas', () => {
      game.reveal(0);
      game.reveal(1);
      expect(game.state().scores).toEqual({ A: 0, B: 0 });

      game.showMissed();
      expect(game.isRevealed(3)).toBe(true);
      expect(game.isMissed(3)).toBe(true);
      expect(game.roundPoints()).toBe(70);

      game.assignPoints('B');
      expect(game.state().scores).toEqual({ A: 0, B: 70 });
      expect(game.roundPoints()).toBe(0);
    });

    it('lo revelado después de asignar no suma, ni al volver a la pregunta ni al limpiarla', () => {
      game.reveal(0);
      game.assignPoints('A');
      game.reveal(1);
      expect(game.isMissed(1)).toBe(true);
      game.assignPoints('B');

      goTo(1);
      goTo(0);
      expect(game.isRevealed(0)).toBe(true);
      game.clearBoard();
      game.reveal(0);
      game.assignPoints('B');
      expect(game.state().scores).toEqual({ A: 40, B: 0 });
    });

    it('deshacer devuelve los puntos a la pregunta para darlos al otro equipo', () => {
      game.reveal(0);
      game.assignPoints('A');
      game.reveal(1);
      game.undoScore();
      expect(game.state().scores).toEqual({ A: 0, B: 0 });
      expect(game.roundPoints()).toBe(40);
      game.assignPoints('B');
      expect(game.state().scores).toEqual({ A: 0, B: 40 });
    });

    it('permite escribir el puntaje y deshacer la corrección', () => {
      game.setScore('A', 120);
      game.setScore('A', 100);
      expect(game.state().scores.A).toBe(100);
      expect(game.state().history.map((e) => e.points)).toEqual([120, -20]);
      game.undoScore();
      expect(game.state().scores.A).toBe(120);
      game.setScore('A', -5);
      expect(game.state().scores.A).toBe(120);
    });
  });

  describe('recuperación de la partida', () => {
    const saved = (changes: Partial<GameState>): GameState => ({ ...game.state(), ...changes });

    it('retoma la partida guardada en el servidor, con el temporizador en marcha', () => {
      const state = saved({ gameId: 'otra', scores: { A: 50, B: 20 }, timerRunning: true });
      sync.receive({ type: 'AUTH_OK', state, ageMs: 4_000 });
      expect(game.state().scores).toEqual({ A: 50, B: 20 });
      expect(game.timerSeconds()).toBe(6);
      expect(game.state().timerRunning).toBe(true);
    });

    it('tras un corte conserva lo hecho sin conexión', () => {
      const before = saved({});
      game.reveal(0);
      game.assignPoints('A');
      sync.receive({ type: 'AUTH_OK', state: before });
      expect(game.state().scores.A).toBe(40);
    });

    it('una partida nueva tiene otro id, puntajes en 0 y los mismos nombres', () => {
      const { gameId } = game.state();
      game.renameTeam('A', 'Sistemas');
      game.reveal(0);
      game.assignPoints('A');
      vi.advanceTimersByTime(1);
      game.newGame();
      expect(game.state().gameId).not.toBe(gameId);
      expect(game.state().scores).toEqual({ A: 0, B: 0 });
      expect(game.inProgress()).toBe(false);
      expect(game.teamName('A')).toBe('Sistemas');
    });
  });

  describe('temporizador', () => {
    it('dura 10 s por defecto y se detiene en 0', () => {
      expect(game.timerSeconds()).toBe(10);
      game.startTimer();
      vi.advanceTimersByTime(9_000);
      expect(game.timerSeconds()).toBe(1);
      vi.advanceTimersByTime(1_000);
      expect(game.timerSeconds()).toBe(0);
      expect(game.state().timerRunning).toBe(false);
    });

    it('conserva la duración elegida al reiniciar, cambiar de pregunta y de mazo', () => {
      game.setTimerDuration(25);
      game.startTimer();
      vi.advanceTimersByTime(3_000);
      game.resetTimer();
      expect(game.timerSeconds()).toBe(25);
      goTo(1);
      expect(game.timerSeconds()).toBe(25);
      game.selectDeck('Partida_02');
      expect(game.timerSeconds()).toBe(25);
    });

    it('limita la duración y no la cambia mientras corre', () => {
      game.setTimerDuration(0);
      expect(game.state().timerDuration).toBe(GAME_CONFIG.timerMinSeconds);
      game.setTimerDuration(9_999);
      expect(game.state().timerDuration).toBe(GAME_CONFIG.timerMaxSeconds);
      game.startTimer();
      game.setTimerDuration(10);
      expect(game.state().timerDuration).toBe(GAME_CONFIG.timerMaxSeconds);
    });
  });

  describe('strikes', () => {
    it('el strike de duelo se anuncia sin consumir los del equipo', () => {
      game.duelStrike();
      expect(sync.events).toEqual([{ kind: 'strike', count: 1 }]);
      expect(game.round().strikes).toBe(0);

      for (let i = 0; i < 4; i++) game.strike();
      expect(game.round().strikes).toBe(3);
      expect(game.strikesMaxed()).toBe(true);
    });

    it('se pueden reiniciar sin perder las respuestas reveladas', () => {
      game.reveal(0);
      game.strike();
      game.resetStrikes();
      expect(game.round().strikes).toBe(0);
      expect(game.round().revealed).toEqual([0]);
    });
  });
});

describe('GameService (tablero)', () => {
  let game: GameService;
  let sync: FakeSync;
  let events: GameEvent[];

  const receive = (changes: Partial<GameState>, ageMs?: number): void =>
    sync.receive({ type: 'STATE', state: { ...game.state(), ...changes }, ageMs });

  beforeEach(() => {
    vi.useFakeTimers();
    sync = new FakeSync();
    TestBed.configureTestingModule({
      providers: [
        { provide: SyncService, useValue: sync },
        { provide: QuestionsRepository, useValue: { load: () => of(QUESTIONS) } },
      ],
    });
    game = TestBed.inject(GameService);
    events = [];
    game.events$.subscribe((event) => events.push(event));
    game.connect('viewer');
  });

  afterEach(() => vi.useRealTimers());

  it('sigue la cuenta hasta 0 y suena una vez aunque el presentador no envíe nada más', () => {
    receive({ timerRemainingMs: 10_000, timerRunning: true });
    vi.advanceTimersByTime(6_000);
    expect(game.timerSeconds()).toBe(4);
    vi.advanceTimersByTime(4_000);
    expect(game.timerSeconds()).toBe(0);
    receive({ timerRemainingMs: 0, timerRunning: false });
    expect(events).toEqual([{ kind: 'timeUp' }]);
  });

  it('suena si el aviso del presentador llega antes que el fin de la cuenta local', () => {
    receive({ timerRemainingMs: 10_000, timerRunning: true });
    vi.advanceTimersByTime(9_980);
    receive({ timerRemainingMs: 0, timerRunning: false });
    vi.advanceTimersByTime(1_000);
    expect(events).toEqual([{ kind: 'timeUp' }]);
  });

  it('al volver de una suspensión se pone al día sin sonar tarde', () => {
    receive({ timerRemainingMs: 10_000, timerRunning: true });
    vi.setSystemTime(Date.now() + 7_000); // los timers no corrieron
    document.dispatchEvent(new Event('visibilitychange'));
    expect(game.timerSeconds()).toBe(3);
    vi.setSystemTime(Date.now() + 60_000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(game.timerSeconds()).toBe(0);
    expect(events).toEqual([]);
  });

  it('se detiene al pausar y descuenta la antigüedad del estado al conectarse', () => {
    receive({ timerRemainingMs: 10_000, timerRunning: true }, 3_000);
    expect(game.timerSeconds()).toBe(7);
    receive({ timerRemainingMs: 5_000, timerRunning: false });
    vi.advanceTimersByTime(3_000);
    expect(game.timerSeconds()).toBe(5);
    expect(events).toEqual([]);
  });
});
