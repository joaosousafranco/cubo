import { SessionStore } from '../session-store/SessionStore';
import { ConsoleSession, PAIRING_ASK_MS, type SessionChannel } from './ConsoleSession';

/** The browser's channel between tabs: what one session posts, the others hear. */
class Tabs {
  private readonly listeners = new Map<SessionChannel, ((event: { data: unknown }) => void)[]>();

  channel(): SessionChannel {
    const own: SessionChannel = {
      postMessage: (data) => {
        for (const [channel, listeners] of this.listeners)
          if (channel !== own) for (const listener of listeners) listener({ data });
      },
      addEventListener: (_type, listener) => {
        this.listeners.set(own, [...(this.listeners.get(own) ?? []), listener]);
      },
    };
    return own;
  }
}

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

const PAIRED = { token: 'tok', key: 'k' };
const reply = (status: number, body: unknown) => async () =>
  new Response(JSON.stringify(body), { status });

function tab({
  href = 'http://127.0.0.1:4517/floors/f1#pair=abc_DEF-1',
  stored = {},
  channel = new Tabs().channel(),
  send = reply(200, PAIRED),
}: {
  href?: string;
  stored?: Record<string, string>;
  channel?: SessionChannel;
  send?: (url: string, init: RequestInit) => Promise<Response>;
} = {}) {
  const session = memoryStorage(stored);
  const local = memoryStorage({ 'cubo.token': 'old', 'xp-office.token': 'older' });
  const replaced: string[][] = [];
  const sent: { url: string; init: RequestInit }[] = [];
  const timers: { action: () => void; ms: number; cleared: boolean }[] = [];
  const { hash } = new URL(href);
  const removed: string[] = [];
  const consoleSession = new ConsoleSession(
    { href, hash },
    { replaceState: (_data, _unused, url) => void replaced.push([url]) },
    new SessionStore(session),
    { removeItem: (key) => void removed.push(key) },
    channel,
    (url, init) => {
      sent.push({ url, init });
      return send(url, init);
    },
    {
      setTimeout: (action, ms) => {
        timers.push({ action, ms, cleared: false });
        return timers.length - 1;
      },
      clearTimeout: (timer) => {
        const found = timers[Number(timer)];
        if (found) found.cleared = true;
      },
    },
  );
  return { consoleSession, session, local, replaced, sent, timers, removed };
}

