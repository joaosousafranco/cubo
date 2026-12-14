import { eventsUrl, readAccessToken } from '../../adapters/AccessToken';
import { HttpOfficeClient } from '../../adapters/HttpOfficeClient';
import { ServerEventStream } from '../../adapters/ServerEventStream';
import { OfficeStore } from '../../domain/services/OfficeStore';
import { onPreferenceKept } from './Preferences';

/** Builds the office store against the server that served this page, or nothing when the page has no key. */
export function createOfficeStore(): OfficeStore | undefined {
  const token = readAccessToken(window.location, window.history, window.localStorage);
  if (!token) return undefined;
  const stream = new ServerEventStream({ url: eventsUrl(window.location, token) });
  const store = new OfficeStore(new HttpOfficeClient(window.location.origin, token, stream));
  onPreferenceKept((key, value) => void store.command('preferences.set', { key, value }));
  return store;
}
