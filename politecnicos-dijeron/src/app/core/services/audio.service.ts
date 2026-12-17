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

  /** Web Audio para los sonidos de cuenta; se crea al primer uso (null si no hay soporte). */
  private ctx?: AudioContext | null;
  private readonly buffers = new Map<SoundId, AudioBuffer | null | 'loading'>();
  private readonly countdowns = new Map<
    SoundId,
    { source: AudioBufferSourceNode; endsAt: number }
  >();

  /** true cuando el usuario ya interactuó con la página (política de autoplay). */
  readonly unlocked = signal(false);

  constructor() {
    // Precarga: evita retraso en la primera reproducción.
    SOUND_IDS.forEach((id) => this.get(id));
    this.buffer('timer');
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
   *
   * Usa Web Audio y no <audio>: Safari reporta `currentTime` de un MP3 con retraso e
   * impreciso, así que con <audio> el desfase parecía grande en cada actualización y el
   * sonido se reposicionaba una y otra vez (sonaba entrecortado). Con Web Audio el
   * arranque es exacto y el reloj del contexto es fiable en todos los navegadores.
   */
  playUntilEnd(id: SoundId, remainingMs: number | null): void {
    if (remainingMs === null) {
      this.stopCountdown(id);
      return;
    }
    const ctx = this.context();
    const buffer = this.buffer(id);
    if (!ctx || !buffer) return; // sin Web Audio o el archivo aún carga (o no existe)
    const remaining = remainingMs / 1000;
    const offset = buffer.duration - remaining;
    const current = this.countdowns.get(id);
    if (offset < 0) {
      this.stopCountdown(id); // aún no toca
    } else if (current) {
      const expectedEnd = ctx.currentTime + remaining;
      if (Math.abs(current.endsAt - expectedEnd) > MAX_DRIFT_S) {
        this.stopCountdown(id);
        this.startCountdown(ctx, id, buffer, offset, remaining);
      }
    } else if (remaining > MIN_TAIL_S && ctx.state === 'running') {
      this.startCountdown(ctx, id, buffer, offset, remaining);
    }
  }

  /** Invocar desde un gesto del usuario (click) para habilitar audio sin interacción posterior. */
  unlock(): void {
    // Safari solo deja arrancar un AudioContext dentro de un gesto del usuario.
    this.context()
      ?.resume()
      .catch(() => undefined);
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
      this.unlocked.set(true);
    });
  }

  private startCountdown(
    ctx: AudioContext,
    id: SoundId,
    buffer: AudioBuffer,
    offset: number,
    remaining: number,
  ): void {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = this.volumeOf(id);
    source.connect(gain).connect(ctx.destination);
    source.onended = () => {
      if (this.countdowns.get(id)?.source === source) this.countdowns.delete(id);
    };
    source.start(0, offset);
    this.countdowns.set(id, { source, endsAt: ctx.currentTime + remaining });
  }

  private stopCountdown(id: SoundId): void {
    const current = this.countdowns.get(id);
    if (!current) return;
    this.countdowns.delete(id);
    current.source.onended = null;
    current.source.stop();
  }

  private context(): AudioContext | null {
    if (this.ctx === undefined) {
      this.ctx = typeof AudioContext === 'function' ? new AudioContext() : null;
    }
    return this.ctx;
  }

  /** Devuelve el sonido decodificado; la primera vez lo empieza a cargar y devuelve null. */
  private buffer(id: SoundId): AudioBuffer | null {
    const cached = this.buffers.get(id);
    if (cached !== undefined) return cached === 'loading' ? null : cached;
    const ctx = this.context();
    if (!ctx) return null;
    this.buffers.set(id, 'loading');
    fetch(GAME_CONFIG.sounds[id].src)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .then((decoded) => this.buffers.set(id, decoded))
      .catch((err: unknown) => {
        this.buffers.set(id, null);
        console.warn(`[Audio] No se pudo cargar "${id}"`, err);
      });
    return null;
  }

  private volumeOf(id: SoundId): number {
    return clamp01(GAME_CONFIG.sounds[id].volume * GAME_CONFIG.masterVolume);
  }

  private get(id: SoundId): HTMLAudioElement {
    let audio = this.cache.get(id);
    if (!audio) {
      const { src } = GAME_CONFIG.sounds[id];
      audio = new Audio(src);
      audio.preload = 'auto';
      audio.volume = this.volumeOf(id);
      this.cache.set(id, audio);
    }
    return audio;
  }
}
