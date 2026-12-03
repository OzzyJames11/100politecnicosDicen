// import { HttpClient } from '@angular/common/http';
// import { Injectable, inject } from '@angular/core';
// import { Observable, map } from 'rxjs';
// import { GAME_CONFIG } from '../config/game.config';
// import { Corpus, Pregunta, Respuesta } from '../models/game.models';

// const isObject = (value: unknown): value is Record<string, unknown> =>
//   typeof value === 'object' && value !== null;

// const isRespuesta = (value: unknown): value is Respuesta =>
//   isObject(value) && typeof value['texto'] === 'string' && Number.isFinite(value['puntos']);

// const isPregunta = (value: unknown): value is Pregunta =>
//   isObject(value) &&
//   typeof value['id'] === 'number' &&
//   typeof value['pregunta'] === 'string' &&
//   Array.isArray(value['respuestas']) &&
//   value['respuestas'].length > 0 &&
//   value['respuestas'].every(isRespuesta);

// const isCorpus = (value: unknown): value is Corpus =>
//   isObject(value) &&
//   Array.isArray(value['preguntas']) &&
//   value['preguntas'].length > 0 &&
//   value['preguntas'].every(isPregunta);

// /** Única responsabilidad: obtener y validar el corpus de preguntas. */
// @Injectable({ providedIn: 'root' })
// export class QuestionsRepository {
//   private readonly http = inject(HttpClient);

//   load(url: string = GAME_CONFIG.questionsUrl): Observable<readonly Pregunta[]> {
//     return this.http.get<unknown>(url).pipe(
//       map((data) => {
//         if (!isCorpus(data)) throw new Error(`Formato inválido en "${url}"`);
//         return data.preguntas;
//       }),
//     );
//   }
// }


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