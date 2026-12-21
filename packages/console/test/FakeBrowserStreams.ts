import type { BrowserInput } from '@cubo/contract/contract/BrowserStream';

import type {
  BrowserStreamHandle,
  BrowserStreamHandlers,
  BrowserStreams,
} from '../src/domain/ports/BrowserStreams';

/** One pane's open view of a tab, with what it was told. */
export class FakeBrowserStream {
  readonly sizes: [number, number, number][] = [];
  readonly inputs: BrowserInput[] = [];
  shown = 0;
  closed = false;

  constructor(
    readonly tabId: string,
    readonly handlers: BrowserStreamHandlers,
  ) {}

  readonly handle: BrowserStreamHandle = {
    size: (width, height, scale) => this.sizes.push([width, height, scale]),
    shown: () => {
      this.shown += 1;
    },
    send: (input) => this.inputs.push(input),
    close: () => {
      this.closed = true;
    },
  };

  /** A picture comes from the office. */
  frame(
    bytes: Uint8Array<ArrayBuffer> = new Uint8Array([1, 2, 3]),
    width = 800,
    height = 600,
  ): void {
    this.handlers.onFrame(bytes, width, height);
  }
}

/** Browser streams that only remember who opened them. */
export class FakeBrowserStreams implements BrowserStreams {
  readonly opened: FakeBrowserStream[] = [];

  open(tabId: string, handlers: BrowserStreamHandlers): BrowserStreamHandle {
    const stream = new FakeBrowserStream(tabId, handlers);
    this.opened.push(stream);
    return stream.handle;
  }

  /** The newest open view of a tab. */
  of(tabId: string): FakeBrowserStream {
    const stream = this.opened.filter((one) => one.tabId === tabId).at(-1);
    if (!stream) throw new Error(`No view of ${tabId} is open.`);
    return stream;
  }
}
