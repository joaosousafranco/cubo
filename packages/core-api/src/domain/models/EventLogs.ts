import type { EventDayCounts } from '@cubo/contract/kernel/EventSources';
import { Injectable } from '@nestjs/common';
import type { EventHistoryLine, EventLog, HeldEvent } from './EventSource';

/** How long an event id is remembered, so a replay is refused. */
export const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** The ids kept for each source; at the cap the oldest goes first. */
export const MAX_SEEN_IDS = 10_000;
/** The history lines kept for each source. */
export const MAX_HISTORY_LINES = 100;

/** Lines that say what became of an event the office already counted, or are not an event at all. */
const NOT_AN_EVENT = new Set(['ids-evicted', 'hours-opened', 'round-failed']);
const ACCEPTED = new Set(['round', 'queued', 'held', 'noMatch', 'paused']);
const REFUSED = new Set(['refused', 'duplicate']);

/** Rules for what the office keeps of a source's events: the ids seen lately, the history and what waits for a round. */
@Injectable()
export class EventLogs {
  empty(id: string): EventLog {
    return { id, seen: [], history: [], held: [] };
  }

  /** Whether the id (as a digest) was seen within the window. */
  isSeen(log: EventLog, digest: string, now: string): boolean {
    const since = Date.parse(now) - DEDUPE_WINDOW_MS;
    return log.seen.some((seen) => seen.digest === digest && Date.parse(seen.at) > since);
  }

  /** The log with the id remembered and those past the window forgotten. The oldest goes when the cap is reached. */
  withSeen(
    log: EventLog,
    digest: string,
    now: string,
  ): { readonly log: EventLog; readonly evicted: boolean } {
    const since = Date.parse(now) - DEDUPE_WINDOW_MS;
    const recent = log.seen.filter((seen) => Date.parse(seen.at) > since && seen.digest !== digest);
    const evicted = recent.length >= MAX_SEEN_IDS;
    const kept = evicted ? recent.slice(recent.length - MAX_SEEN_IDS + 1) : recent;
    return { log: { ...log, seen: [...kept, { digest, at: now }], lastEventAt: now }, evicted };
  }

  withHistory(log: EventLog, line: EventHistoryLine): EventLog {
    return { ...log, history: [...log.history, line].slice(-MAX_HISTORY_LINES) };
  }

  withHeld(log: EventLog, held: readonly HeldEvent[]): EventLog {
    return { ...log, held };
  }

  /** What the log's history counts from `since` on: events accepted and events refused, each once. */
  countsSince(log: EventLog, since: string): EventDayCounts {
    const from = Date.parse(since);
    const events = log.history.filter(
      (line) => Date.parse(line.at) >= from && !NOT_AN_EVENT.has(line.reason ?? ''),
    );
    return {
      accepted: events.filter((line) => ACCEPTED.has(line.outcome)).length,
      refused: events.filter((line) => REFUSED.has(line.outcome)).length,
    };
  }

  /** The start of the day `now` falls in, by the clock of this computer. */
  startOfDay(now: string): string {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    return day.toISOString();
  }
}
