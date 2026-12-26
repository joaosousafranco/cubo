import { timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConfigService } from '@nestjs/config';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessTokenFile } from '../../../adapters/access-token-file/AccessTokenFile';
import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../../../app/office-configuration.service';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsoleOrigins } from '../../../domain/models/ConsoleOrigins';

/** The one route that takes no token: a console swaps its launch code there for the token and a key. */
export const PAIRING_PATH = '/api/pair';

/** The addresses the office listens on when only this machine may reach it. */
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', 'localhost', '::1']);

/** The `Host` a request to a loopback address carries. */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export type GuardedRequest = {
  readonly method?: string | undefined;
  readonly host: string | undefined;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly origin?: string | undefined;
};

export type GuardVerdict = 'allowed' | 'wrong-host' | 'wrong-origin' | 'unauthorized';

/**
 * Who may talk to the office. Unless it listens for remote access (`CUBO_HOST` other than a loopback address), only a
 * request for a loopback host gets through, which keeps a web page from reaching it through DNS rebinding. Every `/api/`
 * request carries the office's token: as a bearer header, a `token` query parameter (the event stream), or in the path
 * of a raw file. Pairing is the exception: it takes no token, because the launch code in its body is what it checks.
 * Its `Origin` must be the console's, which only tells a browser's own page from another page: the code is the proof,
 * since any program can write an `Origin` header.
 */
@Injectable()
export class RequestGuard {
  private readonly allowAnyHost: boolean;

  constructor(
    private readonly tokenFile: AccessTokenFile,
    private readonly origins: ConsoleOrigins,
    config: ConfigService,
  ) {
    const { CUBO_HOST } = config.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!;
    this.allowAnyHost = !LOOPBACK_ADDRESSES.has(CUBO_HOST);
  }

  async check(request: GuardedRequest): Promise<GuardVerdict> {
    if (!this.allowAnyHost && !this.isLoopback(request.host)) return 'wrong-host';
    const url = new URL(request.url, 'http://localhost');
    // The router matches a path whatever its letters' case, so the guard reads it the same way.
    const path = url.pathname.toLowerCase();
    if (!path.startsWith('/api/')) return 'allowed';
    if (request.method === 'POST' && path === PAIRING_PATH)
      return this.origins.allows(request.origin, request.host) ? 'allowed' : 'wrong-origin';
    const token = Buffer.from(await this.tokenFile.token());
    // A raw file carries the token in its path, where a page's relative links keep it.
    const raw = /^\/api\/raw\/([^/]+)\//i.exec(url.pathname);
    if (raw) return this.matches(raw[1]!, token) ? 'allowed' : 'unauthorized';
    // A page the office showed sandboxed has an opaque origin: it may not drive the office.
    if (request.origin === 'null') return 'unauthorized';
    const presented =
      this.bearerToken(request.authorization) ?? url.searchParams.get('token') ?? '';
    return this.matches(presented, token) ? 'allowed' : 'unauthorized';
  }

  private matches(presented: string, token: Buffer): boolean {
    const candidate = Buffer.from(presented);
    return candidate.length === token.length && timingSafeEqual(candidate, token);
  }

  private isLoopback(host: string | undefined): boolean {
    if (!host) return false;
    const hostname = host.startsWith('[')
      ? host.slice(0, host.indexOf(']') + 1)
      : host.split(':')[0]!;
    return LOOPBACK_HOSTS.has(hostname.toLowerCase());
  }

  private bearerToken(authorization: string | undefined): string | undefined {
    return authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  }
}
