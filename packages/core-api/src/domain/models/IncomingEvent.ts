/** An event the office accepted: what the sender said, stamped with where and when it arrived. */
export type IncomingEvent = {
  readonly sourceId: string;
  readonly type: string;
  readonly id: string;
  readonly receivedAt: string;
  readonly size: number;
  readonly occurredAt?: string;
  readonly summary?: string;
  /** The sender's own fields; only the ones the user picked ever reach an agent. */
  readonly data?: Readonly<Record<string, unknown>>;
};
