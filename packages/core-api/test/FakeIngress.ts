import type {
  IngressRequest,
  IngressResponse,
} from '../src/communication/middlewares/event-ingress/EventIngress';
import type { EventAudit, EventRefusalLine } from '../src/domain/ports/EventAudit';

type RequestSetup = {
  readonly method?: string;
  readonly url?: string;
  readonly headers?: Record<string, string | string[] | undefined>;
  readonly remoteAddress?: string | undefined;
  readonly body?: readonly (Buffer | string)[];
  /** The sender never finishes its body. */
  readonly stalls?: boolean;
  /** The connection it came in on; requests that share one object share a connection. */
  readonly socket?: { readonly remoteAddress?: string | undefined };
};

/** A request as Node hands it to a handler, with a body read chunk by chunk. */
export class FakeRequest implements IngressRequest {
  readonly method: string;
  readonly originalUrl: string;
  readonly headers: IngressRequest['headers'];
  readonly socket: { readonly remoteAddress?: string | undefined };
  destroyed = false;
  chunksRead = 0;
  private readonly body: readonly (Buffer | string)[];
  private readonly stalls: boolean;

  constructor(setup: RequestSetup & { readonly sourceId: string; readonly secret: string }) {
    this.method = setup.method ?? 'POST';
    this.originalUrl = setup.url ?? `/events/${setup.sourceId}`;
    this.headers = {
      host: '127.0.0.1:4517',
      authorization: `Bearer ${setup.secret}`,
      'content-type': 'application/json',
      ...setup.headers,
    };
    this.socket = setup.socket ?? {
      remoteAddress: 'remoteAddress' in setup ? setup.remoteAddress : '127.0.0.1',
    };
    this.body = setup.body ?? [];
    this.stalls = setup.stalls ?? false;
  }

  destroy(): void {
    this.destroyed = true;
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<Buffer | string> {
    for (const chunk of this.body) {
      this.chunksRead += 1;
      yield chunk;
    }
    if (this.stalls) await new Promise<never>(() => undefined);
  }
}

/** What the ingress wrote back. */
export class FakeResponse implements IngressResponse {
  statusCode = 0;
  readonly headers = new Map<string, string>();
  body = '';

  setHeader(name: string, value: string): void {
    this.headers.set(name.toLowerCase(), value);
  }

  end(body = '', done?: () => void): void {
    this.body = body;
    done?.();
  }

  get result(): unknown {
    const answer: { result?: unknown } = JSON.parse(this.body);
    return answer.result;
  }
}

export class RecordingAudit implements EventAudit {
  readonly lines: EventRefusalLine[] = [];

  refused(line: EventRefusalLine): void {
    this.lines.push(line);
  }
}
