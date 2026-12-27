import { EVENT_SIGNATURE_HEADER, EVENT_TIMESTAMP_HEADER } from '@cubo/contract/kernel/EventSources';
import { Injectable } from '@nestjs/common';
import { EventRefusedFailure } from '../../../domain/models/EventRefusedFailure';
import type { EventSource } from '../../../domain/models/EventSource';
import { EventSourcePausedFailure } from '../../../domain/models/EventSourcePausedFailure';
import { EventTooManyFailure } from '../../../domain/models/EventTooManyFailure';
import { EventUnauthorizedFailure } from '../../../domain/models/EventUnauthorizedFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventAudit } from '../../../domain/ports/EventAudit';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../../domain/ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventIntake, type EventNotTaken } from '../../../domain/services/event-intake/EventIntake';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RequestGuard } from '../request-guard/RequestGuard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RemoteEventSenders } from './RemoteEventSenders';

/** An event's body may be this big, and no bigger. */
export const MAX_EVENT_BODY_BYTES = 64 * 1024;
/** A sender has this long to send its whole body. */
export const EVENT_BODY_TIMEOUT_MS = 10_000;

const PATH = /^\/events\/([^/]+)\/?$/;
const BEARER = /^Bearer\s+(\S+)$/i;
const BROWSER_HEADERS: ReadonlySet<string> = new Set([
  'origin',
  'sec-fetch-site',
  'sec-fetch-dest',
  'sec-fetch-user',
]);
/** What a proxy or a forwarder adds when it passes a request on. */
const FORWARDING_HEADERS: ReadonlySet<string> = new Set(['forwarded', 'x-real-ip', 'via']);
const FORWARDING_PREFIX = 'x-forwarded-';
const FETCH_MODE = 'sec-fetch-mode';
/** The one Sec-Fetch-Mode Node's own fetch sends; a browser's navigation or no-cors request sends another. */
const NODE_FETCH_MODE = 'cors';

/** What the ingress reads of a request: the parts every Node request has, so a test can give it a plain object. */
export type IngressRequest = {
  readonly method?: string | undefined;
  /** Express keeps the whole address here, though a mounted handler's own `url` is cut at its mount point. */
  readonly originalUrl: string;
  readonly headers: {
    readonly host?: string | undefined;
    readonly authorization?: string | undefined;
    readonly 'content-encoding'?: string | undefined;
    readonly 'content-length'?: string | undefined;
    readonly [name: string]: string | string[] | undefined;
  };
  /** The connection: requests that share one object share a connection. */
  readonly socket: { readonly remoteAddress?: string | undefined };
  [Symbol.asyncIterator](): AsyncIterator<Buffer | string>;
  destroy(): unknown;
};

/** What the ingress writes of an answer. */
export type IngressResponse = {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  /** `done` runs once the answer is written out. */
  end(body?: string, done?: () => void): unknown;
};

type Verdict = { readonly status: number; readonly code: string; readonly retryAfter?: number };

/**
 * The door for events: `POST /events/<sourceId>`. It stands before the rest of the office's server, so none of the office's
 * routes, CORS or body parsers touch it, and it answers only the one method. A request is checked cheaply first (method,
 * Host, a browser's marks, the peer), then its secret, and only then is its body read, at most 64 KB. It never says which
 * of a source or a secret was wrong, and it logs metadata only. Only wrong secrets count against the limit of anyone, so a
 * flood of them never holds back a sender that has its secret. A source that signs counts only verified events
 * towards its limits. With remote senders switched on, a sender on another computer
 * is taken too, but only by a source that signs: the rest of the checks hold for it as for any sender. Once it refuses a request, it handles no other request on
 * that connection, one already queued included.
 */
@Injectable()
export class EventIngress {
  constructor(
    private readonly intake: EventIntake,
    private readonly guard: RequestGuard,
    private readonly audit: EventAudit,
    private readonly clock: Clock,
    private readonly remote: RemoteEventSenders,
  ) {}

  /** The requests of a connection, one after the other; each says whether the connection may carry on. */
  private readonly lanes = new WeakMap<object, Promise<boolean>>();

  async handle(request: IngressRequest, response: IngressResponse): Promise<void> {
    const before = this.lanes.get(request.socket) ?? Promise.resolve(true);
    const turn = before.then((open) => open && this.serve(request, response));
    this.lanes.set(
      request.socket,
      turn.catch(() => false),
    );
    await turn;
  }

