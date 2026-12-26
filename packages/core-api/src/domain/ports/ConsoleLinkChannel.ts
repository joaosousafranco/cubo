/**
 * How the person who runs the office asks it for a new link to its console, over a channel only they hold: the desktop
 * app's process channel, or the terminal the office runs in. No web route makes a link.
 */
export abstract class ConsoleLinkChannel {
  /** Whether pressing Enter in the terminal the office runs in asks for a link. */
  abstract readonly keyboard: boolean;
  /**
   * Whether a link with a launch code may be shown where the office runs. It may not in a terminal of the office's own,
   * which agents can read: there, no link is printed and the browser is not opened with one.
   */
  abstract readonly showsLinks: boolean;
  /** Calls the listener each time the person asks for a new link. */
  abstract onRequest(listener: () => void): void;
  /** Gives the person the link: to the desktop app that asked, or in the terminal. */
  abstract send(url: string): void;
}
