import { timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConfigService } from '@nestjs/config';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessTokenFile } from '../../../adapters/access-token-file/AccessTokenFile';
import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../../../app/office-configuration.service';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsoleOrigins } from '../../../domain/models/ConsoleOrigins';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RawToken } from '../../../domain/ports/RawToken';

/** The one route that takes no token: a console swaps its launch code there for the token and a key. */
export const PAIRING_PATH = '/api/pair';

/** The sockets a browser opens with its token in the address, as it cannot set a header on them. */
const SOCKET_PATHS: ReadonlySet<string> = new Set(['/api/events', '/api/browser']);

/** The addresses the office listens on when only this machine may reach it. */
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', 'localhost', '::1']);

/** The `Host` a request to a loopback address carries is the whole header: one of the names of this computer, then at most a port. Anything after the name, or after `]`, is another host. */
const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

/** The only methods a raw file's token opens. */
const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);

export type GuardedRequest = {
  readonly method?: string | undefined;
  readonly host: string | undefined;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly origin?: string | undefined;
  /** The `Upgrade` header: `websocket` on a socket's opening request. */
  readonly upgrade?: string | undefined;
};

export type GuardVerdict = 'allowed' | 'wrong-host' | 'wrong-origin' | 'unauthorized';

/**
 * Who may talk to the office. Unless it listens for remote access (`CUBO_HOST` other than a loopback address), only a
 * request for a loopback host gets through, which keeps a web page from reaching it through DNS rebinding. Every `/api/`
 * request carries the office's token: as a bearer header or a `token` query parameter (the opening request of the two live
 * sockets only). A raw file is the exception: it carries a token of its own, new at each office start and made for one
 * floor's workspace, in its path, and that token opens `GET` and `HEAD` of that workspace's raw files and nothing else.
 * An `/api` path with a dot segment is refused before anything else: the router and the URL parser would read it differently. Pairing is the exception: it takes no token, because the launch code in its body is what it checks.
 * A request that carries an `Origin` must carry the console's, on every route; one without it (an agent, the command
 * line) is not a page. This only tells a browser's own page from another page: the token (or, for pairing, the code) is the proof,
 * since any program can write an `Origin` header.
 */
@Injectable()
export class RequestGuard {
  private readonly allowAnyHost: boolean;

  constructor(
    private readonly tokenFile: AccessTokenFile,
    private readonly rawToken: RawToken,
    private readonly origins: ConsoleOrigins,
    config: ConfigService,
  ) {
    const { CUBO_HOST } = config.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!;
    this.allowAnyHost = !LOOPBACK_ADDRESSES.has(CUBO_HOST);
  }

  async check(request: GuardedRequest): Promise<GuardVerdict> {
    if (!this.allowAnyHost && !this.isLoopback(request.host)) return 'wrong-host';
    const url = this.parsed(request.url);
    // The request guard matches API paths the way the router does: whatever the letters' case, a trailing or doubled
    // slash, or an escaped character.
    const path = this.canonicalPath(url.pathname);
    const sent = this.canonicalPath(this.sentPath(request.url));
    if ((this.isApiPath(path) || this.isApiPath(sent)) && this.hasDotSegment(sent))
      return 'unauthorized';
    if (!this.isApiPath(path)) return 'allowed';
    if (request.method === 'POST' && path.toLowerCase() === PAIRING_PATH)
      return this.origins.allows(request.origin) ? 'allowed' : 'wrong-origin';
    // A raw file carries a token of its own in its path, where a page's relative links keep it. It opens `GET` and
    // `HEAD` of raw files and nothing else, and the office's token opens no raw file.
    // The token is checked against the floor and workspace of the path: one floor's token opens no other floor's files.
    if (/^\/api\/raw(\/|$)/i.test(path)) {
      const raw = /^\/api\/raw\/([^/]+)\/([^/]+)\/([^/]+)(?:\/|$)/i.exec(path);
      return raw &&
        READ_METHODS.has(request.method ?? '') &&
        this.rawToken.accepts(raw[1]!, raw[2]!, raw[3]!)
        ? 'allowed'
        : 'unauthorized';
    }
    const token = Buffer.from(await this.tokenFile.token());
    // A page the office showed sandboxed has an opaque origin: it may not drive the office.
    if (request.origin === 'null') return 'unauthorized';
    // A page of another origin, such as a site the person has open in the same browser, is not the console.
    if (request.origin !== undefined && !this.origins.allows(request.origin)) return 'wrong-origin';
    // Only a WebSocket upgrade of the two live sockets, which a browser cannot give a header, takes the token in the address.
    const queryToken =
      request.upgrade?.toLowerCase() === 'websocket' && SOCKET_PATHS.has(path.toLowerCase())
        ? url.searchParams.get('token')
        : null;
    const presented = this.bearerToken(request.authorization) ?? queryToken ?? '';
    return this.matches(presented, token) ? 'allowed' : 'unauthorized';
  }

  /** The path as it was sent, before the URL parser resolves its dots: without its query, as a request line or a full address. */
  private sentPath(target: string): string {
    const path = target.startsWith('/')
      ? target
      : (/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*([^?#]*)/i.exec(target)?.[1] ?? '');
    return path.split(/[?#]/)[0]!;
  }

  /** Whether a path, escapes decoded, holds a `.` or `..` segment. */
  private hasDotSegment(path: string): boolean {
    return path.split('/').some((segment) => segment === '.' || segment === '..');
  }

  /** A path that starts with two slashes is still a path here, not the address of another host. */
  private parsed(target: string): URL {
    return target.startsWith('/')
      ? new URL(`http://localhost${target}`)
      : new URL(target, 'http://localhost');
  }

  /** The path with its escapes decoded and its slashes collapsed; the letters keep their case, a token is one of them. */
  private canonicalPath(pathname: string): string {
    return this.decoded(pathname).replace(/\/{2,}/g, '/');
  }

  private decoded(pathname: string): string {
    try {
      return decodeURIComponent(pathname);
    } catch {
      return pathname;
    }
  }

  private isApiPath(path: string): boolean {
    const lower = path.toLowerCase();
    return lower === '/api' || lower.startsWith('/api/');
  }

  private matches(presented: string, token: Buffer): boolean {
    const candidate = Buffer.from(presented);
    return candidate.length === token.length && timingSafeEqual(candidate, token);
  }

  /** Whether a `Host` header names this computer: `localhost`, `127.0.0.1` or `[::1]`, with or without a port. */
  isLoopback(host: string | undefined): boolean {
    if (!host) return false;
    return LOOPBACK_HOST.test(host);
  }

  private bearerToken(authorization: string | undefined): string | undefined {
    return authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  }
}
