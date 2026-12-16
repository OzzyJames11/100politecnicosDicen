import { TestBed } from '@angular/core/testing';
import { AudioService } from './audio.service';

/** Sustituto de HTMLAudioElement: un sonido de 7 s ya cargado. */
class FakeAudio {
  duration = 7;
  currentTime = 0;
  paused = true;
  plays = 0;
  rejectWith: unknown = null;

  play(): Promise<void> {
    this.plays++;
    if (this.rejectWith) return Promise.reject(this.rejectWith);
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
}

describe('AudioService.playUntilEnd', () => {
  let service: AudioService;
  let timer: FakeAudio;

  beforeEach(() => {
    const created = new Map<string, FakeAudio>();
    vi.stubGlobal(
      'Audio',
      class {
        constructor(src: string) {
          const audio = new FakeAudio();
          created.set(src, audio);
          return audio;
        }
      },
    );
    service = TestBed.inject(AudioService);
    timer = created.get('assets/sounds/timer.mp3')!;
  });

  afterEach(() => vi.unstubAllGlobals());

  it('espera a que falte lo que dura el sonido', () => {
    service.playUntilEnd('timer', 10_000);
    expect(timer.paused).toBe(true);
    service.playUntilEnd('timer', 7_000);
    expect(timer.paused).toBe(false);
    expect(timer.currentTime).toBe(0);
  });

  it('con menos tiempo empieza por la parte final', () => {
    service.playUntilEnd('timer', 3_000);
    expect(timer.currentTime).toBe(4);
    expect(timer.paused).toBe(false);
  });

  it('se calla al detenerse y retoma donde corresponde', () => {
    service.playUntilEnd('timer', 5_000);
    service.playUntilEnd('timer', null);
    expect(timer.paused).toBe(true);
    service.playUntilEnd('timer', 4_000);
    expect(timer.currentTime).toBe(3);
    expect(timer.plays).toBe(2);
  });

  it('solo corrige la posición si se desfasa', () => {
    service.playUntilEnd('timer', 5_000);
    service.playUntilEnd('timer', 4_800);
    expect(timer.currentTime).toBe(2);
    service.playUntilEnd('timer', 1_000);
    expect(timer.currentTime).toBe(6);
    expect(timer.plays).toBe(1);
  });

  it('no insiste si el navegador lo bloquea ni falla si falta el archivo', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    timer.rejectWith = new Error('bloqueado');
    service.playUntilEnd('timer', 5_000);
    await Promise.resolve();
    await Promise.resolve();
    service.playUntilEnd('timer', 4_900);
    expect(timer.plays).toBe(1);

    timer.duration = NaN;
    service.playUntilEnd('timer', null);
    service.playUntilEnd('timer', 4_000);
    expect(timer.plays).toBe(1);
  });
});
