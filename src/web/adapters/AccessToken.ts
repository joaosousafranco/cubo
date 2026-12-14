import { keptItem, localKey } from './LocalStore';

const TOKEN = 'token';

export type TokenLocation = { readonly href: string };

export type TokenHistory = { replaceState(data: unknown, unused: string, url: string): void };

export type TokenStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Takes the token from the link the server printed, keeps it, and hides it from the address bar. */
export function readAccessToken(
  location: TokenLocation,
  history: TokenHistory,
  storage: TokenStorage,
): string | undefined {
  const url = new URL(location.href);
  const fromLink = url.searchParams.get('token');
  if (!fromLink) return keptItem(storage, TOKEN) ?? undefined;
  storage.setItem(localKey(TOKEN), fromLink);
  url.searchParams.delete('token');
  history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  return fromLink;
}

export function eventsUrl(location: TokenLocation, token: string): string {
  const url = new URL('/api/events', location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('token', token);
  return url.toString();
}
