import { RequestGuard } from './RequestGuard';

const TOKEN = 'secret-token';

describe('RequestGuard', () => {
  const guard = new RequestGuard({ token: TOKEN, allowAnyHost: false });

  it.each([['localhost:4517'], ['127.0.0.1:4517'], ['[::1]:4517'], ['LOCALHOST']])(
    'lets pages through on the loopback host %s',
    (host) => {
      // Act
      const verdict = guard.check({ host, url: '/', authorization: undefined });

      // Assert
      expect(verdict).toBe('allowed');
    },
  );

  it.each([['evil.example.com'], ['192.168.1.4:4517'], [undefined]])('refuses the host %s', (host) => {
    // Act
    const verdict = guard.check({ host, url: '/', authorization: undefined });

    // Assert
    expect(verdict).toBe('wrong-host');
  });

  it('accepts any host when remote access is on', () => {
    // Arrange
    const open = new RequestGuard({ token: TOKEN, allowAnyHost: true });

    // Act
    const verdict = open.check({ host: '192.168.1.4:4517', url: '/', authorization: undefined });

    // Assert
    expect(verdict).toBe('allowed');
  });

  it('accepts the token as a bearer header', () => {
    // Act
    const verdict = guard.check({ host: 'localhost', url: '/api/snapshot', authorization: `Bearer ${TOKEN}` });

    // Assert
    expect(verdict).toBe('allowed');
  });

  it('accepts the token as a query parameter', () => {
    // Act
    const verdict = guard.check({ host: 'localhost', url: `/api/events?token=${TOKEN}`, authorization: undefined });

    // Assert
    expect(verdict).toBe('allowed');
  });

  it.each([
    [undefined, '/api/snapshot'],
    ['Bearer wrong-token!', '/api/snapshot'],
    ['Bearer short', '/api/snapshot'],
    ['Basic abc', '/api/snapshot?token=nope'],
  ])('refuses the api with authorization %s', (authorization, url) => {
    // Act
    const verdict = guard.check({ host: 'localhost', url, authorization });

    // Assert
    expect(verdict).toBe('unauthorized');
  });
});
