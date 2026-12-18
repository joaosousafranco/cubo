import { BrowserFailure } from '../../domain/models/BrowserFailure';
import { CdpConnection } from '../cdp-connection/CdpConnection';
import { CdpSockets } from './CdpSockets';

describe('CdpSockets', () => {
  const sockets = new CdpSockets();

  type Handler = (event: { data?: unknown }) => void;

  class FakeWebSocket {
    static last: FakeWebSocket | undefined;
    static outcome: 'open' | 'error' | 'silent' = 'open';
    readonly handlers = new Map<string, Handler[]>();
    readonly sent: string[] = [];
    closed = false;

    constructor(readonly url: string) {
      FakeWebSocket.last = this;
      queueMicrotask(() => {
        if (FakeWebSocket.outcome !== 'silent') this.fire(FakeWebSocket.outcome, {});
      });
    }

    addEventListener(type: string, handler: Handler): void {
      this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
    }

    send(text: string): void {
      this.sent.push(text);
    }

    close(): void {
      this.closed = true;
    }

    fire(type: string, event: { data?: unknown }): void {
      for (const handler of this.handlers.get(type) ?? []) handler(event);
    }
  }

  beforeEach(() => {
    vi.stubGlobal('WebSocket', FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWebSocket.outcome = 'open';
  });

  it('opens a socket that sends, hears, closes and says when it closed', async () => {
    // Arrange
    const heard: string[] = [];
    let closed = false;

    // Act
    const [socket] = await sockets.open('ws://127.0.0.1:9222/devtools/browser/x');
    socket?.onMessage((text) => heard.push(text));
    socket?.onClose(() => {
      closed = true;
    });
    socket?.send('{"id":1}');
    FakeWebSocket.last?.fire('message', { data: '{"id":1,"result":{}}' });
    FakeWebSocket.last?.fire('close', {});
    socket?.close();

    // Assert
    expect([
      FakeWebSocket.last?.url,
      FakeWebSocket.last?.sent,
      heard,
      closed,
      FakeWebSocket.last?.closed,
    ]).toEqual([
      'ws://127.0.0.1:9222/devtools/browser/x',
      ['{"id":1}'],
      ['{"id":1,"result":{}}'],
      true,
      true,
    ]);
  });

  it('says when the browser cannot be reached', async () => {
    // Arrange
    FakeWebSocket.outcome = 'error';

    // Act
    const [, failure] = await sockets.open('ws://127.0.0.1:1/x');

    // Assert
    expect(failure).toEqual(new BrowserFailure('The browser could not be reached.'));
  });

  it('gives up on a browser that does not answer', async () => {
    // Arrange
    FakeWebSocket.outcome = 'silent';
    class QuickSockets extends CdpSockets {
      protected override readonly timeoutMs = 5;
    }
    const quick = new QuickSockets();

    // Act
    const [, failure] = await quick.open('ws://127.0.0.1:1/x');

    // Assert
    expect([failure, FakeWebSocket.last?.closed]).toEqual([
      new BrowserFailure('The browser did not answer.'),
      true,
    ]);
  });

  it('connects to a browser over a socket it opens', async () => {
    // Act
    const [connection] = await sockets.connect('ws://127.0.0.1:9222/devtools/browser/x');

    // Assert
    expect(connection).toBeInstanceOf(CdpConnection);
  });

  it('says when it cannot connect', async () => {
    // Arrange
    FakeWebSocket.outcome = 'error';

    // Act
    const [, failure] = await sockets.connect('ws://127.0.0.1:1/x');

    // Assert
    expect(failure).toEqual(new BrowserFailure('The browser could not be reached.'));
  });
});
