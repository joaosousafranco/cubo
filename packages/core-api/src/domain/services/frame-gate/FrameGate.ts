import type { BrowserFrame } from '../../models/Browser';

/**
 * Paces the pictures one viewer gets: one goes out, and the next waits for the viewer to say it has shown it. Pictures
 * that come meanwhile are not queued: the newest takes the place of the one waiting, so the viewer never falls behind
 * and a fast viewer gets every picture the page makes.
 */
export class FrameGate {
  private inFlight = false;
  private waiting: BrowserFrame | undefined;
  private closed = false;

  constructor(private readonly send: (frame: BrowserFrame) => void) {}

  push(frame: BrowserFrame): void {
    if (this.closed) return;
    if (this.inFlight) {
      this.waiting = frame;
      return;
    }
    this.inFlight = true;
    this.send(frame);
  }

  /** The viewer has shown the picture it was sent. */
  shown(): void {
    if (this.closed) return;
    const next = this.waiting;
    this.waiting = undefined;
    if (next) this.send(next);
    else this.inFlight = false;
  }

  close(): void {
    this.closed = true;
    this.waiting = undefined;
  }
}
