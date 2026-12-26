import { Injectable } from '@nestjs/common';

const LOOPBACKS = ['127.0.0.1', 'localhost', '::1'];
const DEV_WEB_PORT_OFFSET = 1;
const LOOPBACK_NAMES = ['127.0.0.1', 'localhost', '[::1]'];

export type ConsoleAddress = { readonly host: string; readonly port: number };

/**
 * The web origins the office's own console is served from: its port on every loopback name (the console's port one up
 * in development, where the dev server proxies to the office), and, when the office listens for remote access, the
 * address it was given. A page from any other origin, such as a dev server an agent started, is not the console. This
 * only tells a browser's own page from another page: it never proves who is asking, since any program can write an
 * `Origin` header.
 */
@Injectable()
export class ConsoleOrigins {
  private origins: ReadonlySet<string> = new Set();
  private remote = false;

  /** Once the office listens: the origins its console is served from. */
  listen({ host, port }: ConsoleAddress, dev: boolean): void {
    const ports = dev ? [port, port + DEV_WEB_PORT_OFFSET] : [port];
    this.remote = !LOOPBACKS.includes(host);
    const names = this.remote ? [...LOOPBACK_NAMES, this.named(host)] : LOOPBACK_NAMES;
    this.origins = new Set(names.flatMap((name) => ports.map((each) => `http://${name}:${each}`)));
  }

  /**
   * Whether a request's `Origin` is the console's. When the office listens for remote access, the page may also come from
   * the very host the request was sent to.
   */
  allows(origin: string | undefined, host?: string): boolean {
    if (origin === undefined) return false;
    return (
      this.origins.has(origin) || (this.remote && host !== undefined && origin === `http://${host}`)
    );
  }

  private named(host: string): string {
    return host.includes(':') ? `[${host}]` : host;
  }
}
