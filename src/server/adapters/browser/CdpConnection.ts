import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { BrowserFailure } from '../../domain/models/browser/failures/BrowserFailure';

/** A text socket, as the DevTools protocol travels over it. */
export type CdpSocket = {
  send(text: string): void;
  close(): void;
  onMessage(listener: (text: string) => void): void;
  onClose(listener: () => void): void;
};

/** An event Chrome sent: a method, its parameters, and the page session it came from, if any. */
export type CdpEvent = {
  readonly method: string;
  readonly params: Record<string, unknown>;
  readonly sessionId?: string;
};

type Waiting = (result: Result<Record<string, unknown>, BrowserFailure>) => void;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Calls the DevTools protocol over one connection to the browser; pages answer on their own sessions. */
export class CdpConnection {
  private next = 0;
  private closed = false;
  private readonly waiting = new Map<number, Waiting>();
  private readonly listeners = new Set<(event: CdpEvent) => void>();
  private readonly closeListeners = new Set<() => void>();

  constructor(private readonly socket: CdpSocket) {
    socket.onMessage((text) => this.received(text));
    socket.onClose(() => this.ended());
  }

  send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<Result<Record<string, unknown>, BrowserFailure>> {
    if (this.closed) return Promise.resolve(Fail(new BrowserFailure('The browser has closed.')));
    this.next += 1;
    const id = this.next;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.socket.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    });
  }

  on(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onClose(listener: () => void): void {
    this.closeListeners.add(listener);
  }

  close(): void {
    this.socket.close();
    this.ended();
  }

  private received(text: string): void {
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (!isRecord(message)) return;
    if (typeof message.id === 'number') {
      const resolve = this.waiting.get(message.id);
      this.waiting.delete(message.id);
      const error = isRecord(message.error) && typeof message.error.message === 'string' ? message.error.message : '';
      resolve?.(error ? Fail(new BrowserFailure(error)) : Ok(isRecord(message.result) ? message.result : {}));
      return;
    }
    if (typeof message.method !== 'string') return;
    const event: CdpEvent = {
      method: message.method,
      params: isRecord(message.params) ? message.params : {},
      ...(typeof message.sessionId === 'string' ? { sessionId: message.sessionId } : {}),
    };
    for (const listener of [...this.listeners]) listener(event);
  }

  private ended(): void {
    if (this.closed) return;
    this.closed = true;
    for (const resolve of this.waiting.values()) resolve(Fail(new BrowserFailure('The browser has closed.')));
    this.waiting.clear();
    for (const listener of this.closeListeners) listener();
  }
}

/** Opens a WebSocket to Chrome's DevTools endpoint. */
export function openSocket(url: string, timeoutMs = 10_000): Promise<Result<CdpSocket, BrowserFailure>> {
  return new Promise((resolve) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => {
      socket.close();
      resolve(Fail(new BrowserFailure('The browser did not answer.')));
    }, timeoutMs);
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(
        Ok({
          send: (text) => socket.send(text),
          close: () => socket.close(),
          onMessage: (listener) => socket.addEventListener('message', (event) => listener(String(event.data))),
          onClose: (listener) => socket.addEventListener('close', () => listener()),
        }),
      );
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      resolve(Fail(new BrowserFailure('The browser could not be reached.')));
    });
  });
}

/** Connects to Chrome's DevTools endpoint. */
export async function connectTo(endpoint: string): Promise<Result<CdpConnection, BrowserFailure>> {
  const [socket, failure] = await openSocket(endpoint);
  return failure ? Fail(failure) : Ok(new CdpConnection(socket));
}
