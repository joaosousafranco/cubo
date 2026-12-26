import { timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConfigService } from '@nestjs/config';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessTokenFile } from '../../../adapters/access-token-file/AccessTokenFile';
import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../../../app/office-configuration.service';

/** The addresses the office listens on when only this machine may reach it. */
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', 'localhost', '::1']);

/** The `Host` a request to a loopback address carries is the whole header: one of the names of this computer, then at most a port. Anything after the name, or after `]`, is another host. */
const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

export type GuardedRequest = {
  readonly host: string | undefined;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly origin?: string | undefined;
};

export type GuardVerdict = 'allowed' | 'wrong-host' | 'unauthorized';

/**
 * Who may talk to the office. Unless it listens for remote access (`CUBO_HOST` other than a loopback address), only a
 * request for a loopback host gets through, which keeps a web page from reaching it through DNS rebinding. Every `/api/`
 * request carries the office's token: as a bearer header, a `token` query parameter (the event stream), or in the path
 * of a raw file.
 */
@Injectable()
export class RequestGuard {
  private readonly allowAnyHost: boolean;

  constructor(
    private readonly tokenFile: AccessTokenFile,
    config: ConfigService,
  ) {
    const { CUBO_HOST } = config.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!;
    this.allowAnyHost = !LOOPBACK_ADDRESSES.has(CUBO_HOST);
  }

  async check(request: GuardedRequest): Promise<GuardVerdict> {
    if (!this.allowAnyHost && !this.isLoopback(request.host)) return 'wrong-host';
    const url = new URL(request.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return 'allowed';
    const token = Buffer.from(await this.tokenFile.token());
    // A raw file carries the token in its path, where a page's relative links keep it.
    const raw = /^\/api\/raw\/([^/]+)\//.exec(url.pathname);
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

  /** Whether a `Host` header names this computer: `localhost`, `127.0.0.1` or `[::1]`, with or without a port. */
  isLoopback(host: string | undefined): boolean {
    if (!host) return false;
    return LOOPBACK_HOST.test(host);
  }

  private bearerToken(authorization: string | undefined): string | undefined {
    return authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  }
}
