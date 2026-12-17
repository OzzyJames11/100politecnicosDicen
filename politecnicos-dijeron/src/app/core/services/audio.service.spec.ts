import { TestBed } from '@angular/core/testing';
import { AudioService } from './audio.service';

/** Sustituto mínimo de HTMLAudioElement (los sonidos de un solo golpe). */
class FakeAudio {
  currentTime = 0;
  muted = false;
  play(): Promise<void> {
    return Promise.resolve();
  }
  pause(): void {}
}

class FakeSource {
  buffer: { duration: number } | null = null;
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stopped = false;
  connect<T>(node: T): T {
    return node;
  }
  start(_when: number, offset: number): void {
    this.startedAt = offset;
  }
  stop(): void {
    this.stopped = true;
  }
}

/** Sustituto de AudioContext: un sonido de 7 s y un reloj que el test controla. */
class FakeContext {
  static last: FakeContext;
  currentTime = 0;
  state: AudioContextState = 'running';
  destination = {};
  sources: FakeSource[] = [];
  constructor() {
    FakeContext.last = this;
  }
  createBufferSource(): FakeSource {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
  createGain() {
    return { gain: { value: 1 }, connect: <T>(node: T) => node };
  }
  decodeAudioData(): Promise<{ duration: number }> {
    return Promise.resolve({ duration: 7 });
  }
  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }
  get playing(): FakeSource[] {
    return this.sources.filter((s) => !s.stopped);
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve));

describe('AudioService.playUntilEnd', () => {
  let service: AudioService;
  let ctx: FakeContext;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('AudioContext', FakeContext);
    fetchMock = vi.fn(() =>
      Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }),
    );
    vi.stubGlobal('fetch', fetchMock);
    service = TestBed.inject(AudioService);
    ctx = FakeContext.last;
    await flush(); // termina de decodificar timer.mp3
  });

  afterEach(() => vi.unstubAllGlobals());

  it('precarga el sonido del reloj', () => {
    expect(fetchMock).toHaveBeenCalledWith('assets/sounds/timer.mp3');
  });

  it('espera a que falte lo que dura el sonido', () => {
    service.playUntilEnd('timer', 10_000);
    expect(ctx.sources).toHaveLength(0);
    service.playUntilEnd('timer', 7_000);
    expect(ctx.playing).toHaveLength(1);
    expect(ctx.sources[0].startedAt).toBe(0);
  });

  it('con menos tiempo empieza por la parte final', () => {
    service.playUntilEnd('timer', 3_000);
    expect(ctx.sources[0].startedAt).toBe(4);
  });

  it('no reinicia el sonido en cada actualización de la cuenta', () => {
    service.playUntilEnd('timer', 5_000);
    for (let ms = 4_900; ms > 0; ms -= 100) {
      ctx.currentTime = (5_000 - ms) / 1000;
      service.playUntilEnd('timer', ms);
    }
    expect(ctx.sources).toHaveLength(1);
  });

  it('se calla al detenerse y retoma donde corresponde', () => {
    service.playUntilEnd('timer', 5_000);
    service.playUntilEnd('timer', null);
    expect(ctx.playing).toHaveLength(0);
    ctx.currentTime = 10;
    service.playUntilEnd('timer', 4_000);
    expect(ctx.playing).toHaveLength(1);
    expect(ctx.sources[1].startedAt).toBe(3);
  });

  it('se recoloca si la cuenta salta', () => {
    service.playUntilEnd('timer', 5_000);
    ctx.currentTime = 0.1;
    service.playUntilEnd('timer', 2_000);
    expect(ctx.sources[0].stopped).toBe(true);
    expect(ctx.sources[1].startedAt).toBe(5);
  });

  it('no suena mientras el navegador no habilite el audio', () => {
    ctx.state = 'suspended';
    service.playUntilEnd('timer', 5_000);
    expect(ctx.sources).toHaveLength(0);
    service.unlock();
    service.playUntilEnd('timer', 4_900);
    expect(ctx.playing).toHaveLength(1);
  });

  it('no falla si falta el archivo', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fetchMock.mockImplementation(() => Promise.resolve({ ok: false, status: 404 }));
    TestBed.resetTestingModule();
    service = TestBed.inject(AudioService);
    ctx = FakeContext.last;
    await flush();
    service.playUntilEnd('timer', 5_000);
    expect(ctx.sources).toHaveLength(0);
  });
});
