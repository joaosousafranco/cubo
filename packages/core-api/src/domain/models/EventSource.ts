import type { EventOutcome } from '@cubo/contract/kernel/EventSources';

/** A place on this computer where a program may post events for the office; its secret is kept apart, as a digest. */
export type EventSource = {
  readonly id: string;
  readonly connectorId: string;
  readonly name: string;
  readonly createdAt: string;
  /** Paused for flooding: nothing is accepted until the user resumes it. */
  readonly pausedAt?: string;
  /** Events must be signed with the source's signing key. Remote senders are taken only from a source that signs. */
  readonly signing?: boolean;
};

/** What is kept of a source's secret: only its digest, so reading the file gives nothing that can be presented. */
export type EventSourceSecret = {
  /** The source's id. */
  readonly id: string;
  readonly secretDigest: string;
  /** The key signatures are made with, a value of its own, never the secret. Shown once; kept because HMAC needs it. */
  readonly signingKey?: string;
};

/** An event id seen lately, as a digest with the time it came. */
export type SeenEvent = { readonly digest: string; readonly at: string };

/** One line of a source's history: metadata only, never the data. */
export type EventHistoryLine = {
  readonly at: string;
  readonly outcome: EventOutcome;
  readonly type?: string;
  readonly id?: string;
  readonly size?: number;
  readonly taskId?: string;
  readonly reason?: string;
  /** For `lost`: the events that were waiting when the office stopped, by type and id. */
  readonly lost?: readonly { readonly type: string; readonly id: string }[];
};

/** An event waiting in memory for a round: what the history can say about it if the office stops first. */
export type HeldEvent = { readonly taskId: string; readonly type: string; readonly id: string };

/** What the office keeps about a source's events. The id is the source's. */
export type EventLog = {
  readonly id: string;
  readonly seen: readonly SeenEvent[];
  readonly history: readonly EventHistoryLine[];
  readonly held: readonly HeldEvent[];
  readonly lastEventAt?: string;
  /** The top-level data field names of the last event that held data; names only, cleaned, never values. */
  readonly dataFields?: readonly string[];
  /** What was taken on one local day, each event once, however many lines it wrote and however few the history keeps. */
  readonly today?: { readonly day: string; readonly accepted: number; readonly refused: number };
};
