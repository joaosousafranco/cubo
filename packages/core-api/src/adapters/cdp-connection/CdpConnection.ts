import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { BrowserFailure } from '../../domain/models/BrowserFailure';
import { PageNotAnsweringFailure } from '../../domain/models/PageNotAnsweringFailure';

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

/**
 * How long a call waits for its answer. Far longer than a slow page takes, a navigation on a slow server or a script
 * that awaits the network among them; what takes longer, as a script that never stops, would hold its caller for good.
 */
export const CALL_LIMIT_MS = 120_000;

type Answer = Result<Record<string, unknown>, BrowserFailure>;

type Waiting = { readonly sessionId: string | undefined; give(result: Answer): void };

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

  /** `patient` waits as long as the browser takes: for what is answered only once a person has acted. */
  send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
    { patient = false }: { readonly patient?: boolean } = {},
  ): Promise<Answer> {
    if (this.closed) return Promise.resolve(Fail(new BrowserFailure('The browser has closed.')));
    this.next += 1;
    const id = this.next;
    return new Promise((resolve) => {
      const timer = patient
        ? undefined
        : setTimeout(() => {
            this.waiting.delete(id);
            resolve(Fail(new PageNotAnsweringFailure()));
          }, CALL_LIMIT_MS);
      this.waiting.set(id, {
        sessionId,
        give: (result) => {
          clearTimeout(timer);
          resolve(result);
        },
      });
      this.socket.send(
        JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }),
      );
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
    if (!this.isRecord(message)) return;
    if (typeof message.id === 'number') {
      const waiting = this.waiting.get(message.id);
      this.waiting.delete(message.id);
      const error =
        this.isRecord(message.error) && typeof message.error.message === 'string'
          ? message.error.message
          : '';
      waiting?.give(
        error
          ? Fail(new BrowserFailure(error))
          : Ok(this.isRecord(message.result) ? message.result : {}),
      );
      return;
    }
    if (typeof message.method !== 'string') return;
    const event: CdpEvent = {
      method: message.method,
      params: this.isRecord(message.params) ? message.params : {},
      ...(typeof message.sessionId === 'string' ? { sessionId: message.sessionId } : {}),
    };
    // A closed tab's session is detached, and a page that was busy then answers nothing more.
    if (event.method === 'Target.detachedFromTarget') this.detached(event.params.sessionId);
    for (const listener of [...this.listeners]) listener(event);
  }

  private detached(sessionId: unknown): void {
    if (typeof sessionId !== 'string') return;
    for (const [id, waiting] of this.waiting) {
      if (waiting.sessionId !== sessionId) continue;
      this.waiting.delete(id);
      waiting.give(Fail(new BrowserFailure('The tab has closed.')));
    }
  }

  private ended(): void {
    if (this.closed) return;
    this.closed = true;
    for (const waiting of this.waiting.values())
      waiting.give(Fail(new BrowserFailure('The browser has closed.')));
    this.waiting.clear();
    for (const listener of this.closeListeners) listener();
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
