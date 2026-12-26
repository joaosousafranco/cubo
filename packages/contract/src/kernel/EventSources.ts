/**
 * An event source is an address on this computer where a program the user runs can post events (`POST /events/<id>`), with
 * a secret of its own. An automation may also start a round when a matching event arrives.
 */

/** What starts an automation's round besides its schedule: events of some types from a source. */
export type EventTrigger = {
  readonly sourceId: string;
  /** The event types that start a round, matched exactly. */
  readonly types: readonly string[];
  /** The top-level `data` fields the user lets through to the agent; none until the user picks some. */
  readonly fields?: readonly string[];
};

export const MAX_EVENT_TYPES = 20;
export const MAX_EVENT_FIELDS = 30;
export const MAX_EVENT_SOURCES = 50;
/** How many event rounds an automation may start in an hour. */
export const EVENT_ROUNDS_PER_HOUR = 12;

/** The prefix of a source's secret, so it is never mistaken for the office's own token. */
export const EVENT_SECRET_PREFIX = 'evs_';

/** What became of an event, as the source's history says (metadata only; the data is never kept). */
export const EVENT_OUTCOMES = [
  'round',
  'queued',
  'noMatch',
  'paused',
  'duplicate',
  'refused',
  'lost',
] as const;

export type EventOutcome = (typeof EVENT_OUTCOMES)[number];

/** A source as the office shows it: never its secret. */
export type EventSourceView = {
  readonly id: string;
  readonly connectorId: string;
  readonly name: string;
  readonly createdAt: string;
  /** Paused for flooding: nothing is accepted until the user resumes it. */
  readonly pausedAt?: string;
  readonly lastEventAt?: string;
};
