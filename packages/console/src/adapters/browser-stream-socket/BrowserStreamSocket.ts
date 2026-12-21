import {
  type BrowserInput,
  browserStreamPage,
  FRAME_HEADER_BYTES,
} from '@cubo/contract/contract/BrowserStream';

import type {
  BrowserStreamHandle,
  BrowserStreamHandlers,
  BrowserStreams,
} from '../../domain/ports/BrowserStreams';
import type { AccessToken } from '../access-token/AccessToken';

/** The part of a WebSocket the stream uses. */
export type StreamSocketLike = {
  binaryType: 'arraybuffer' | 'blob';
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open' | 'close', listener: () => void): void;
  addEventListener(type: 'message', listener: (message: { readonly data: unknown }) => void): void;
};

export type StreamSocketFactory = (url: string) => StreamSocketLike;

/** A WebSocket's `readyState` once it is open. */
const OPEN = 1;

/**
 * A browser tab's live view, on a WebSocket of its own: pictures come as binary messages (a header of the page's size,
 * then the JPEG), and what the pane sends goes back as text. What is sent before the socket opens waits for it.
 */
export class BrowserStreamSocket implements BrowserStreams {
  constructor(
    private readonly accessToken: AccessToken,
    private readonly createSocket: StreamSocketFactory = (url) => new WebSocket(url),
  ) {}

  open(tabId: string, handlers: BrowserStreamHandlers): BrowserStreamHandle {
    const socket = this.createSocket(
      this.accessToken.browserUrl(this.accessToken.read() ?? '', tabId),
    );
    socket.binaryType = 'arraybuffer';
    const waiting: string[] = [];
    let closed = false;

    const post = (message: object) => {
      const text = JSON.stringify(message);
      if (socket.readyState === OPEN) socket.send(text);
      else waiting.push(text);
    };
    socket.addEventListener('open', () => {
      for (const text of waiting.splice(0)) socket.send(text);
    });
    socket.addEventListener('message', ({ data }) => this.heard(data, handlers));
    socket.addEventListener('close', () => {
      if (!closed) handlers.onEnded?.();
    });

    return {
      size: (width, height, scale) => post({ kind: 'size', width, height, scale }),
      shown: () => post({ kind: 'shown' }),
      send: (input: BrowserInput) => post(input),
      close: () => {
        closed = true;
        socket.close();
      },
    };
  }

  private heard(data: unknown, handlers: BrowserStreamHandlers): void {
    if (data instanceof ArrayBuffer) {
      if (data.byteLength <= FRAME_HEADER_BYTES) return;
      const header = new DataView(data);
      handlers.onFrame(
        new Uint8Array(data, FRAME_HEADER_BYTES),
        header.getUint32(0),
        header.getUint32(4),
      );
      return;
    }
    const page = browserStreamPage.safeParse(this.parsed(data));
    if (page.success) handlers.onPage?.({ url: page.data.url, source: page.data.source });
  }

  private parsed(data: unknown): unknown {
    try {
      return JSON.parse(String(data));
    } catch {
      return undefined;
    }
  }
}
