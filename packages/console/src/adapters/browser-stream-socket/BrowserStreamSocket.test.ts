import { AccessToken } from '../access-token/AccessToken';
import { LocalStore } from '../local-store/LocalStore';
import { BrowserStreamSocket, type StreamSocketLike } from './BrowserStreamSocket';

class FakeSocket implements StreamSocketLike {
  binaryType: 'arraybuffer' | 'blob' = 'blob';
  readyState = 0;
  readonly sent: string[] = [];
  closed = false;
  private readonly listeners: Record<string, ((message: { data: unknown }) => void)[]> = {};

  constructor(readonly url: string) {}

  addEventListener(type: string, listener: (message: { data: unknown }) => void): void {
    this.listeners[type] = [...(this.listeners[type] ?? []), listener];
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.fire('close');
  }

  fire(type: string, data?: unknown): void {
    if (type === 'open') this.readyState = 1;
    for (const listener of this.listeners[type] ?? []) listener({ data });
  }
}

function setup(token?: string) {
  const store = new Map<string, string>(token ? [['cubo.token', token]] : []);
  const accessToken = new AccessToken(
    { href: 'http://office/floors/f1' },
    { replaceState: vi.fn() },
    new LocalStore({
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    } as Storage),
  );
  const sockets: FakeSocket[] = [];
  const streams = new BrowserStreamSocket(accessToken, (url) => {
    const socket = new FakeSocket(url);
    sockets.push(socket);
    return socket;
  });
  const frames: [number[], number, number][] = [];
  const pages: unknown[] = [];
  const ended: string[] = [];
  const handlers = {
    onFrame: (bytes: Uint8Array, width: number, height: number) =>
      frames.push([[...bytes], width, height]),
    onPage: (page: unknown) => pages.push(page),
    onEnded: () => ended.push('ended'),
  };
  return { streams, sockets, frames, pages, ended, handlers };
}

/** A picture as the office sends it: width and height, then the JPEG. */
function picture(width: number, height: number, ...jpeg: number[]): ArrayBuffer {
  const bytes = new Uint8Array(8 + jpeg.length);
  const header = new DataView(bytes.buffer);
  header.setUint32(0, width);
  header.setUint32(4, height);
  bytes.set(jpeg, 8);
  return bytes.buffer;
}

describe('BrowserStreamSocket', () => {
  describe('happy path', () => {
    it('opens a socket for the tab with the token, asking for binary pictures', () => {
      // Arrange
      const { streams, sockets, handlers } = setup('secret');

      // Act
      streams.open('web-1', handlers);

      // Assert
      expect([sockets[0]?.url, sockets[0]?.binaryType]).toEqual([
        'ws://office/api/browser?token=secret&tabId=web-1',
        'arraybuffer',
      ]);
    });

    it('holds what is sent until the socket opens, in order, and sends at once after', () => {
      // Arrange
      const { streams, sockets, handlers } = setup('secret');
      const handle = streams.open('web-1', handlers);
      const socket = sockets[0] as FakeSocket;

      // Act
      handle.size(800, 600, 2);
      handle.send({ kind: 'text', text: 'hi' });
      const before = [...socket.sent];
      socket.fire('open');
      handle.shown();

      // Assert
      expect([before, socket.sent.map((text) => JSON.parse(text))]).toEqual([
        [],
        [
          { kind: 'size', width: 800, height: 600, scale: 2 },
          { kind: 'text', text: 'hi' },
          { kind: 'shown' },
        ],
      ]);
    });

    it('reads a picture’s size from its header and hands over the JPEG', () => {
      // Arrange
      const { streams, sockets, frames, handlers } = setup('secret');
      streams.open('web-1', handlers);

      // Act
      sockets[0]?.fire('message', picture(1280, 800, 255, 216, 1));

      // Assert
      expect(frames).toEqual([[[255, 216, 1], 1280, 800]]);
    });

    it('tells the page’s address and source', () => {
      // Arrange
      const { streams, sockets, pages, handlers } = setup('secret');
      streams.open('web-1', handlers);

      // Act
      sockets[0]?.fire(
        'message',
        JSON.stringify({ kind: 'page', url: 'http://a/', source: 'testRun' }),
      );
      sockets[0]?.fire('message', JSON.stringify({ kind: 'page' }));

      // Assert
      expect(pages).toEqual([
        { url: 'http://a/', source: 'testRun' },
        { url: undefined, source: undefined },
      ]);
    });

    it('tells when the office ends the view, but not when the pane closes it', () => {
      // Arrange
      const { streams, sockets, ended, handlers } = setup('secret');
      streams.open('web-1', handlers);
      const closing = streams.open('web-2', handlers);

      // Act
      sockets[0]?.fire('close');
      closing.close();

      // Assert
      expect([ended, sockets[1]?.closed]).toEqual([['ended'], true]);
    });

    it('works with only the frames handled, and with no token held', () => {
      // Arrange
      const { streams, sockets, frames } = setup();
      streams.open('web-1', {
        onFrame: (bytes, width, height) => frames.push([[...bytes], width, height]),
      });

      // Act
      sockets[0]?.fire('message', JSON.stringify({ kind: 'page', url: 'x' }));
      sockets[0]?.fire('close');
      sockets[0]?.fire('message', picture(1, 1, 7));

      // Assert
      expect([sockets[0]?.url, frames]).toEqual([
        'ws://office/api/browser?token=&tabId=web-1',
        [[[7], 1, 1]],
      ]);
    });
  });

  describe('default socket', () => {
    it('is a WebSocket of the browser', () => {
      // Arrange
      const urls: string[] = [];
      vi.stubGlobal(
        'WebSocket',
        class {
          binaryType = 'blob';
          readyState = 0;
          constructor(url: string) {
            urls.push(url);
          }
          addEventListener(): void {}
        },
      );
      const accessToken = new AccessToken(
        { href: 'http://office/' },
        { replaceState: vi.fn() },
        new LocalStore({ getItem: () => 'k', setItem: () => undefined } as unknown as Storage),
      );

      // Act
      new BrowserStreamSocket(accessToken).open('web-1', { onFrame: () => undefined });
      vi.unstubAllGlobals();

      // Assert
      expect(urls).toEqual(['ws://office/api/browser?token=k&tabId=web-1']);
    });
  });

  describe('error handling', () => {
    it('ignores a picture with no JPEG, and text that is not a page notice', () => {
      // Arrange
      const { streams, sockets, frames, pages, handlers } = setup('secret');
      streams.open('web-1', handlers);

      // Act
      sockets[0]?.fire('message', picture(1, 1));
      sockets[0]?.fire('message', 'not json');
      sockets[0]?.fire('message', JSON.stringify({ kind: 'dance' }));

      // Assert
      expect([frames, pages]).toEqual([[], []]);
    });
  });
});
