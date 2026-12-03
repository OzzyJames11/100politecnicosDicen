// import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
// import { RouterLink } from '@angular/router';
// import { GAME_CONFIG } from '../../core/config/game.config';
// import { TEAMS } from '../../core/data/teams.config';
// import { TeamId } from '../../core/models/game.models';
// import { GameService } from '../../core/services/game.service';

// /** Vista del presentador: ve las respuestas y controla el juego. */
// @Component({
//   selector: 'app-presenter',
//   imports: [RouterLink],
//   templateUrl: './presenter.component.html',
//   changeDetection: ChangeDetectionStrategy.OnPush,
// })
// export class PresenterComponent {
//   protected readonly game = inject(GameService);
//   protected readonly teams = TEAMS;
//   protected readonly maxStrikes = GAME_CONFIG.maxStrikes;
//   protected readonly maxNameLength = GAME_CONFIG.maxTeamNameLength;

//   constructor() {
//     this.game.connect('host', inject(DestroyRef));
//   }

//   protected onRename(team: TeamId, event: Event): void {
//     this.game.renameTeam(team, (event.target as HTMLInputElement).value);
//   }
// }



import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { GAME_CONFIG } from '../../core/config/game.config';
import { TEAMS } from '../../core/data/teams.config';
import { TeamId } from '../../core/models/game.models';
import { GameService } from '../../core/services/game.service';
import { QuestionsRepository } from '../../core/services/questions.repository';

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
  protected readonly maxNameLength = GAME_CONFIG.maxTeamNameLength;
  protected readonly decks = toSignal(inject(QuestionsRepository).decks(), {
    initialValue: [] as string[],
  });

  protected readonly status = this.game.connectionStatus;
  protected readonly pin = signal('');
  protected readonly locked = signal(true);
  protected readonly pinDenied = computed(() => this.status() === 'denied');
  protected readonly connecting = computed(() => this.locked() && this.status() === 'connecting');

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
    const deck = (event.target as HTMLSelectElement).value;
    if (deck) this.game.selectDeck(deck);
  }

  protected onRename(team: TeamId, event: Event): void {
    this.game.renameTeam(team, (event.target as HTMLInputElement).value);
  }
}