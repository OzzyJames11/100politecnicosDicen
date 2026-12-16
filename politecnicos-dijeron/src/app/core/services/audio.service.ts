import { Injectable, signal } from '@angular/core';
import { GAME_CONFIG, SoundId } from '../config/game.config';

const SOUND_IDS = Object.keys(GAME_CONFIG.sounds) as SoundId[];
/** Desfase máximo entre el sonido y la cuenta antes de corregirlo, en segundos. */
const MAX_DRIFT_S = 0.5;
/** Si queda menos que esto ya no vale la pena arrancar el sonido, en segundos. */
const MIN_TAIL_S = 0.15;
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

@Injectable({ providedIn: 'root' })
export class AudioService {
  private readonly cache = new Map<SoundId, HTMLAudioElement>();

  /** Sonidos de cuenta que el navegador rechazó: no se reintentan en cada actualización. */
  private readonly blocked = new Set<SoundId>();

  /** true cuando el usuario ya interactuó con la página (política de autoplay). */
  readonly unlocked = signal(false);

  constructor() {
    // Precarga: evita retraso en la primera reproducción.
    SOUND_IDS.forEach((id) => this.get(id));
  }

  play(id: SoundId): void {
    const audio = this.get(id);
    audio.currentTime = 0;
    audio.play().catch((err) => console.warn(`[Audio] No se pudo reproducir "${id}"`, err));
  }

  /**
   * Reproduce el sonido de forma que termine cuando la cuenta llegue a 0: si falta más de lo
   * que dura, espera; si falta menos, empieza por la parte final. Se llama en cada cambio
   * de la cuenta; `null` (detenida) lo silencia.
   */
  playUntilEnd(id: SoundId, remainingMs: number | null): void {
    const audio = this.get(id);
    if (remainingMs === null) {
      this.blocked.delete(id);
      audio.pause();
      return;
    }
    const remaining = remainingMs / 1000;
    const position = audio.duration - remaining;
    if (!(position >= 0)) {
      audio.pause(); // aún no toca (o el archivo no está: duración NaN)
    } else if (!audio.paused) {
      if (Math.abs(audio.currentTime - position) > MAX_DRIFT_S) audio.currentTime = position;
    } else if (remaining > MIN_TAIL_S && !this.blocked.has(id)) {
      audio.currentTime = position;
      audio.play().catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return; // se pausó antes de sonar
        this.blocked.add(id);
        console.warn(`[Audio] No se pudo reproducir "${id}"`, err);
      });
    }
  }

  /** Invocar desde un gesto del usuario (click) para habilitar audio sin interacción posterior. */
  unlock(): void {
    const probes = SOUND_IDS.map(async (id) => {
      const audio = this.get(id);
      audio.muted = true;
      try {
        await audio.play();
        audio.pause();
        audio.currentTime = 0;
      } finally {
        audio.muted = false;
      }
    });
    // El click ya otorga activación de usuario aunque falte algún archivo.
    Promise.allSettled(probes).then(() => {
      this.blocked.clear();
      this.unlocked.set(true);
    });
  }

  private get(id: SoundId): HTMLAudioElement {
    let audio = this.cache.get(id);
    if (!audio) {
      const { src, volume } = GAME_CONFIG.sounds[id];
      audio = new Audio(src);
      audio.preload = 'auto';
      audio.volume = clamp01(volume * GAME_CONFIG.masterVolume);
      this.cache.set(id, audio);
    }
    return audio;
  }
}