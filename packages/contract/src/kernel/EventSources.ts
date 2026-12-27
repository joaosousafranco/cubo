/**
 * An event source is an address on this computer where a program the user runs can post events (`POST /events/<id>`), with
 * a secret of its own. An automation may also start a round when a matching event arrives.
 */
import type { AutomationTrigger, OfficeHours } from './Automations';

/** How a condition reads a top-level `data` field of an event: its whole text, or a part of it. */
export const EVENT_CONDITION_OPS = ['equals', 'contains'] as const;

export type EventConditionOp = (typeof EVENT_CONDITION_OPS)[number];

/** One test on a top-level `data` field of an event: its text equals the value, or holds it. Never an expression. */
export type EventCondition = {
  readonly field: string;
  readonly op: EventConditionOp;
  readonly value: string;
};

/** What starts an automation's round besides its schedule: events of some types from a source. */
export type EventTrigger = {
  readonly sourceId: string;
  /** The event types that start a round, matched exactly. */
  readonly types: readonly string[];
  /** Up to five tests on `data` fields that must all hold; an event that fails one starts nothing. */
  readonly conditions?: readonly EventCondition[];
  /** The top-level `data` fields the user lets through to the agent; none until the user picks some. */
  readonly fields?: readonly string[];
  /** The most rounds events may start in an hour, 1 to 60; twelve when the user did not set it. Only the user sets it. */
  readonly roundsPerHour?: number;
};

export const MAX_EVENT_TYPES = 20;
export const MAX_EVENT_FIELDS = 30;
export const MAX_EVENT_CONDITIONS = 5;
/** The longest text a condition compares with. */
export const MAX_EVENT_CONDITION_VALUE = 200;
/** How many data field names a source remembers of its last event, for the picker. */
export const MAX_EVENT_DATA_FIELDS = 100;
export const MAX_EVENT_SOURCES = 50;
/** How many event rounds an automation may start in an hour, unless the user set another number. */
export const EVENT_ROUNDS_PER_HOUR = 12;
export const MIN_EVENT_ROUNDS_PER_HOUR = 1;
export const MAX_EVENT_ROUNDS_PER_HOUR = 60;

/** The prefix of a source's secret, so it is never mistaken for the office's own token. */
export const EVENT_SECRET_PREFIX = 'evs_';
/** The prefix of a source's signing key, which is not its secret: a request needs both when signing is on. */
export const EVENT_SIGNING_KEY_PREFIX = 'evk_';
/** The headers of a signed event: when it was signed (seconds since 1970) and `sha256=` and its HMAC in hex. */
export const EVENT_TIMESTAMP_HEADER = 'x-event-timestamp';
export const EVENT_SIGNATURE_HEADER = 'x-event-signature';
/** How far from the office's clock a signed event's timestamp may be, in either direction. */
export const EVENT_SIGNATURE_WINDOW_MS = 5 * 60 * 1000;

/** What became of an event, as the source's history says (metadata only; the data is never kept). */
export const EVENT_OUTCOMES = [
  'round',
  'queued',
  'held',
  'noMatch',
  'paused',
  'duplicate',
  'refused',
  'lost',
] as const;

export type EventOutcome = (typeof EVENT_OUTCOMES)[number];

/** What an agent proposed for an automation that the user alone can approve, from the console. */
export const EVENT_PROPOSAL_KINDS = ['trigger', 'change'] as const;

export type EventProposalKind = (typeof EVENT_PROPOSAL_KINDS)[number];

/** What an automation does at each run, how often, and what starts it: everything that decides what runs. */
export type AutomationPlan = {
  readonly instruction: string;
  readonly everySeconds: number;
  /** A shell command run before each run. */
  readonly check?: string;
  /** What starts a round besides the schedule. */
  readonly trigger?: AutomationTrigger;
  /** When rounds may run. */
  readonly hours?: OfficeHours;
  /** The source and filters of the events that start a round. */
  readonly onEvent?: EventTrigger;
};

/**
 * A pending proposal of an agent, as the console shows it: to start its automation on a source's events (`trigger`), or to
 * change what an automation that starts on events does (`change`). `runs` is exactly what approving it sets up; on a
 * `trigger` the event types are empty, the user's to choose. The agent's words in it are shown as plain text.
 */
export type EventTriggerProposalView = {
  readonly id: string;
  readonly taskId: string;
  readonly kind: EventProposalKind;
  readonly requestedAt: string;
  readonly runs: AutomationPlan;
  /** It took the place of one that was waiting: what the user was reading is not what it says now. */
  readonly updated?: boolean;
};

/** The events a source took today, by what became of them: nothing more is counted. */
export type EventDayCounts = {
  /** Events that got past the checks: they started a round, waited, did not match or met a paused automation. */
  readonly accepted: number;
  /** Events turned away after the sender was known: refused, or an id seen already. */
  readonly refused: number;
};

/** One line of a source's history, as the console shows it: metadata only, never the data. */
export type EventHistoryLineView = {
  readonly at: string;
  readonly outcome: EventOutcome;
  readonly type?: string;
  readonly id?: string;
  readonly size?: number;
  /** The automation the event went to. */
  readonly taskId?: string;
  readonly reason?: string;
  /** For `lost`: the events that were waiting when the office stopped, by type and id. */
  readonly lost?: readonly { readonly type: string; readonly id: string }[];
};

/** A source as the office shows it: never its secret. */
export type EventSourceView = {
  readonly id: string;
  readonly connectorId: string;
  readonly name: string;
  readonly createdAt: string;
  /** Paused for flooding: nothing is accepted until the user resumes it. */
  readonly pausedAt?: string;
  /** Whether events must be signed with the source's signing key; the key itself is never shown again. */
  readonly signing?: boolean;
  readonly lastEventAt?: string;
  /** What the source took today, since midnight on this computer. */
  readonly today: EventDayCounts;
  /** The top-level `data` field names of the last event that held data, for the field picker; never their values. */
  readonly dataFields?: readonly string[];
};
