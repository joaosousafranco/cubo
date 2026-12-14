import type { EventHandlers } from '../domain/ports/OfficeClient';
import { serverEventSchema } from './ResponseSchemas';

export type SocketLike = {
  addEventListener(type: 'open' | 'close', listener: () => void): void;
  addEventListener(type: 'message', listener: (message: { readonly data: unknown }) => void): void;
  close(): void;
};

export type SocketFactory = (url: string) => SocketLike;

export type StreamOptions = {
  readonly url: string;
  readonly socket?: SocketFactory;
  readonly retryDelay?: (attempt: number) => number;
};

const MAX_RETRY_MS = 10_000;

export const backoff = (attempt: number): number => Math.min(MAX_RETRY_MS, 500 * 2 ** attempt);

/** The server's event socket, opened again whenever it drops. */
export class ServerEventStream {
  private readonly createSocket: SocketFactory;
  private readonly retryDelay: (attempt: number) => number;

  constructor(private readonly options: StreamOptions) {
    this.createSocket = options.socket ?? ((url) => new WebSocket(url));
    this.retryDelay = options.retryDelay ?? backoff;
  }

  open(handlers: EventHandlers): () => void {
    let stopped = false;
    let attempt = 0;
    let socket: SocketLike | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      socket = this.createSocket(this.options.url);
      socket.addEventListener('open', () => {
        attempt = 0;
        handlers.onStatus('online');
      });
      socket.addEventListener('message', ({ data }) => {
        const parsed = serverEventSchema.safeParse(parseJson(data));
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
}

function parseJson(data: unknown): unknown {
  try {
    return JSON.parse(String(data));
  } catch {
    return undefined;
  }
}
