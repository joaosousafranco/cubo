import type { IncomingMessage } from 'node:http';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import { WebSocket } from 'ws';
import { communicationTestingServer } from '../../../../test/CommunicationTesting';
import { AccessTokenFile } from '../../../adapters/access-token-file/AccessTokenFile';
import { RawFileToken } from '../../../adapters/raw-file-token/RawFileToken';
import type { FrameWatcher } from '../../../domain/models/Browser';
import { BrowserFailure } from '../../../domain/models/BrowserFailure';
import { BrowserTabNotFoundFailure } from '../../../domain/models/BrowserTabNotFoundFailure';
import { ConsoleOrigins } from '../../../domain/models/ConsoleOrigins';
import { RawToken } from '../../../domain/ports/RawToken';
import {
  BrowserStreams,
  type BrowserStreamWatch,
} from '../../../domain/services/browser-streams/BrowserStreams';
import { RequestGuard } from '../../middlewares/request-guard/RequestGuard';
import { BrowserStreamGateway } from './BrowserStreamGateway';

const TOKEN = 'test-token';
const SIZE = { kind: 'size', width: 800, height: 600, scale: 2 };

describe('BrowserStreamGateway', () => {
  let app: INestApplication;
  let address: string;
  let streams: BrowserStreams;
  let watch: BrowserStreamWatch;
  let sink: FrameWatcher;
  let opened: [string, unknown][];

  beforeEach(async () => {
    opened = [];
    watch = {
      resize: vi.fn().mockResolvedValue(Ok(undefined)),
      shown: vi.fn(),
      input: vi.fn().mockResolvedValue(Ok(undefined)),
      close: vi.fn().mockResolvedValue(undefined),
    };
    streams = mock<BrowserStreams>({
      open: vi.fn(async (tabId: string, size: unknown, watcher: FrameWatcher) => {
        opened.push([tabId, size]);
        sink = watcher;
        if (tabId === 'gone') return Fail(new BrowserTabNotFoundFailure(tabId));
        if (tabId === 'broken') return Fail(new BrowserFailure('Chrome is missing.'));
        return Ok(watch);
      }),
    });
    app = await communicationTestingServer({
      providers: [
        BrowserStreamGateway,
        RequestGuard,
        ConsoleOrigins,
        { provide: BrowserStreams, useValue: streams },
        { provide: AccessTokenFile, useValue: mock<AccessTokenFile>({ token: async () => TOKEN }) },
        { provide: RawToken, useValue: new RawFileToken() },
      ],
    });
    address = (await app.getUrl()).replace(/^http/, 'ws');
  });

  afterEach(async () => {
    await app.close();
  });

  function connect(query: string) {
    const socket = new WebSocket(`${address}/api/browser?${query}`);
    const messages: (string | Buffer)[] = [];
    socket.on('message', (data, isBinary) =>
      messages.push(isBinary ? (data as Buffer) : String(data)),
    );
    const closed = new Promise<{ code: number; reason: string }>((resolve) =>
      socket.on('close', (code, reason) => resolve({ code, reason: String(reason) })),
    );
    const opened = new Promise<void>((resolve) => socket.on('open', () => resolve()));
    return { socket, messages, closed, opened };
  }

  const send = (socket: WebSocket, message: unknown) => socket.send(JSON.stringify(message));

  describe('happy path', () => {
    it('opens the tab at the size the pane sends, and sends pictures as a header and the JPEG', async () => {
      // Arrange
      const client = connect(`token=${TOKEN}&tabId=web-1`);
      await client.opened;

      // Act
      send(client.socket, SIZE);
      await vi.waitFor(() => expect(opened).toHaveLength(1));
      sink.frame({ data: Buffer.from('jpeg').toString('base64'), width: 800, height: 600 });
      await vi.waitFor(() => expect(client.messages).toHaveLength(1));
      client.socket.close();

      // Assert
      const [picture] = client.messages as Buffer[];
      expect({
        opened,
        width: picture?.readUInt32BE(0),
        height: picture?.readUInt32BE(4),
        body: picture?.subarray(8).toString(),
      }).toEqual({
        opened: [['web-1', { width: 800, height: 600, scale: 2 }]],
        width: 800,
        height: 600,
        body: 'jpeg',
      });
    });

    it('tells the page’s address and source when they change, before the picture', async () => {
      // Arrange
      const client = connect(`token=${TOKEN}&tabId=web-1`);
      await client.opened;
      send(client.socket, SIZE);
      await vi.waitFor(() => expect(opened).toHaveLength(1));
      const frame = { data: 'anBn', width: 1, height: 1 };

      // Act
      sink.frame({ ...frame, url: 'http://a/' });
      sink.frame({ ...frame, url: 'http://a/' });
      sink.frame({ ...frame, url: 'http://b/', source: 'testRun' });
      sink.frame(frame);
      await vi.waitFor(() => expect(client.messages).toHaveLength(6));
      client.socket.close();

      // Assert
      expect(client.messages.filter((message) => typeof message === 'string')).toEqual([
        JSON.stringify({ kind: 'page', url: 'http://a/' }),
        JSON.stringify({ kind: 'page', url: 'http://b/', source: 'testRun' }),
      ]);
    });

    it('passes on a message sent right after the size, shown, a new size and the reader’s input', async () => {
      // Arrange
      const client = connect(`token=${TOKEN}&tabId=web-1`);
      await client.opened;
      const input = { kind: 'text', text: 'hi' };

      // Act
      send(client.socket, SIZE);
      send(client.socket, { kind: 'shown' });
      send(client.socket, { ...SIZE, width: 400 });
      send(client.socket, input);
      await vi.waitFor(() => expect(watch.input).toHaveBeenCalled());
      client.socket.close();

      // Assert
      expect({
        shown: vi.mocked(watch.shown).mock.calls.length,
        resized: vi.mocked(watch.resize).mock.calls,
        input: vi.mocked(watch.input).mock.calls,
      }).toEqual({
        shown: 1,
        resized: [[{ kind: 'size', width: 400, height: 600, scale: 2 }]],
        input: [[input]],
      });
    });

    it('lets go of the tab when the pane closes', async () => {
      // Arrange
      const client = connect(`token=${TOKEN}&tabId=web-1`);
      await client.opened;
      send(client.socket, SIZE);
      await vi.waitFor(() => expect(opened).toHaveLength(1));

      // Act
      client.socket.close();
      await client.closed;

      // Assert
      await vi.waitFor(() => expect(watch.close).toHaveBeenCalledTimes(1));
    });

    it('closes the socket when the tab ends', async () => {
      // Arrange
      const client = connect(`token=${TOKEN}&tabId=web-1`);
      await client.opened;
      send(client.socket, SIZE);
      await vi.waitFor(() => expect(opened).toHaveLength(1));

      // Act
      sink.ended();
      const closed = await client.closed;

      // Assert
      expect(closed.code).toBe(1000);
    });

    it('sends nothing to a socket that closed', async () => {
      // Arrange
      const client = connect(`token=${TOKEN}&tabId=web-1`);
      await client.opened;
      send(client.socket, SIZE);
      await vi.waitFor(() => expect(opened).toHaveLength(1));
      client.socket.close();
      await client.closed;

      // Act
      sink.frame({ data: 'anBn', width: 1, height: 1, url: 'http://a/' });

      // Assert
      expect(client.messages).toEqual([]);
    });
  });

  describe('error handling', () => {
    it('refuses a pane without the token', async () => {
      // Arrange
      const client = connect('tabId=web-1');
      await client.opened;

      // Act
      send(client.socket, SIZE);
      const closed = await client.closed;

      // Assert
      expect([closed, opened]).toEqual([{ code: 1008, reason: 'unauthorized' }, []]);
    });

    it('refuses a pane that names no tab', async () => {
      // Arrange
      const client = connect(`token=${TOKEN}`);
      await client.opened;

      // Act
      send(client.socket, SIZE);
      const closed = await client.closed;

      // Assert
      expect(closed.code).toBe(4400);
    });

    it.each([
      ['gone', 'BrowserTabNotFoundFailure'],
      ['broken', 'Chrome is missing.'],
    ])('closes with why the tab %s cannot be watched', async (tabId, reason) => {
      // Arrange
      const client = connect(`token=${TOKEN}&tabId=${tabId}`);
      await client.opened;

      // Act
      send(client.socket, SIZE);
      const closed = await client.closed;

      // Assert
      expect(closed).toEqual({ code: 4404, reason });
    });

    it('closes a pane that opens with the raw file token', async () => {
      // Arrange
      const client = connect('token=raw-token&tabId=web-1');

      // Act
      const closed = await client.closed;

      // Assert
      expect(closed).toEqual({ code: 1008, reason: 'unauthorized' });
    });

    it('refuses an upgrade that names no address', async () => {
      // Arrange
      const client = mock<WebSocket>({ on: vi.fn(), close: vi.fn() });

      // Act
      app
        .get(BrowserStreamGateway)
        .handleConnection(client, mock<IncomingMessage>({ headers: {} }));

      // Assert
      await vi.waitFor(() =>
        expect(vi.mocked(client.close).mock.calls).toEqual([[1008, 'wrong-host']]),
      );
    });

    it('ignores what a pane sends after its tab could not be watched', async () => {
      // Arrange
      const client = connect(`token=${TOKEN}&tabId=gone`);
      await client.opened;

      // Act
      send(client.socket, SIZE);
      send(client.socket, { kind: 'shown' });
      const closed = await client.closed;

      // Assert
      expect([closed.code, watch.shown]).toEqual([4404, expect.any(Function)]);
      expect(watch.shown).not.toHaveBeenCalled();
    });

    it('ignores what is not a message of the stream, and anything before the size', async () => {
      // Arrange
      const client = connect(`token=${TOKEN}&tabId=web-1`);
      await client.opened;

      // Act
      client.socket.send('not json');
      client.socket.send(Buffer.from('binary'));
      send(client.socket, { kind: 'dance' });
      send(client.socket, { kind: 'shown' });
      send(client.socket, SIZE);
      await vi.waitFor(() => expect(opened).toHaveLength(1));
      send(client.socket, { kind: 'dance' });
      send(client.socket, { kind: 'shown' });
      await vi.waitFor(() => expect(watch.shown).toHaveBeenCalledTimes(1));
      client.socket.close();

      // Assert
      expect([opened.length, vi.mocked(watch.input).mock.calls]).toEqual([1, []]);
    });

    it('lets go of a tab it opened for a pane that went meanwhile', async () => {
      // Arrange
      const client = connect(`token=${TOKEN}&tabId=web-1`);
      await client.opened;
      vi.mocked(streams.open).mockImplementationOnce(async () => {
        client.socket.close();
        await client.closed;
        return Ok(watch);
      });

      // Act
      send(client.socket, SIZE);
      await client.closed;

      // Assert
      await vi.waitFor(() => expect(watch.close).toHaveBeenCalled());
    });
  });
});
