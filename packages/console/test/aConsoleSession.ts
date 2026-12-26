import { ConsoleSession } from '../src/adapters/console-session/ConsoleSession';
import { SessionStore } from '../src/adapters/session-store/SessionStore';

/** A session this tab already holds (`token` and `key`), or none, for a test that is not about pairing. */
export function aConsoleSession({
  href = 'http://office/',
  token,
  key = 'key',
}: {
  href?: string;
  token?: string;
  key?: string;
} = {}): ConsoleSession {
  const items = new Map<string, string>(
    token ? [['cubo.session', JSON.stringify({ token, key })]] : [],
  );
  const { hash } = new URL(href);
  return new ConsoleSession(
    { href, hash },
    { replaceState: () => undefined },
    new SessionStore({
      getItem: (name) => items.get(name) ?? null,
      setItem: (name, value) => void items.set(name, value),
      removeItem: (name) => void items.delete(name),
    }),
    { removeItem: () => undefined },
    { postMessage: () => undefined, addEventListener: () => undefined },
    async () => new Response('{}', { status: 500 }),
    { setTimeout: () => 0, clearTimeout: () => undefined },
  );
}
