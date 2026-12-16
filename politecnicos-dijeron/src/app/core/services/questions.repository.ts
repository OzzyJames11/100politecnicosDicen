import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Pregunta } from '../models/game.models';

const DECKS_URL = '/api/decks';

@Injectable({ providedIn: 'root' })
export class QuestionsRepository {
  private readonly http = inject(HttpClient);

  decks(): Observable<string[]> {
    return this.http.get<string[]>(DECKS_URL);
  }

  load(deck: string): Observable<readonly Pregunta[]> {
    return this.http.get<Pregunta[]>(`${DECKS_URL}/${encodeURIComponent(deck)}/questions`);
  }
}
