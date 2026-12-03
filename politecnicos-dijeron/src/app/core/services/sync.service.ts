// import { Injectable, OnDestroy } from '@angular/core';
// import { SyncMessage } from '../models/game.models';

// /**
//  * Transporte entre vistas sobre BroadcastChannel (mismo origen y navegador).
//  * Su API pública (`send` / `listen`) es el punto de sustitución por un
//  * cliente WebSocket hacia FastAPI sin tocar GameService.
//  */
// @Injectable({ providedIn: 'root' })
// export class SyncService implements OnDestroy {
//   private static readonly CHANNEL_NAME = 'politecnicos-dijeron';

//   private readonly channel: BroadcastChannel | null =
//     typeof BroadcastChannel !== 'undefined'
//       ? new BroadcastChannel(SyncService.CHANNEL_NAME)
//       : null;

//   /** El emisor no recibe sus propios mensajes (semántica de BroadcastChannel). */
//   send(message: SyncMessage): void {
//     this.channel?.postMessage(message);
//   }

//   /** Registra un handler y devuelve la función para cancelar la suscripción. */
//   listen(handler: (message: SyncMessage) => void): () => void {
//     const listener = (e: MessageEvent<SyncMessage>) => handler(e.data);
//     this.channel?.addEventListener('message', listener);
//     return () => this.channel?.removeEventListener('message', listener);
//   }

//   ngOnDestroy(): void {
//     this.channel?.close();
//   }
// }


import { Injectable, OnDestroy, signal } from '@angular/core';
import { ConnectionStatus, SyncMessage } from '../models/game.models';

const WS_PATH = '/ws';
const RETRY_MS = 2000;
const CLOSE_UNAUTHORIZED = 4401;
const CLOSE_REPLACED = 4409;

/**
 * Transporte WebSocket hacia FastAPI. Sin PIN conecta como viewer;
 * con PIN conecta como host y se autentica con el primer mensaje.
 */
@Injectable({ providedIn: 'root' })
export class SyncService implements OnDestroy {
  private readonly handlers = new Set<(message: SyncMessage) => void>();
  private readonly _status = signal<ConnectionStatus>('closed');
  readonly status = this._status.asReadonly();

  private socket: WebSocket | null = null;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private pin: string | null = null;

  connect(pin: string | null = null): void {
    this.disconnect();
    this.pin = pin;
    this.open();
  }

  disconnect(): void {
    clearTimeout(this.retryTimer);
    const socket = this.socket;
    this.socket = null; // el onclose del socket anterior queda ignorado
    socket?.close();
    this._status.set('closed');
  }

  send(message: SyncMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  /** Registra un handler y devuelve la función para cancelar la suscripción. */
  listen(handler: (message: SyncMessage) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  ngOnDestroy(): void {
    this.disconnect();
  }

  private open(): void {
    this._status.set('connecting');
    const role = this.pin === null ? 'viewer' : 'host';
    const socket = new WebSocket(`${this.baseUrl()}?role=${role}`);
    this.socket = socket;

    socket.onopen = () => {
      if (this.pin !== null) this.send({ type: 'AUTH', pin: this.pin });
      else this._status.set('open');
    };
    socket.onmessage = (e: MessageEvent<string>) => this.onMessage(JSON.parse(e.data) as SyncMessage);
    socket.onclose = (e: CloseEvent) => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (e.code === CLOSE_UNAUTHORIZED) return this._status.set('denied');
      if (e.code === CLOSE_REPLACED) return this._status.set('closed');
      this._status.set('connecting');
      this.retryTimer = setTimeout(() => this.open(), RETRY_MS);
    };
  }

  private onMessage(message: SyncMessage): void {
    if (message.type === 'AUTH_OK') this._status.set('open');
    this.handlers.forEach((handler) => handler(message));
  }

  private baseUrl(): string {
    const { protocol, host } = globalThis.location;
    return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}${WS_PATH}`;
  }
}