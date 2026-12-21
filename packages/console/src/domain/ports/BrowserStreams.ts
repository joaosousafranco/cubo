import type { BrowserInput } from '@cubo/contract/contract/BrowserStream';

/** What a pane hears of its browser tab. */
export type BrowserStreamHandlers = {
  /** A picture: JPEG bytes, and the size in CSS pixels of the page it shows. */
  onFrame(bytes: Uint8Array<ArrayBuffer>, width: number, height: number): void;
  /** The page's address, and for a task's test browser whose browser it shows, as they change. */
  onPage?(page: { readonly url?: string; readonly source?: 'browser' | 'testRun' }): void;
  /** The tab closed, could not be watched, or the connection dropped. */
  onEnded?(): void;
};

/** One pane's open view of a tab. */
export type BrowserStreamHandle = {
  /** The size the pane draws at, in CSS pixels, and its pixel density; the first call starts the pictures. */
  size(width: number, height: number, scale: number): void;
  /** The last picture is on the screen: the next may come. */
  shown(): void;
  /** What the reader did on the picture. */
  send(input: BrowserInput): void;
  close(): void;
};

/** A browser tab's live pictures, on a connection of their own to the office. */
export type BrowserStreams = {
  open(tabId: string, handlers: BrowserStreamHandlers): BrowserStreamHandle;
};
