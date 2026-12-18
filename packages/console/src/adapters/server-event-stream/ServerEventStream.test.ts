import { aSnapshot } from '../../../test/fixtures';
import { ResponseSchemas } from '../response-schemas/ResponseSchemas';
import { ServerEventStream, type SocketLike } from './ServerEventStream';

const URL_OF_EVENTS = 'ws://office/api/events?token=t';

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
  const stream = new ServerEventStream(
    new ResponseSchemas(),
    (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    (attempt) => (attempt + 1) * 100,
  );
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
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  describe('Behavior', () => {
    it('reports the connection and passes on server events', () => {
      // Arrange
      const { stream, sockets, events, statuses, handlers } = streamWithSockets();
      const snapshot = aSnapshot();

      // Act
      stream.open(URL_OF_EVENTS, handlers);
      sockets[0]?.fire('open');
      sockets[0]?.fire('message', JSON.stringify({ type: 'snapshot', snapshot }));
      sockets[0]?.fire('message', 'not json');
      sockets[0]?.fire('message', JSON.stringify({ type: 'unknown' }));

      // Assert
      expect({ url: sockets[0]?.url, events, statuses }).toEqual({
        url: URL_OF_EVENTS,
        events: [{ type: 'snapshot', snapshot }],
        statuses: ['online'],
      });
    });

    it('reconnects with growing delays and resets them once connected', () => {
      // Arrange
      const { stream, sockets, statuses, handlers } = streamWithSockets();
      stream.open(URL_OF_EVENTS, handlers);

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
      const stop = stream.open(URL_OF_EVENTS, handlers);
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

    it('uses browser web sockets by default, retrying with growing delays', () => {
      // Arrange
      const created: string[] = [];
      const closers: (() => void)[] = [];
      vi.stubGlobal(
        'WebSocket',
        class {
          constructor(url: string) {
            created.push(url);
          }
          addEventListener(type: string, listener: () => void) {
            if (type === 'close') closers.push(listener);
          }
          close() {}
        },
      );

      // Act
      new ServerEventStream(new ResponseSchemas()).open('ws://office/api/events', {
        onEvent: vi.fn(),
        onStatus: vi.fn(),
      });
      closers[0]?.();
      vi.advanceTimersByTime(499);
      const beforeRetry = created.length;
      vi.advanceTimersByTime(1);
      vi.unstubAllGlobals();

      // Assert
      expect({ beforeRetry, created }).toEqual({
        beforeRetry: 1,
        created: ['ws://office/api/events', 'ws://office/api/events'],
      });
    });

    it('doubles its delay up to ten seconds', () => {
      // Arrange
      const stream = new ServerEventStream(new ResponseSchemas());

      // Act
      const delays = [0, 1, 2, 5, 10].map((attempt) => stream.backoff(attempt));

      // Assert
      expect(delays).toEqual([500, 1000, 2000, 10_000, 10_000]);
    });
  });
});
