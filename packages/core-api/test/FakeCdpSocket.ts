import type { CdpSocket } from '../src/adapters/cdp-connection/CdpConnection';

type Sent = {
  readonly id: number;
  readonly method: string;
  readonly params: Record<string, unknown>;
  readonly sessionId?: string;
};

type Reply = Record<string, unknown> | { readonly error: string };

/** A DevTools socket that answers as the test scripts it, and remembers what it was sent. */
export class FakeCdpSocket implements CdpSocket {
  readonly sent: Sent[] = [];
  closed = false;
  private messageListener: ((text: string) => void) | undefined;
  private closeListener: (() => void) | undefined;

  constructor(private readonly reply: (call: Sent) => Reply | undefined = () => ({})) {}

  send(text: string): void {
    const call: Sent = JSON.parse(text);
    this.sent.push(call);
    const answer = this.reply(call);
    if (answer === undefined) return;
    queueMicrotask(() =>
      this.raw(
        JSON.stringify(
          'error' in answer && typeof answer.error === 'string'
            ? { id: call.id, error: { message: answer.error } }
            : { id: call.id, result: answer },
        ),
      ),
    );
  }

  close(): void {
    this.closed = true;
  }

  onMessage(listener: (text: string) => void): void {
    this.messageListener = listener;
  }

  onClose(listener: () => void): void {
    this.closeListener = listener;
  }

  raw(text: string): void {
    this.messageListener?.(text);
  }

  emit(method: string, params: Record<string, unknown> = {}, sessionId?: string): void {
    this.raw(JSON.stringify(sessionId ? { method, params, sessionId } : { method, params }));
  }

  drop(): void {
    this.closeListener?.();
  }

  methods(): string[] {
    return this.sent.map((call) => call.method);
  }
}
