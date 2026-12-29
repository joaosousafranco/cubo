import type { Result } from '@jsfsi-core/ts-crossplatform';

import type {
  BrowserFrame,
  BrowserInput,
  Framed,
  FrameScripts,
  PageBeneath,
  PageDialog,
  PageFocus,
  PageHold,
} from '../models/Browser';
import type { BrowserFailure } from '../models/BrowserFailure';

/** One page of a browser. */
export abstract class BrowserPage {
  abstract readonly id: string;
  abstract navigate(url: string): Promise<Result<void, BrowserFailure>>;
  abstract back(): Promise<Result<void, BrowserFailure>>;
  abstract forward(): Promise<Result<void, BrowserFailure>>;
  abstract reload(): Promise<Result<void, BrowserFailure>>;
  /** Pictures of the page as it changes, sized to fit `width` by `height` (CSS pixels) drawn at `scale` pixels each. */
  abstract watch(
    width: number,
    height: number,
    scale: number,
    onFrame: (frame: BrowserFrame) => void,
  ): Promise<Result<void, BrowserFailure>>;
  abstract unwatch(): Promise<void>;
  abstract input(input: BrowserInput): Promise<Result<void, BrowserFailure>>;
  /**
   * Runs `scripts` in every frame of the page, frames of other sites and documents made meanwhile among them, until
   * released; `said` hears what they tell the office.
   */
  abstract hold(
    scripts: FrameScripts,
    said: (text: string) => void,
  ): Promise<Result<PageHold, BrowserFailure>>;
  /** Runs a script in the page and gives back its value, as JSON allows. */
  abstract evaluate(expression: string): Promise<Result<unknown, BrowserFailure>>;
  /**
   * As `evaluate`, for the office's own scripts: in a world of their own over the same page, so no script of the page can
   * change what they read.
   */
  abstract inspect(expression: string): Promise<Result<unknown, BrowserFailure>>;
  /**
   * What is shown now, as the browser's frame tree has it, by the frame whose element `expression` gives in the
   * office's own world; none when it gives no frame's element.
   */
  abstract framedAddress(expression: string): Promise<Result<Framed | undefined, BrowserFailure>>;
  /**
   * Where the focus is, from a script run in the office's own world that gives the element a key would go through,
   * 'inside', or anything else when the focus is elsewhere. Only the browser can look into a closed shadow root of that
   * element's: it is asked, as the last thing, what has the focus in there.
   */
  abstract focusSight(expression: string): Promise<Result<PageFocus, BrowserFailure>>;
  /**
   * From now on the page has the focus, as one a person is using does: a page without it hears of no field getting the
   * focus from a script. Nothing changes in a browser that is only followed.
   */
  abstract holdFocus(): Promise<Result<void, BrowserFailure>>;
  /**
   * What is at a point of the page, in CSS pixels from its scroll origin, which in a page that runs from the right is
   * not the left edge of its content.
   */
  abstract beneath(x: number, y: number): Promise<Result<PageBeneath, BrowserFailure>>;
  /**
   * The dialogs to tell of. A browser the office started has each dismissed as it opens, and gives it here once. One
   * that is only followed answers none: the one open, if any, is given until it is answered.
   */
  abstract takeDialogs(): readonly PageDialog[];
  /** A PNG of what the page shows, in base64. */
  abstract screenshot(): Promise<Result<string, BrowserFailure>>;
  abstract close(): Promise<void>;
}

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
export abstract class BrowserEngine {
  abstract newPage(url: string): Promise<Result<BrowserPage, BrowserFailure>>;
  abstract close(): Promise<void>;
}

/** Starts browsers: headless Chrome, each with a profile of its own that keeps sign-ins. */
export abstract class BrowserEngines {
  abstract launch(
    profileDir: string,
    events: BrowserPageEvents,
  ): Promise<Result<BrowserEngine, BrowserFailure>>;
  /**
   * Follows a browser that runs already, as an agent's Playwright browser does: every page it has and opens comes as
   * `opened`. Closing it only lets go of it.
   */
  abstract connect(
    endpoint: string,
    events: BrowserPageEvents,
  ): Promise<Result<BrowserEngine, BrowserFailure>>;
  /** Deletes a profile, with its sign-ins and history. */
  abstract forget(profileDir: string): Promise<void>;
}
