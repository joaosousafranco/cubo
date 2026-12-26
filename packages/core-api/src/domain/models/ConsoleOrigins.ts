import { Injectable } from '@nestjs/common';

const LOOPBACKS = ['127.0.0.1', 'localhost', '::1'];
const DEV_WEB_PORT_OFFSET = 1;
const LOOPBACK_NAMES = ['127.0.0.1', 'localhost', '[::1]'];

export type ConsoleAddress = { readonly host: string; readonly port: number };

/**
 * The web origins the office's own console is served from: its port on every loopback name (the console's port one up
 * in development, where the dev server proxies to the office), and, when the office listens for remote access, the
 * address it was given plus the origins listed in `CUBO_ORIGINS` (a proxy, another name, `https://`). Never an origin
 * built from a request's own headers. A page from any other origin, such as a dev server an agent started, is not the
 * console. This only tells a browser's own page from another page: it never proves who is asking, since any program can
 * write an `Origin` header.
 */
@Injectable()
export class ConsoleOrigins {
  private origins: ReadonlySet<string> = new Set();

  /** Once the office listens: the origins its console is served from. */
  listen({ host, port }: ConsoleAddress, dev: boolean, configured: readonly string[] = []): void {
    const ports = dev ? [port, port + DEV_WEB_PORT_OFFSET] : [port];
    const remote = !LOOPBACKS.includes(host);
    const names = remote ? [...LOOPBACK_NAMES, this.named(host)] : LOOPBACK_NAMES;
    const own = names.flatMap((name) => ports.map((each) => `http://${name}:${each}`));
    this.origins = new Set(remote ? [...own, ...configured] : own);
  }

  /** Whether a request's `Origin` is the console's. */
  allows(origin: string | undefined): boolean {
    return origin !== undefined && this.origins.has(origin);
  }

  private named(host: string): string {
    return host.includes(':') ? `[${host}]` : host;
  }
}
