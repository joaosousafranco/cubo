import { aSnapshot } from '../test/fixtures';
import { backoff, ServerEventStream, type SocketLike } from './ServerEventStream';

class FakeSocket implements SocketLike {
  readonly listeners: Record<string, ((message: { data: unknown }) => void)[]> = {};
  closed = false;

  constructor(readonly url: string) {}

  addEventListener(type: string, listener: (message: { data: unknown }) => void): void {
    this.listeners[type] = [...(this.listeners[type] ?? []), listener];
  }

  close(): void {
    this.closed = true;
    this.fire('close');
  }

  fire(type: string, data?: unknown): void {
    for (const listener of this.listeners[type] ?? []) listener({ data });
  }
}

function streamWithSockets() {
  const sockets: FakeSocket[] = [];
  const stream = new ServerEventStream({
    url: 'ws://office/api/events?token=t',
    socket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    retryDelay: (attempt) => (attempt + 1) * 100,
  });
  const events: unknown[] = [];
  const statuses: string[] = [];
  const handlers = {
    onEvent: (event: unknown) => events.push(event),
    onStatus: (status: string) => statuses.push(status),
  };
  return { stream, sockets, events, statuses, handlers };
}

describe('ServerEventStream', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reports the connection and passes on server events', () => {
    // Arrange
    const { stream, sockets, events, statuses, handlers } = streamWithSockets();
    const snapshot = aSnapshot();

    // Act
    stream.open(handlers);
    sockets[0]?.fire('open');
    sockets[0]?.fire('message', JSON.stringify({ type: 'snapshot', snapshot }));
    sockets[0]?.fire('message', 'not json');
    sockets[0]?.fire('message', JSON.stringify({ type: 'unknown' }));

    // Assert
    expect({ url: sockets[0]?.url, events, statuses }).toEqual({
      url: 'ws://office/api/events?token=t',
      events: [{ type: 'snapshot', snapshot }],
      statuses: ['online'],
    });
  });

  it('reconnects with growing delays and resets them once connected', () => {
    // Arrange
    const { stream, sockets, statuses, handlers } = streamWithSockets();
    stream.open(handlers);

    // Act
    sockets[0]?.fire('close');
    vi.advanceTimersByTime(100);
    sockets[1]?.fire('close');
    vi.advanceTimersByTime(199);
    const beforeSecondRetry = sockets.length;
    vi.advanceTimersByTime(1);
    sockets[2]?.fire('open');
    sockets[2]?.fire('close');
    vi.advanceTimersByTime(100);

    // Assert
    expect({ beforeSecondRetry, sockets: sockets.length, statuses }).toEqual({
      beforeSecondRetry: 2,
      sockets: 4,
      statuses: ['offline', 'offline', 'online', 'offline'],
    });
  });

  it('stops for good when closed', () => {
    // Arrange
    const { stream, sockets, statuses, handlers } = streamWithSockets();
    const stop = stream.open(handlers);
    sockets[0]?.fire('close');

    // Act
    stop();
    vi.advanceTimersByTime(10_000);

    // Assert
    expect({ sockets: sockets.length, closed: sockets[0]?.closed, statuses }).toEqual({
      sockets: 1,
      closed: true,
      statuses: ['offline'],
    });
  });

  it('uses browser web sockets by default', () => {
    // Arrange
    const created: string[] = [];
    vi.stubGlobal(
      'WebSocket',
      class {
        constructor(url: string) {
          created.push(url);
        }
        addEventListener() {}
        close() {}
      },
    );

    // Act
    new ServerEventStream({ url: 'ws://office/api/events' }).open({ onEvent: vi.fn(), onStatus: vi.fn() });
    vi.unstubAllGlobals();

    // Assert
    expect(created).toEqual(['ws://office/api/events']);
  });
});

describe('backoff', () => {
  it('doubles up to ten seconds', () => {
    // Act
    const delays = [0, 1, 2, 5, 10].map(backoff);

    // Assert
    expect(delays).toEqual([500, 1000, 2000, 10_000, 10_000]);
  });
});
