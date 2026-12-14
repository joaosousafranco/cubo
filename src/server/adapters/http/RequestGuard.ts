import { timingSafeEqual } from 'node:crypto';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export type GuardOptions = {
  readonly token: string;
  readonly allowAnyHost: boolean;
};

export type GuardedRequest = {
  readonly host: string | undefined;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly origin?: string | undefined;
};

export type GuardVerdict = 'allowed' | 'wrong-host' | 'unauthorized';

export class RequestGuard {
  private readonly token: Buffer;

  constructor(private readonly options: GuardOptions) {
    this.token = Buffer.from(options.token);
  }

  check(request: GuardedRequest): GuardVerdict {
    if (!this.options.allowAnyHost && !isLoopback(request.host)) return 'wrong-host';
    const url = new URL(request.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return 'allowed';
    // A raw file carries the token in its path, where a page's relative links keep it.
    const raw = /^\/api\/raw\/([^/]+)\//.exec(url.pathname);
    if (raw) return this.matches(raw[1]!) ? 'allowed' : 'unauthorized';
    // A page the office showed sandboxed has an opaque origin: it may not drive the office.
    if (request.origin === 'null') return 'unauthorized';
    const presented = bearerToken(request.authorization) ?? url.searchParams.get('token') ?? '';
    return this.matches(presented) ? 'allowed' : 'unauthorized';
  }

  private matches(presented: string): boolean {
    const candidate = Buffer.from(presented);
    return candidate.length === this.token.length && timingSafeEqual(candidate, this.token);
  }
}

function isLoopback(host: string | undefined): boolean {
  if (!host) return false;
  const hostname = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0]!;
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

function bearerToken(authorization: string | undefined): string | undefined {
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  return match?.[1];
}
