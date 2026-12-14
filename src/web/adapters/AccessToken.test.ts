import { eventsUrl, readAccessToken } from './AccessToken';

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe('readAccessToken', () => {
  it('keeps the token from the link and hides it', () => {
    // Arrange
    const storage = memoryStorage();
    const history = { replaceState: vi.fn() };

    // Act
    const token = readAccessToken(
      { href: 'http://127.0.0.1:4517/floors/f1?token=abc&view=board#top' },
      history,
      storage,
    );

    // Assert
    expect({ token, stored: storage.items.get('cubo.token'), replaced: history.replaceState.mock.calls }).toEqual({
      token: 'abc',
      stored: 'abc',
      replaced: [[null, '', '/floors/f1?view=board#top']],
    });
  });

  it('uses the kept token when the link has none', () => {
    // Arrange
    const history = { replaceState: vi.fn() };

    // Act
    const token = readAccessToken(
      { href: 'http://127.0.0.1:4517/' },
      history,
      memoryStorage({ 'xp-office.token': 'kept' }),
    );

    // Assert
    expect({ token, replaced: history.replaceState.mock.calls }).toEqual({ token: 'kept', replaced: [] });
  });

  it('has no token on a first visit without a link', () => {
    // Act
    const token = readAccessToken({ href: 'http://127.0.0.1:4517/' }, { replaceState: vi.fn() }, memoryStorage());

    // Assert
    expect(token).toBeUndefined();
  });
});

describe('eventsUrl', () => {
  it.each([
    ['http://127.0.0.1:4517/floors/x', 'ws://127.0.0.1:4517/api/events?token=t%26'],
    ['https://office.example/', 'wss://office.example/api/events?token=t%26'],
  ])('points at the event socket of %s', (href, expected) => {
    // Act
    const url = eventsUrl({ href }, 't&');

    // Assert
    expect(url).toBe(expected);
  });
});
