import type { EventDayCounts } from '@cubo/contract/kernel/EventSources';
import { Injectable } from '@nestjs/common';
import type { EventHistoryLine, EventLog, HeldEvent } from './EventSource';

/** How long an event id is remembered, current a replay is refused. */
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

  /**
   * The log with the line added. A line counts toward today's totals unless `counted` is false (an event that wrote
   * a line for each automation counts once) or it only says what became of an event already counted.
   */
  withHistory(log: EventLog, line: EventHistoryLine, counted = true): EventLog {
    const history = [...log.history, line].slice(-MAX_HISTORY_LINES);
    const day = this.startOfDay(line.at);
    const current = log.today?.day === day ? log.today : { day, accepted: 0, refused: 0 };
    const counts =
      counted && !NOT_AN_EVENT.has(line.reason ?? '') ? this.add(current, line) : current;
    return { ...log, history, today: { day, ...counts } };
  }

  withHeld(log: EventLog, held: readonly HeldEvent[]): EventLog {
    return { ...log, held };
  }

  /** What the log counted on the local day `now` falls in: events accepted and events refused, each once. */
  countsOn(log: EventLog, now: string): EventDayCounts {
    return log.today?.day === this.startOfDay(now)
      ? { accepted: log.today.accepted, refused: log.today.refused }
      : { accepted: 0, refused: 0 };
  }

  /** The start of the day `now` falls in, by the clock of this computer. */
  startOfDay(now: string): string {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    return day.toISOString();
  }

  private add(counts: EventDayCounts, line: EventHistoryLine): EventDayCounts {
    return {
      accepted: counts.accepted + (ACCEPTED.has(line.outcome) ? 1 : 0),
      refused: counts.refused + (REFUSED.has(line.outcome) ? 1 : 0),
    };
  }
}
