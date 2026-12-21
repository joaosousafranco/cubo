import { BROWSER_STREAM_PATH } from '@cubo/contract/contract/BrowserStream';
import type { LocalStore } from '../local-store/LocalStore';

const TOKEN = 'token';

export type TokenLocation = { readonly href: string };

export type TokenHistory = { replaceState(data: unknown, unused: string, url: string): void };

/** The key to the office: taken once from the link the server printed, kept, and hidden from the address bar. */
export class AccessToken {
  private token: { readonly value: string | undefined } | undefined;

  constructor(
    private readonly location: TokenLocation,
    private readonly history: TokenHistory,
    private readonly store: LocalStore,
  ) {}

  /** The token from the link, else the one this browser kept; read once, so the link's token is hidden only once. */
  read(): string | undefined {
    this.token ??= { value: this.take() };
    return this.token.value;
  }

  /** Where the office's event socket listens for a token. */
  eventsUrl(token: string): string {
    const url = new URL('/api/events', this.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('token', token);
    return url.toString();
  }

  /** Where a browser tab's live view listens for a token. */
  browserUrl(token: string, tabId: string): string {
    const url = new URL(BROWSER_STREAM_PATH, this.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('token', token);
    url.searchParams.set('tabId', tabId);
    return url.toString();
  }

  private take(): string | undefined {
    const url = new URL(this.location.href);
    const fromLink = url.searchParams.get('token');
    if (!fromLink) return this.store.read(TOKEN) ?? undefined;
    this.store.write(TOKEN, fromLink);
    url.searchParams.delete('token');
    this.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    return fromLink;
  }
}
