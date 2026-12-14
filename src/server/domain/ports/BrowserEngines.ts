import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { BrowserFrame, BrowserInput } from '../models/browser/Browser';
import type { BrowserFailure } from '../models/browser/failures/BrowserFailure';

/** One page of a browser. */
export type BrowserPage = {
  readonly id: string;
  navigate(url: string): Promise<Result<void, BrowserFailure>>;
  back(): Promise<Result<void, BrowserFailure>>;
  forward(): Promise<Result<void, BrowserFailure>>;
  reload(): Promise<Result<void, BrowserFailure>>;
  /** Pictures of the page as it changes, sized to fit `width` by `height`. */
  watch(width: number, height: number, onFrame: (frame: BrowserFrame) => void): Promise<Result<void, BrowserFailure>>;
  unwatch(): Promise<void>;
  input(input: BrowserInput): Promise<Result<void, BrowserFailure>>;
  /** Runs a script in the page and gives back its value, as JSON allows. */
  evaluate(expression: string): Promise<Result<unknown, BrowserFailure>>;
  /** A PNG of what the page shows, in base64. */
  screenshot(): Promise<Result<string, BrowserFailure>>;
  close(): Promise<void>;
};

export type BrowserPageEvents = {
  /** The page's title or address changed. */
  changed(page: BrowserPage, info: { readonly title: string; readonly url: string }): void;
  /** A page opened another, a pop-up or a link to a new window; `opener` is undefined when it is not known. */
  opened(
    page: BrowserPage,
    opener: BrowserPage | undefined,
    info: { readonly title: string; readonly url: string },
  ): void;
  /** The page closed itself. */
  closed(page: BrowserPage): void;
  /** The browser ended: it crashed, or was closed outside the office. */
  ended(): void;
};

/** A running browser, with its own profile. */
export type BrowserEngine = {
  newPage(url: string): Promise<Result<BrowserPage, BrowserFailure>>;
  close(): Promise<void>;
};

/** Starts browsers: headless Chrome, each with a profile of its own that keeps sign-ins. */
export type BrowserEngines = {
  launch(profileDir: string, events: BrowserPageEvents): Promise<Result<BrowserEngine, BrowserFailure>>;
  /**
   * Follows a browser that runs already, as an agent's Playwright browser does: every page it has and opens comes as
   * `opened`. Closing it only lets go of it.
   */
  connect(endpoint: string, events: BrowserPageEvents): Promise<Result<BrowserEngine, BrowserFailure>>;
  /** Deletes a profile, with its sign-ins and history. */
  forget(profileDir: string): Promise<void>;
};
