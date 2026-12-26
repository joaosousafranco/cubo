import type { IncomingMessage } from 'node:http';
import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import { WebSocket } from 'ws';
import { aTask } from '../../../../test/builders';
import { communicationTestingServer } from '../../../../test/CommunicationTesting';
import { AccessTokenFile } from '../../../adapters/access-token-file/AccessTokenFile';
import { RawFileToken } from '../../../adapters/raw-file-token/RawFileToken';
import { ConsoleOrigins } from '../../../domain/models/ConsoleOrigins';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { RawToken } from '../../../domain/ports/RawToken';
import { NoticeBoard } from '../../../domain/services/notice-board/NoticeBoard';
import { OfficeQueries } from '../../../domain/services/office-queries/OfficeQueries';
import { RequestGuard } from '../../middlewares/request-guard/RequestGuard';
import { EventsGateway } from './EventsGateway';
import { OfficeEventHub } from './OfficeEventHub';

const TOKEN = 'test-token';

type Closed = { readonly code: number; readonly reason: string };

describe('EventsGateway', () => {
  let app: INestApplication;
  let queries: OfficeQueries;
  let address: string;

  beforeEach(async () => {
    queries = mock<OfficeQueries>({ snapshot: vi.fn().mockResolvedValue(Ok({ floors: [] })) });
    app = await communicationTestingServer({
      providers: [
        EventsGateway,
        OfficeEventHub,
        RequestGuard,
        ConsoleOrigins,
        { provide: OfficeQueries, useValue: queries },
        { provide: NoticeBoard, useValue: mock<NoticeBoard>({ heard: () => [] }) },
        { provide: AccessTokenFile, useValue: mock<AccessTokenFile>({ token: async () => TOKEN }) },
        { provide: RawToken, useValue: new RawFileToken() },
      ],
    });
    address = (await app.getUrl()).replace(/^http/, 'ws');
  });

  afterEach(async () => {
    await app.close();
  });

  /** A client of the event stream, and the first `count` events it gets. */
  function connect(path: string, count: number, headers: Record<string, string> = {}) {
    const socket = new WebSocket(`${address}${path}`, { headers });
    const received: ServerEvent[] = [];
    const events = new Promise<ServerEvent[]>((resolve) => {
      socket.on('message', (data) => {
        received.push(JSON.parse(String(data)));
        if (received.length === count) resolve(received);
      });
    });
    const opened = new Promise<void>((resolve) => socket.on('open', () => resolve()));
    const closed = new Promise<Closed>((resolve) =>
      socket.on('close', (code, reason) => resolve({ code, reason: String(reason) })),
    );
    return { socket, received, events, opened, closed };
  }

  describe('#handleConnection', () => {
    describe('happy path', () => {
      it('streams the snapshot and then the office’s events', async () => {
        // Arrange
        const client = connect(`/api/events?token=${TOKEN}`, 2);
        await client.opened;
        await vi.waitFor(() => expect(client.received).toHaveLength(1));

        // Act
        app.get(OfficeEventHub).publish({ type: 'task.changed', task: aTask() });
        const received = await client.events;
        client.socket.close();

        // Assert
        expect(received).toEqual([
          { type: 'snapshot', snapshot: { floors: [] } },
          { type: 'tasks', tasks: [aTask()] },
        ]);
      });

      it('stops sending to a client once it closes', async () => {
        // Arrange
        const hub = app.get(OfficeEventHub);
        const subscribe = hub.subscribe.bind(hub);
        const unsubscribe = vi.fn();
        vi.spyOn(hub, 'subscribe').mockImplementation((listener) => {
          const off = subscribe(listener);
          unsubscribe.mockImplementation(off);
          return unsubscribe;
        });
        const client = connect(`/api/events?token=${TOKEN}`, 1);
        await client.events;

        // Act
        client.socket.close();
        await client.closed;

        // Assert
        await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(1));
      });
    });

    describe('error handling', () => {
      it('opens the stream quietly when the snapshot cannot be read', async () => {
        // Arrange
        vi.mocked(queries.snapshot).mockResolvedValue(Fail(new StorageFailure(new Error('disk'))));
        const client = connect(`/api/events?token=${TOKEN}`, 1);
        await client.opened;
        await vi.waitFor(() => expect(vi.mocked(queries.snapshot)).toHaveBeenCalledTimes(1));

        // Act
        app.get(OfficeEventHub).publish({ type: 'task.changed', task: aTask() });
        const received = await client.events;
        client.socket.close();

        // Assert
        expect(received).toEqual([{ type: 'tasks', tasks: [aTask()] }]);
      });

      it.each([
        ['without the token', '/api/events', {}, 'unauthorized'],
        ['with the raw file token', '/api/events?token=raw-token', {}, 'unauthorized'],
        ['for another host', `/api/events?token=${TOKEN}`, { host: 'evil.test' }, 'wrong-host'],
        [
          'from another site',
          `/api/events?token=${TOKEN}`,
          { origin: 'https://example.org' },
          'wrong-origin',
        ],
      ])('closes a client %s before it hears anything', async (_case, path, headers, reason) => {
        // Act
        const client = connect(path, 1, headers);
        const closed = await client.closed;

        // Assert
        expect({ closed, received: client.received }).toEqual({
          closed: { code: 1008, reason },
          received: [],
        });
      });

      it('leaves a client that went while its token was checked', async () => {
        // Arrange
        const hub = app.get(OfficeEventHub);
        const subscribe = vi.spyOn(hub, 'subscribe');
        const client = mock<WebSocket>({
          readyState: WebSocket.CLOSED,
          close: vi.fn(),
          send: vi.fn(),
        });
        const request = mock<IncomingMessage>({
          url: `/api/events?token=${TOKEN}`,
          headers: { host: '127.0.0.1:4517', upgrade: 'websocket' },
        });

        // Act
        await app.get(EventsGateway).handleConnection(client, request);

        // Assert
        expect({
          subscribed: subscribe.mock.calls.length,
          sent: vi.mocked(client.send).mock.calls,
        }).toEqual({
          subscribed: 0,
          sent: [],
        });
      });

      it('refuses an upgrade that names no address', async () => {
        // Arrange
        const client = mock<WebSocket>({ readyState: WebSocket.OPEN, close: vi.fn() });

        // Act
        await app
          .get(EventsGateway)
          .handleConnection(client, mock<IncomingMessage>({ headers: {} }));

        // Assert
        expect(vi.mocked(client.close).mock.calls).toEqual([[1008, 'wrong-host']]);
      });
    });
  });
});
