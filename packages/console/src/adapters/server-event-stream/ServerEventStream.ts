import type { EventHandlers } from '../../domain/ports/OfficeClient';
import type { ResponseSchemas } from '../response-schemas/ResponseSchemas';

export type SocketLike = {
  addEventListener(type: 'open' | 'close', listener: () => void): void;
  addEventListener(type: 'message', listener: (message: { readonly data: unknown }) => void): void;
  close(): void;
};

export type SocketFactory = (url: string) => SocketLike;

const MAX_RETRY_MS = 10_000;

/** The server's event socket, opened again whenever it drops, with delays that double up to ten seconds. */
export class ServerEventStream {
  constructor(
    private readonly schemas: ResponseSchemas,
    private readonly createSocket: SocketFactory = (url) => new WebSocket(url),
    private readonly retryDelay: (attempt: number) => number = (attempt) => this.backoff(attempt),
  ) {}

  /** How long to wait before the next try, after `attempt` tries that failed. */
  backoff(attempt: number): number {
    return Math.min(MAX_RETRY_MS, 500 * 2 ** attempt);
  }

  open(url: string, handlers: EventHandlers): () => void {
    let stopped = false;
    let attempt = 0;
    let socket: SocketLike | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      socket = this.createSocket(url);
      socket.addEventListener('open', () => {
        attempt = 0;
        handlers.onStatus('online');
      });
      socket.addEventListener('message', ({ data }) => {
        const parsed = this.schemas.serverEvent.safeParse(this.parseJson(data));
        if (parsed.success) handlers.onEvent(parsed.data);
      });
      socket.addEventListener('close', () => {
        if (stopped) return;
        handlers.onStatus('offline');
        retry = setTimeout(connect, this.retryDelay(attempt));
        attempt += 1;
      });
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socket?.close();
    };
  }

  private parseJson(data: unknown): unknown {
    try {
      return JSON.parse(String(data));
    } catch {
      return undefined;
    }
  }
}
