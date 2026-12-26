/** What the office writes in its log about an event it refused, as metadata only: never a body, a header or a secret. */
export type EventRefusalLine = {
  readonly at: string;
  /** The source's id, when the path held a valid one. */
  readonly sourceId?: string;
  readonly code: string;
  readonly size?: number;
  /** The event's type, when it was read: the sender chose it. */
  readonly type?: string;
};

export abstract class EventAudit {
  abstract refused(line: EventRefusalLine): void;
}