  /** Whether the connection may carry on: it may not after a refusal. */
  private async serve(request: IngressRequest, response: IngressResponse): Promise<boolean> {
    let sourceId: string | undefined;
    let size: number | undefined;
    const verdict = await this.decide(
      request,
      (id) => {
        sourceId = id;
      },
      (bytes) => {
        size = bytes;
      },
    );
    if (verdict.status >= 400) {
      this.audit.refused({
        at: this.clock.now(),
        code: verdict.code,
        ...(sourceId ? { sourceId } : {}),
        ...(size !== undefined ? { size } : {}),
      });
    }
    this.answer(request, response, verdict);
    return verdict.status < 400;
  }

  private async decide(
    request: IngressRequest,
    known: (sourceId: string) => void,
    measured: (bytes: number) => void,
  ): Promise<Verdict> {
    try {
      return await this.check(request, known, measured);
    } catch {
      return { status: 500, code: 'error' };
    }
  }

  private async check(
    request: IngressRequest,
    known: (sourceId: string) => void,
    measured: (bytes: number) => void,
  ): Promise<Verdict> {
    if (request.method !== 'POST') return { status: 405, code: 'method' };
    if (!this.remote.allowed && !this.guard.isLoopback(request.headers.host))
      return { status: 421, code: 'host' };
    if (this.fromBrowser(request)) return { status: 403, code: 'browser' };
    const local = this.isLocal(request.socket.remoteAddress);
    if (!local && !this.remote.allowed) return { status: 403, code: 'peer' };
    const encoding = request.headers['content-encoding'];
    if (encoding !== undefined && encoding.trim().toLowerCase() !== 'identity')
      return { status: 415, code: 'encoding' };
    const sourceId = PATH.exec(this.pathOf(request))?.[1];
    if (!sourceId) return { status: 404, code: 'path' };
    const presented = BEARER.exec(request.headers.authorization ?? '')?.[1] ?? '';
    const [source, unauthorized] = await this.intake.authenticate(sourceId, presented);
    if (unauthorized instanceof EventUnauthorizedFailure) {
      const [, busy] = this.intake.failedCheck();
      return busy ? this.tooMany(busy, 'busy') : { status: 401, code: 'unauthorized' };
    }
    if (unauthorized) return { status: 503, code: 'storage' };
    known(source.id);
    // A sender that may have come from another computer proves itself with a signature, not only a secret that may have
    // travelled in the clear. A proxy on this computer makes a remote sender's peer local, so with remote senders on a request
    // counts as direct only when its Host is this computer's and nothing says it was forwarded.
    if (this.remote.allowed && !source.signing && !this.direct(request, local))
      return { status: 403, code: 'unsigned-remote' };
    // A source that signs counts only what is verified, so its limits are taken once the body's signature is checked.
    if (source.signing) {
      if (source.pausedAt) return { status: 423, code: 'paused' };
      const [done, busy] = this.intake.startReading(source, request.socket.remoteAddress ?? '');
      if (busy) return this.tooMany(busy, 'busy');
      try {
        return await this.receive(request, source, measured);
      } finally {
        done();
      }
    }
    const [, held] = await this.intake.take(source);
    if (held) return this.notTaken(held);
    return this.receive(request, source, measured);
  }

  /** Reads the body and hands it to the office. */
  private async receive(
    request: IngressRequest,
    source: EventSource,
    measured: (bytes: number) => void,
  ): Promise<Verdict> {
    const declared = Number(request.headers['content-length'] ?? 0);
    if (declared > MAX_EVENT_BODY_BYTES) {
      measured(declared);
      await this.intake.refused(source, 'too-large', declared);
      return { status: 413, code: 'too-large' };
    }
    const body = await this.read(request);
    if (body === 'timeout') {
      await this.intake.refused(source, 'timeout');
      return { status: 408, code: 'timeout' };
    }
    if (body === 'aborted') return { status: 400, code: 'aborted' };
    measured(body === 'too-large' ? MAX_EVENT_BODY_BYTES + 1 : body.length);
    if (body === 'too-large') {
      await this.intake.refused(source, 'too-large', MAX_EVENT_BODY_BYTES + 1);
      return { status: 413, code: 'too-large' };
    }
    const [, refused] = await this.intake.receive(source, body, {
      timestamp: this.header(request, EVENT_TIMESTAMP_HEADER),
      signature: this.header(request, EVENT_SIGNATURE_HEADER),
    });
    return refused ? this.notTaken(refused) : { status: 202, code: 'accepted' };
  }

