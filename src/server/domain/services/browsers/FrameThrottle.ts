import type { BrowserFrame } from '../../models/browser/Browser';

type Gate = { last: number; latest: BrowserFrame; timer?: ReturnType<typeof setTimeout> };

/**
 * Passes on pictures of each page at most once an interval; one that comes sooner waits, and a newer one takes its
 * place, so a watcher always gets the newest picture and never a backlog.
 */
export class FrameThrottle {
  private readonly gates = new Map<string, Gate>();

  constructor(
    private readonly intervalMs: number,
    private readonly now: () => number,
    private readonly send: (key: string, frame: BrowserFrame) => void,
  ) {}

  push(key: string, frame: BrowserFrame): void {
    const gate = this.gates.get(key);
    if (!gate) {
      const first = { last: this.now(), latest: frame };
      this.gates.set(key, first);
      this.send(key, frame);
      return;
    }
    gate.latest = frame;
    if (gate.timer) return;
    const wait = gate.last + this.intervalMs - this.now();
    if (wait <= 0) {
      this.sent(key, gate);
      return;
    }
    gate.timer = setTimeout(() => {
      gate.timer = undefined;
      this.sent(key, gate);
    }, wait);
  }

  /** Forgets a page: a picture still waiting is not sent. */
  drop(key: string): void {
    clearTimeout(this.gates.get(key)?.timer);
    this.gates.delete(key);
  }

  clear(): void {
    for (const key of [...this.gates.keys()]) this.drop(key);
  }

  private sent(key: string, gate: Gate): void {
    gate.last = this.now();
    this.send(key, gate.latest);
  }
}
