import { LocalStore } from '../local-store/LocalStore';
import { AccessToken } from './AccessToken';

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe('AccessToken', () => {
  afterEach(() => vi.clearAllMocks());

  describe('Behavior', () => {
    it('keeps the token from the link and hides it, once', () => {
      // Arrange
      const storage = memoryStorage();
      const history = { replaceState: vi.fn() };
      const accessToken = new AccessToken(
        { href: 'http://127.0.0.1:4517/floors/f1?token=abc&view=board#top' },
        history,
        new LocalStore(storage),
      );

      // Act
      const tokens = [accessToken.read(), accessToken.read()];

      // Assert
      expect({
        tokens,
        stored: storage.items.get('cubo.token'),
        replaced: history.replaceState.mock.calls,
      }).toEqual({
        tokens: ['abc', 'abc'],
        stored: 'abc',
        replaced: [[null, '', '/floors/f1?view=board#top']],
      });
    });

    it('uses the kept token when the link has none', () => {
      // Arrange
      const history = { replaceState: vi.fn() };
      const accessToken = new AccessToken(
        { href: 'http://127.0.0.1:4517/' },
        history,
        new LocalStore(memoryStorage({ 'xp-office.token': 'kept' })),
      );

      // Act
      const token = accessToken.read();

      // Assert
      expect({ token, replaced: history.replaceState.mock.calls }).toEqual({
        token: 'kept',
        replaced: [],
      });
    });

    it('has no token on a first visit without a link', () => {
      // Arrange
      const accessToken = new AccessToken(
        { href: 'http://127.0.0.1:4517/' },
        { replaceState: vi.fn() },
        new LocalStore(memoryStorage()),
      );

      // Act
      const tokens = [accessToken.read(), accessToken.read()];

      // Assert
      expect(tokens).toEqual([undefined, undefined]);
    });

    it.each([
      ['http://127.0.0.1:4517/floors/x', 'ws://127.0.0.1:4517/api/events?token=t%26'],
      ['https://office.example/', 'wss://office.example/api/events?token=t%26'],
    ])('points at the event socket of %s', (href, expected) => {
      // Arrange
      const accessToken = new AccessToken(
        { href },
        { replaceState: vi.fn() },
        new LocalStore(memoryStorage()),
      );

      // Act
      const url = accessToken.eventsUrl('t&');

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
      const accessToken = new AccessToken(
        { href },
        { replaceState: vi.fn() },
        new LocalStore(memoryStorage()),
      );

      // Act
      const url = accessToken.browserUrl('t&', 'task:a');

      // Assert
      expect(url).toBe(expected);
    });
  });
});