describe('ConsoleSession', () => {
  describe('Behavior', () => {
    it('swaps the code in the link, removes it from the address at once, and keeps the session for this tab only', async () => {
      // Arrange
      const { consoleSession, session, replaced, sent, removed } = tab();

      // Act
      const outcome = await consoleSession.start();

      // Assert
      expect({
        outcome,
        token: consoleSession.token(),
        key: consoleSession.key(),
        replaced,
        sent: sent.map(({ url, init }) => [url, init.method, init.body]),
        stored: session.items.get('cubo.session'),
        legacyRemoved: removed,
      }).toEqual({
        outcome: 'paired',
        token: 'tok',
        key: 'k',
        replaced: [['/floors/f1']],
        sent: [['http://127.0.0.1:4517/api/pair', 'POST', '{"code":"abc_DEF-1"}']],
        stored: JSON.stringify(PAIRED),
        legacyRemoved: ['cubo.token', 'xp-office.token'],
      });
    });

    it('swaps the code once however many times it is asked to start', async () => {
      // Arrange
      const { consoleSession, sent } = tab();

      // Act
      const outcomes = await Promise.all([consoleSession.start(), consoleSession.start()]);

      // Assert
      expect({ outcomes, swaps: sent.length }).toEqual({
        outcomes: ['paired', 'paired'],
        swaps: 1,
      });
    });

    it('uses the session this tab kept when the page has no link, checks it at the office, and asks no tab', async () => {
      // Arrange
      const channel = new Tabs().channel();
      const post = vi.spyOn(channel, 'postMessage');
      const { consoleSession, sent, timers } = tab({
        href: 'http://127.0.0.1:4517/floors/f1',
        stored: { 'cubo.session': JSON.stringify(PAIRED) },
        channel,
        send: reply(200, { paired: true }),
      });

      // Act
      const outcome = await consoleSession.start();

      // Assert
      expect({
        outcome,
        token: consoleSession.token(),
        sent: sent.map(({ url, init }) => [url, init.method, init.headers]),
        post: post.mock.calls,
        timers,
      }).toEqual({
        outcome: 'paired',
        token: 'tok',
        sent: [
          [
            'http://127.0.0.1:4517/api/pair/status',
            'GET',
            { Authorization: 'Bearer tok', 'Cubo-Console-Key': 'k' },
          ],
        ],
        post: [],
        timers: [],
      });
    });

    it('removes a link’s token from the address on load, keeps the rest, and then asks to pair', async () => {
      // Arrange
      const { consoleSession, replaced, sent, timers } = tab({
        href: 'http://127.0.0.1:4517/floors/f1?token=old-secret&x=1#section',
      });

      // Act
      const started = consoleSession.start();
      timers[0]?.action();
      const outcome = await started;

      // Assert
      expect({ outcome, replaced, sent, token: consoleSession.token() }).toEqual({
        outcome: 'unpaired',
        replaced: [['/floors/f1?x=1#section']],
        sent: [],
        token: undefined,
      });
    });

    it('removes a link’s token from the address when the same link carries a code', async () => {
      // Arrange
      const { consoleSession, replaced } = tab({
        href: 'http://127.0.0.1:4517/floors/f1?token=old-secret&x=1#pair=abc_DEF-1',
      });

      // Act
      const outcome = await consoleSession.start();

      // Assert
      expect({ outcome, replaced }).toEqual({ outcome: 'paired', replaced: [['/floors/f1?x=1']] });
    });

    it('leaves the address alone when it has no token and no code', async () => {
      // Arrange
      const { consoleSession, replaced, timers } = tab({
        href: 'http://127.0.0.1:4517/floors/f1?x=1',
      });

      // Act
      const started = consoleSession.start();
      timers[0]?.action();
      await started;

      // Assert
      expect(replaced).toEqual([]);
    });

    it.each([
      ['the office says it does not hold the key', reply(200, { paired: false })],
      ['the office refuses the token', reply(401, { name: 'UnauthorizedFailure' })],
    ])('drops a kept session when %s, and asks to pair', async (_name, send) => {
      // Arrange
      const { consoleSession, session, sent, timers } = tab({
        href: 'http://127.0.0.1:4517/floors/f1',
        stored: { 'cubo.session': JSON.stringify(PAIRED) },
        send,
      });

      // Act
      const outcome = await consoleSession.start();

      // Assert
      expect({
        outcome,
        token: consoleSession.token(),
        key: consoleSession.key(),
        stored: [...session.items.keys()],
        asked: sent.length,
        waits: timers.length,
      }).toEqual({
        outcome: 'unpaired',
        token: undefined,
        key: undefined,
        stored: [],
        asked: 1,
        waits: 0,
      });
    });

    it.each([
      ['the office cannot be reached', () => Promise.reject(new Error('offline'))],
      ['the office answers with an error', reply(500, {})],
      ['the answer is not JSON', async () => new Response('<html>', { status: 200 })],
    ])('keeps a kept session when %s, since nothing says it is stale', async (_name, send) => {
      // Arrange
      const { consoleSession, session } = tab({
        href: 'http://127.0.0.1:4517/floors/f1',
        stored: { 'cubo.session': JSON.stringify(PAIRED) },
        send,
      });

      // Act
      const outcome = await consoleSession.start();

      // Assert
      expect({
        outcome,
        token: consoleSession.token(),
        stored: session.items.has('cubo.session'),
      }).toEqual({
        outcome: 'paired',
        token: 'tok',
        stored: true,
      });
    });

    it('never writes the token or the key to localStorage', async () => {
      // Arrange
      const { consoleSession, local } = tab();

      // Act
      await consoleSession.start();

      // Assert
      expect([...local.items.values()]).toEqual(['old', 'older']);
    });

    it('hands the session to a second tab of the same browser that asks for it', async () => {
      // Arrange
      const tabs = new Tabs();
      const first = tab({ channel: tabs.channel() });
      await first.consoleSession.start();
      const second = tab({ href: 'http://127.0.0.1:4517/', channel: tabs.channel() });

      // Act
      const outcome = second.consoleSession.start();
      await outcome;

      // Assert
      expect({
        outcome: await outcome,
        token: second.consoleSession.token(),
        key: second.consoleSession.key(),
        sent: second.sent,
        stored: second.session.items.get('cubo.session'),
        waited: second.timers.map(({ ms, cleared }) => [ms, cleared]),
      }).toEqual({
        outcome: 'paired',
        token: 'tok',
        key: 'k',
        sent: [],
        stored: JSON.stringify(PAIRED),
        waited: [[PAIRING_ASK_MS, true]],
      });
    });

    it('takes a new session another tab pairs with, once the office was restarted', async () => {
      // Arrange
      const tabs = new Tabs();
      const open = tab({
        href: 'http://127.0.0.1:4517/',
        stored: { 'cubo.session': JSON.stringify({ token: 'tok', key: 'old' }) },
        channel: tabs.channel(),
      });
      await open.consoleSession.start();
      const fresh = tab({ channel: tabs.channel() });

      // Act
      await fresh.consoleSession.start();

      // Assert
      expect({
        key: open.consoleSession.key(),
        stored: open.session.items.get('cubo.session'),
      }).toEqual({
        key: 'k',
        stored: JSON.stringify(PAIRED),
      });
    });

    it.each([
      ['not a message', 'hello'],
      ['no kind', {}],
      ['another kind', { kind: 'other', ...PAIRED }],
      ['a session with no key', { kind: 'session', token: 'x' }],
    ])('ignores %s from another tab', async (_name, data) => {
      // Arrange
      const tabs = new Tabs();
      const other = tabs.channel();
      const open = tab({ channel: tabs.channel() });
      await open.consoleSession.start();

      // Act
      other.postMessage(data);

      // Assert
      expect(open.consoleSession.key()).toBe('k');
    });

    it('answers no other tab before it is paired', async () => {
      // Arrange
      const tabs = new Tabs();
      const asker = tabs.channel();
      const heard: unknown[] = [];
      asker.addEventListener('message', ({ data }) => void heard.push(data));
      const unpaired = tab({ href: 'http://127.0.0.1:4517/', channel: tabs.channel() });
      const started = unpaired.consoleSession.start();

      // Act
      asker.postMessage({ kind: 'ask' });
      unpaired.timers[0]?.action();
      await started;

      // Assert
      // Only the unpaired tab's own question: it had no session to answer with.
      expect(heard).toEqual([{ kind: 'ask' }]);
    });
  });

  describe('A key the office refuses', () => {
    const paired = () =>
      tab({
        href: 'http://127.0.0.1:4517/',
        stored: { 'cubo.session': JSON.stringify(PAIRED) },
        send: reply(200, { paired: true }),
      });

    it('is forgotten: the tab keeps its token to read and chat on, holds no key, and keeps nothing for a reload', async () => {
      // Arrange
      const open = paired();
      await open.consoleSession.start();
      const told: boolean[] = [];
      open.consoleSession.onKey((held) => void told.push(held));

      // Act
      open.consoleSession.forgetKey();
      open.consoleSession.forgetKey();

      // Assert
      expect({
        token: open.consoleSession.token(),
        key: open.consoleSession.key(),
        stored: open.session.items.get('cubo.session'),
        told,
      }).toEqual({ token: 'tok', key: undefined, stored: undefined, told: [false] });
    });

    it('is not offered to another tab that asks, once it is forgotten', async () => {
      // Arrange
      const tabs = new Tabs();
      const other = tabs.channel();
      const heard: unknown[] = [];
      other.addEventListener('message', ({ data }) => void heard.push(data));
      const open = tab({
        href: 'http://127.0.0.1:4517/',
        stored: { 'cubo.session': JSON.stringify(PAIRED) },
        channel: tabs.channel(),
        send: reply(200, { paired: true }),
      });
      await open.consoleSession.start();
      open.consoleSession.forgetKey();

      // Act
      other.postMessage({ kind: 'ask' });

      // Assert
      expect(heard).toEqual([]);
    });

    it('tells the listeners when another tab brings a key, and stops telling one that left', async () => {
      // Arrange
      const tabs = new Tabs();
      const other = tabs.channel();
      const open = tab({ channel: tabs.channel() });
      await open.consoleSession.start();
      open.consoleSession.forgetKey();
      const told: boolean[] = [];
      const leave = open.consoleSession.onKey((held) => void told.push(held));
      const left = open.consoleSession.onKey(() => {
        throw new Error('left already');
      });
      left();

      // Act
      other.postMessage({ kind: 'session', token: 'tok', key: 'fresh' });
      leave();
      other.postMessage({ kind: 'session', token: 'tok', key: 'later' });

      // Assert
      expect({ told, key: open.consoleSession.key() }).toEqual({ told: [true], key: 'later' });
    });
  });

  describe('#holdsKey', () => {
    it.each([
      ['holds it', 200, { paired: true }, true],
      ['has lost it', 200, { paired: false }, false],
      ['answers something else', 200, { other: 1 }, undefined],
      ['refuses', 401, { name: 'UnauthorizedFailure' }, undefined],
    ])('says whether the office %s', async (_name, status, body, expected) => {
      // Arrange
      const open = tab({
        href: 'http://127.0.0.1:4517/',
        stored: { 'cubo.session': JSON.stringify(PAIRED) },
        send: reply(status, body),
      });

      // Act
      const held = await open.consoleSession.holdsKey();

      // Assert
      expect({ held, headers: open.sent[0]?.init.headers }).toEqual({
        held: expected,
        headers: { Authorization: 'Bearer tok', 'Cubo-Console-Key': 'k' },
      });
    });

    it('asks with the token alone once the key is forgotten, and says nothing when the office cannot be reached or there is no session', async () => {
      // Arrange
      const unpaired = tab({ href: 'http://127.0.0.1:4517/' });
      const open = tab({
        href: 'http://127.0.0.1:4517/',
        stored: { 'cubo.session': JSON.stringify(PAIRED) },
        send: async () => {
          throw new Error('offline');
        },
      });
      open.consoleSession.forgetKey();

      // Act
      const none = await unpaired.consoleSession.holdsKey();
      const offline = await open.consoleSession.holdsKey();

      // Assert
      expect({ none, offline, headers: open.sent[0]?.init.headers }).toEqual({
        none: undefined,
        offline: undefined,
        headers: { Authorization: 'Bearer tok' },
      });
    });
  });

  describe('#start with the key forgotten', () => {
    it('checks the office with the token alone, and tells a body that is not JSON from a status', async () => {
      // Arrange
      const open = tab({
        href: 'http://127.0.0.1:4517/',
        stored: { 'cubo.session': JSON.stringify(PAIRED) },
        send: async () => new Response('not json'),
      });
      open.consoleSession.forgetKey();

      // Act
      const held = await open.consoleSession.holdsKey();
      const outcome = await open.consoleSession.start();

      // Assert
      expect({ held, outcome, headers: open.sent[1]?.init.headers }).toEqual({
        held: undefined,
        outcome: 'paired',
        headers: { Authorization: 'Bearer tok' },
      });
    });
  });

  describe('Error handling', () => {
    it('is unpaired with no link, nothing kept and no tab answering within the wait', async () => {
      // Arrange
      const { consoleSession, timers } = tab({ href: 'http://127.0.0.1:4517/' });

      // Act
      const started = consoleSession.start();
      timers.find(({ ms }) => ms === PAIRING_ASK_MS)?.action();
      const outcome = await started;

      // Assert
      expect({ outcome, token: consoleSession.token(), key: consoleSession.key() }).toEqual({
        outcome: 'unpaired',
        token: undefined,
        key: undefined,
      });
    });

    it('ignores a kept session that is not one', async () => {
      // Arrange
      const { consoleSession, timers } = tab({
        href: 'http://127.0.0.1:4517/',
        stored: { 'cubo.session': '{not json' },
      });

      // Act
      const started = consoleSession.start();
      timers[0]?.action();
      const outcome = await started;

      // Assert
      expect({ outcome, token: consoleSession.token() }).toEqual({
        outcome: 'unpaired',
        token: undefined,
      });
    });

    it('ignores a kept session with a missing key', async () => {
      // Arrange
      const { consoleSession, timers } = tab({
        href: 'http://127.0.0.1:4517/',
        stored: { 'cubo.session': JSON.stringify({ token: 'tok' }) },
      });

      // Act
      const started = consoleSession.start();
      timers[0]?.action();

      // Assert
      expect(await started).toBe('unpaired');
    });

    it.each([
      ['used', reply(401, { name: 'PairingFailure', reason: 'used' }), 'used'],
      ['expired', reply(401, { name: 'PairingFailure', reason: 'expired' }), 'expired'],
      ['unknown', reply(401, { name: 'PairingFailure', reason: 'unknown' }), 'unpaired'],
      ['too many', reply(429, { name: 'PairingFailure', reason: 'too-many' }), 'unpaired'],
      ['another origin', reply(403, { name: 'WrongOriginFailure' }), 'unpaired'],
      ['a reply that is not a session', reply(200, { token: 'only' }), 'unpaired'],
      ['a reply that is not JSON', async () => new Response('<html>', { status: 502 }), 'unpaired'],
      ['no answer', () => Promise.reject(new Error('offline')), 'unpaired'],
    ])('says %s when the swap is refused, and keeps nothing', async (_name, send, expected) => {
      // Arrange
      const { consoleSession, session, replaced } = tab({ send });

      // Act
      const outcome = await consoleSession.start();

      // Assert
      expect({
        outcome,
        token: consoleSession.token(),
        stored: [...session.items.keys()],
        replaced,
      }).toEqual({ outcome: expected, token: undefined, stored: [], replaced: [['/floors/f1']] });
    });

    it('does not take a text that only looks like a link’s fragment for a code', async () => {
      // Arrange
      const { consoleSession, sent, timers } = tab({
        href: 'http://127.0.0.1:4517/#pair=a/b?c',
      });

      // Act
      const started = consoleSession.start();
      timers[0]?.action();
      await started;

      // Assert
      expect(sent).toEqual([]);
    });
  });

  describe('Addresses', () => {
    it.each([
      ['http://127.0.0.1:4517/floors/x', 'ws://127.0.0.1:4517/api/events?token=t%26'],
      ['https://office.example/', 'wss://office.example/api/events?token=t%26'],
    ])('points at the event socket of %s', (href, expected) => {
      // Arrange
      const { consoleSession } = tab({ href });

      // Act
      const url = consoleSession.eventsUrl('t&');

      // Assert
      expect(url).toBe(expected);
    });

    it.each([
      [
        'http://127.0.0.1:4517/floors/x',
        'ws://127.0.0.1:4517/api/browser?token=t%26&tabId=task%3Aa',
      ],
      ['https://office.example/', 'wss://office.example/api/browser?token=t%26&tabId=task%3Aa'],
    ])('points at the browser socket of %s', (href, expected) => {
      // Arrange
      const { consoleSession } = tab({ href });

      // Act
      const url = consoleSession.browserUrl('t&', 'task:a');

      // Assert
      expect(url).toBe(expected);
    });
  });
});
