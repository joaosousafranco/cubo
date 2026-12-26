import type { IncomingMessage } from 'node:http';
import {
  BROWSER_STREAM_PATH,
  type BrowserStreamMessage,
  type BrowserStreamPage,
  browserStreamMessage,
  FRAME_HEADER_BYTES,
} from '@cubo/contract/contract/BrowserStream';
import type { Failure } from '@jsfsi-core/ts-crossplatform';
import { type OnGatewayConnection, WebSocketGateway } from '@nestjs/websockets';
import { type RawData, WebSocket } from 'ws';

import type { BrowserFrame } from '../../../domain/models/Browser';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  BrowserStreams,
  type BrowserStreamWatch,
} from '../../../domain/services/browser-streams/BrowserStreams';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RequestGuard } from '../../middlewares/request-guard/RequestGuard';

/** Closes a socket the request guard refused: a wrong host or a missing token. */
const POLICY_VIOLATION = 1008;
/** Closes a socket that did not name a tab. */
const BAD_REQUEST = 4400;
/** Closes a socket whose tab is not there, or cannot be watched. */
const NOT_WATCHABLE = 4404;
/** The longest reason a close frame carries, in bytes. */
const MAX_REASON = 120;

type SizeMessage = Extract<BrowserStreamMessage, { kind: 'size' }>;

/**
 * `WS /api/browser?tabId=…`: one pane's live view of a browser tab. The pane sends its size first; the server answers
 * with the page's pictures as binary messages (an 8 byte header of width and height, then the JPEG) and its address (and
 * source) as text, and the pane sends back `shown` after each picture and what the reader does on it. It ends when either closes.
 * Like the event stream, the upgrade does not pass through the HTTP middleware, so the guard checks it here.
 */
@WebSocketGateway({ path: BROWSER_STREAM_PATH })
export class BrowserStreamGateway implements OnGatewayConnection {
  constructor(
    private readonly streams: BrowserStreams,
    private readonly guard: RequestGuard,
  ) {}

  handleConnection(client: WebSocket, request: IncomingMessage): void {
    const url = request.url ?? '/';
    // The pane sends its size as soon as it is open, while the guard still reads the token: listen first.
    const verdict = this.guard.check({
      host: request.headers.host,
      url,
      authorization: request.headers.authorization,
      origin: request.headers.origin,
      upgrade: request.headers.upgrade,
    });
    const tabId = new URL(url, 'http://localhost').searchParams.get('tabId');
    let watch: Promise<BrowserStreamWatch | undefined> | undefined;

    client.on('message', async (data, isBinary) => {
      const message = isBinary ? undefined : this.parsed(data);
      if (!message || (await verdict) !== 'allowed') return;
      if (watch) {
        await this.forward(await watch, message);
      } else if (message.kind === 'size' && tabId) {
        watch = this.open(client, tabId, message);
      }
    });
    client.on('close', () => void watch?.then((open) => open?.close()));

    void verdict.then((answer) => {
      if (answer !== 'allowed') client.close(POLICY_VIOLATION, answer);
      else if (!tabId) client.close(BAD_REQUEST, 'No tabId.');
    });
  }

  private async open(
    client: WebSocket,
    tabId: string,
    { width, height, scale }: SizeMessage,
  ): Promise<BrowserStreamWatch | undefined> {
    let told = '';
    const [watch, failure] = await this.streams.open(
      tabId,
      { width, height, scale },
      {
        frame: (frame) => {
          if (client.readyState !== WebSocket.OPEN) return;
          const page: BrowserStreamPage = { kind: 'page', url: frame.url, source: frame.source };
          const text = JSON.stringify(page);
          if ((frame.url || frame.source) && text !== told) {
            told = text;
            client.send(text);
          }
          client.send(this.packed(frame));
        },
        ended: () => client.close(1000, 'The tab closed.'),
      },
    );
    if (failure) {
      client.close(NOT_WATCHABLE, this.reasonOf(failure));
      return undefined;
    }
    // The pane may have gone while the page was starting.
    if (client.readyState !== WebSocket.OPEN) {
      await watch.close();
      return undefined;
    }
    return watch;
  }

  private async forward(
    watch: BrowserStreamWatch | undefined,
    message: BrowserStreamMessage,
  ): Promise<void> {
    if (!watch) return;
    switch (message.kind) {
      case 'size':
        await watch.resize(message);
        return;
      case 'shown':
        watch.shown();
        return;
      default:
        await watch.input(message);
    }
  }

  /** A picture as it goes out: its size, then the JPEG. */
  private packed(frame: BrowserFrame): Buffer {
    const header = Buffer.alloc(FRAME_HEADER_BYTES);
    header.writeUInt32BE(Math.round(frame.width), 0);
    header.writeUInt32BE(Math.round(frame.height), 4);
    return Buffer.concat([header, Buffer.from(frame.data, 'base64')]);
  }

  /** What a pane sent, or nothing when it is not a message of the stream. */
  private parsed(data: RawData): BrowserStreamMessage | undefined {
    try {
      const result = browserStreamMessage.safeParse(JSON.parse(String(data)));
      return result.success ? result.data : undefined;
    } catch {
      return undefined;
    }
  }

  private reasonOf(failure: Failure): string {
    const reason =
      'message' in failure && typeof failure.message === 'string' ? failure.message : failure.name;
    return Buffer.from(reason).subarray(0, MAX_REASON).toString();
  }
}
