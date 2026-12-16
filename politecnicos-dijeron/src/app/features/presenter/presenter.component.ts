import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { GAME_CONFIG } from '../../core/config/game.config';
import { TEAMS } from '../../core/data/teams.config';
import { TeamId } from '../../core/models/game.models';
import { GameService } from '../../core/services/game.service';
import { QuestionsRepository } from '../../core/services/questions.repository';

/** Segundos que suman o restan los botones del temporizador. */
const TIMER_STEP = 5;

/** Lee un entero ≥ 0 de un campo de texto; null si no es válido. */
const readInteger = (input: HTMLInputElement): number | null => {
  const text = input.value.trim();
  return /^\d{1,5}$/.test(text) ? Number(text) : null;
};

/** Vista del presentador (mobile-first): pantalla de PIN + controles del juego. */
@Component({
  selector: 'app-presenter',
  imports: [RouterLink],
  templateUrl: './presenter.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PresenterComponent {
  protected readonly game = inject(GameService);
  protected readonly teams = TEAMS;
  protected readonly maxStrikes = GAME_CONFIG.maxStrikes;
  protected readonly timerStep = TIMER_STEP;
  protected readonly maxNameLength = GAME_CONFIG.maxTeamNameLength;
  protected readonly decks = toSignal(inject(QuestionsRepository).decks(), {
    initialValue: [] as string[],
  });

  protected readonly status = this.game.connectionStatus;
  protected readonly pin = signal('');
  protected readonly locked = signal(true);
  protected readonly pinDenied = computed(() => this.status() === 'denied');
  protected readonly connecting = computed(() => this.locked() && this.status() === 'connecting');

  /** Cambios de puntaje, del más reciente al más antiguo. */
  protected readonly history = computed(() => [...this.game.state().history].reverse());
  protected readonly allVisible = computed(() =>
    this.game.answers().every((_, i) => this.game.isRevealed(i)),
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => this.game.disconnect());
    effect(() => {
      if (this.status() === 'open') this.locked.set(false);
    });
  }

  protected onPinInput(event: Event): void {
    this.pin.set((event.target as HTMLInputElement).value);
  }

  protected onUnlock(event: Event): void {
    event.preventDefault();
    const pin = this.pin().trim();
    if (pin) this.game.connect('host', pin);
  }

  protected onSelectDeck(event: Event): void {
    const select = event.target as HTMLSelectElement;
    if (this.confirmNewGame()) this.game.selectDeck(select.value);
    else select.value = this.game.state().deck ?? '';
  }

  protected onNewGame(): void {
    if (this.confirmNewGame()) this.game.newGame();
  }

  private confirmNewGame(): boolean {
    return (
      !this.game.inProgress() ||
      confirm('Se empezará una partida nueva con los puntajes en 0. ¿Continuar?')
    );
  }

  protected onSelectQuestion(event: Event): void {
    this.game.goToQuestion(Number((event.target as HTMLSelectElement).value));
  }

  protected onShowMissed(): void {
    const pending = this.game.roundPoints();
    if (
      pending === 0 ||
      confirm(`Aún no asignas los ${pending} puntos en juego. ¿Mostrar las respuestas faltantes?`)
    ) {
      this.game.showMissed();
    }
  }

  protected onScore(team: TeamId, event: Event): void {
    const input = event.target as HTMLInputElement;
    const score = readInteger(input);
    if (score !== null) this.game.setScore(team, score);
    input.value = String(this.game.state().scores[team]);
  }

  protected onTimerDuration(event: Event): void {
    const input = event.target as HTMLInputElement;
    const seconds = readInteger(input);
    if (seconds !== null) this.game.setTimerDuration(seconds);
    // Refleja el valor aplicado (o el anterior, si lo escrito no era válido).
    input.value = String(this.game.state().timerDuration);
  }

  protected onRename(team: TeamId, event: Event): void {
    this.game.renameTeam(team, (event.target as HTMLInputElement).value);
  }
}
