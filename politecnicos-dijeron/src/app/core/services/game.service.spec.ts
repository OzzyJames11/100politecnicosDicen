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
      expect(game.round().roundPoints).toBe(30);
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
