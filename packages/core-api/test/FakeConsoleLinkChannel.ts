import { ConsoleLinkChannel } from '../src/domain/ports/ConsoleLinkChannel';

/** A channel the test asks on, and where it hears what the office answered. */
export class FakeConsoleLinkChannel extends ConsoleLinkChannel {
  readonly sent: string[] = [];
  private readonly listeners: Array<() => void> = [];

  constructor(
    readonly keyboard = false,
    readonly showsLinks = true,
  ) {
    super();
  }

  onRequest(listener: () => void): void {
    this.listeners.push(listener);
  }

  send(url: string): void {
    this.sent.push(url);
  }

  /** The person asks for a new link. */
  ask(): void {
    for (const listener of this.listeners) listener();
  }
}