  private notTaken(failure: EventNotTaken): Verdict {
    if (failure instanceof EventRefusedFailure) return this.refusal(failure);
    if (failure instanceof EventSourcePausedFailure) return { status: 423, code: 'paused' };
    if (failure instanceof EventTooManyFailure) return this.tooMany(failure, 'rate');
    return { status: 503, code: 'storage' };
  }

  /** A signature that is missing, old or wrong is a sender that is not who it says: 401, as a wrong secret. */
  private refusal(refused: EventRefusedFailure): Verdict {
    if (refused.reason === 'duplicate') return { status: 409, code: 'duplicate' };
    if (refused.reason === 'signature') return { status: 401, code: 'signature' };
    return { status: 400, code: refused.reason };
  }

  /** A header sent once, as text; one sent twice, or not at all, is none. */
  private header(request: IngressRequest, name: string): string | undefined {
    const value = request.headers[name];
    return typeof value === 'string' ? value : undefined;
  }

  /** The body, at most 64 KB, within the time a sender has; what is over or late is dropped, never kept. */
  private async read(
    request: IngressRequest,
  ): Promise<Buffer | 'too-large' | 'timeout' | 'aborted'> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), EVENT_BODY_TIMEOUT_MS);
    });
    const received = this.collect(request);
    try {
      const outcome = await Promise.race([received, late]);
      return outcome;
    } finally {
      clearTimeout(timer);
    }
  }

  private async collect(request: IngressRequest): Promise<Buffer | 'too-large' | 'aborted'> {
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      for await (const chunk of request) {
        const piece = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        total += piece.length;
        if (total > MAX_EVENT_BODY_BYTES) return 'too-large';
        chunks.push(piece);
      }
    } catch {
      // The sender went away, or its connection broke, before the body was whole.
      return 'aborted';
    }
    return Buffer.concat(chunks);
  }

  private tooMany(failure: EventTooManyFailure, code: string): Verdict {
    return { status: 429, code, retryAfter: failure.retryAfterSeconds };
  }

  private answer(request: IngressRequest, response: IngressResponse, verdict: Verdict): void {
    response.statusCode = verdict.status;
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (verdict.status === 405) response.setHeader('Allow', 'POST');
    if (verdict.retryAfter !== undefined)
      response.setHeader('Retry-After', String(verdict.retryAfter));
    // A refused request's body is never read: the connection ends with the answer.
    if (verdict.status >= 400) response.setHeader('Connection', 'close');
    // A sender that stalled is cut off, but only once it has been told why.
    response.end(
      JSON.stringify({ result: verdict.code }),
      verdict.code === 'timeout' ? () => request.destroy() : undefined,
    );
  }

  /**
   * A browser always sends an Origin and the Sec-Fetch-Site and Sec-Fetch-Dest marks on a POST; Sec-Fetch-User only comes
   * from a navigation. Node's own fetch adds just `Sec-Fetch-Mode: cors`, so that one alone is no sign of a browser, but
   * any other mode is.
   */
  private fromBrowser(request: IngressRequest): boolean {
    return Object.entries(request.headers).some(([name, value]) => {
      const lower = name.toLowerCase();
      return BROWSER_HEADERS.has(lower) || (lower === FETCH_MODE && value !== NODE_FETCH_MODE);
    });
  }

  /** A request made from this computer to this computer: a local peer, a Host that is this computer's, no sign of a hop. */
  private direct(request: IngressRequest, local: boolean): boolean {
    return (
      local &&
      this.guard.isLoopback(request.headers.host) &&
      !Object.keys(request.headers).some(
        (name) => FORWARDING_HEADERS.has(name) || name.startsWith(FORWARDING_PREFIX),
      )
    );
  }

  /** The peer of the connection itself: no header says who the sender is. */
  private isLocal(address: string | undefined): boolean {
    if (!address) return false;
    const plain = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address;
    return plain === '::1' || /^127(\.\d{1,3}){3}$/.test(plain);
  }

  private pathOf(request: IngressRequest): string {
    return new URL(request.originalUrl, 'http://localhost').pathname;
  }
}
