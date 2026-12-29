import { Injectable } from '@nestjs/common';
import type { TerminalOpener } from './Terminal';

/** Who opened a browser tab: the user, or an agent working on a task. */
export type BrowserOpener = TerminalOpener;

export type BrowserTab = {
  readonly id: string;
  readonly floorId: string;
  /** The tab's number on its floor, 1, 2, …: how agents and the user name it. */
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly openedBy: BrowserOpener;
  /** A page of a browser an agent drives with Playwright: its own test browser, or a run of the project's tests. */
  readonly from?: BrowserSource;
  readonly createdAt: string;
};

/** The Playwright browsers of agents that the floor's browser shows beside its own tabs. */
export type BrowserSource = 'testBrowser' | 'testRun';

/** A picture of the page, JPEG in base64, the size of the page it shows and, where known, its address. */
export type BrowserFrame = {
  readonly data: string;
  readonly width: number;
  readonly height: number;
  readonly url?: string;
  /** A task's test browser: the agent's own browser, or the browser of a test run it started. */
  readonly source?: 'browser' | 'testRun';
};

/** Who gets the pictures of a page: its pictures as they come, and a call when the page can no longer be watched. */
export type FrameWatcher = {
  frame(frame: BrowserFrame): void;
  ended(): void;
};

/** Stops one watcher of a page; the page's pictures stop with the last. */
export type Unwatch = () => Promise<void>;

export type MouseButton = 'none' | 'left' | 'middle' | 'right';

/** What the reader does on the page's picture, as the page should feel it. */
export type BrowserInput =
  | {
      readonly kind: 'mouse';
      readonly type: 'mousePressed' | 'mouseReleased' | 'mouseMoved';
      readonly x: number;
      readonly y: number;
      readonly button: MouseButton;
      readonly clickCount: number;
      readonly modifiers: number;
    }
  | {
      readonly kind: 'wheel';
      readonly x: number;
      readonly y: number;
      readonly deltaX: number;
      readonly deltaY: number;
      readonly modifiers: number;
    }
  | {
      readonly kind: 'key';
      readonly type: 'keyDown' | 'keyUp';
      readonly key: string;
      readonly code: string;
      readonly text?: string;
      readonly keyCode: number;
      readonly modifiers: number;
    }
  | { readonly kind: 'text'; readonly text: string };

/**
 * What the browser itself finds at a point of a page, closed shadow roots and frames included, which no script of the
 * page's sees into: what a script reads there too, something inside a closed shadow root, a frame or what is in one, or
 * nothing.
 */
export type PageBeneath = 'seen' | 'closed' | 'frame' | 'nothing';

/** A dialog a page opened: alert, confirm, prompt, or the question before a page is left. */
export type PageDialog = {
  readonly kind: 'alert' | 'confirm' | 'prompt' | 'beforeunload';
  /** The page's own words; empty before a page is left. */
  readonly message: string;
  /** The office dismissed it; otherwise it is open, left to whoever drives the browser. */
  readonly dismissed: boolean;
};

/** Where a new tab goes when no address is given. */
export const BLANK_PAGE = 'about:blank';

/** Reads an address typed into a floor's browser as a browser would. */
@Injectable()
export class Browser {
  /** Whether what was typed is searched for, not gone to. */
  searches(typed: string): boolean {
    return this.addressOf(typed) === this.searchFor(typed.trim());
  }

  /**
   * An address as the reader typed it, as a browser would take it: `example.com` gets https, `localhost:3000` http, and
   * words that are not an address are searched for.
   */
  addressOf(typed: string): string {
    const text = typed.trim();
    if (!text) return BLANK_PAGE;
    if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^(localhost|[\d.]+):\d+/i.test(text)) return text;
    if (/^(localhost|127\.0\.0\.1|\[::1\]|[\d.]+)(:\d+)?(\/.*)?$/i.test(text))
      return `http://${text}`;
    if (!/\s/.test(text) && /^[^/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(text))
      return `https://${text}`;
    return this.searchFor(text);
  }

  private searchFor(words: string): string {
    return `https://duckduckgo.com/?q=${encodeURIComponent(words)}`;
  }
}

/**
 * What runs in a page's frames, in the office's own world, while the page is held: `top` in the main frame, `other` in
 * every other one and in each document made meanwhile, `release` in all of them at the end.
 */
export type FrameScripts = {
  /** The name of the function the scripts call to tell the office something. */
  readonly says: string;
  readonly top: string;
  readonly other: string;
  /** For the frames inside a frame element: `owner`, run on a frame's element, says whether it is that one. */
  readonly within?: { readonly owner: string; readonly script: string };
  readonly release: string;
};

/** A page held as `FrameScripts` say. */
export type PageHold = {
  release(): Promise<void>;
  /**
   * Whether the tab still shows the document that was held, and every frame there is, those that joined since among them,
   * is still held as asked.
   */
  intact(): boolean;
};

/** What a frame shows: its address, and the name of the document loaded there, when the browser gives one. */
export type Framed = { readonly address: string; readonly loader?: string };

/**
 * Where the focus is, for what a key was approved for: on it; within it, on something in a part of it that only the
 * browser can look into; elsewhere; or inside it where nothing may be sent, as in a frame or embedded content.
 */
export type PageFocus = 'there' | 'within' | 'elsewhere' | 'inside';
