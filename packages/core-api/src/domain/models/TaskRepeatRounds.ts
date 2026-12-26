import type { AutomationRound } from '@cubo/contract/kernel/Automations';
import { MAX_ROUNDS } from '@cubo/contract/kernel/Automations';
import { Injectable } from '@nestjs/common';
import type { TaskRepeat } from './TaskRepeat';

/** When a repeating task runs again after a turn. */
@Injectable()
export class TaskRepeatRounds {
  /** `seconds` after `now`, as an ISO time. */
  later(now: string, seconds: number): string {
    return new Date(Date.parse(now) + seconds * 1000).toISOString();
  }

  /** The repeat with one more round, keeping the last {@link MAX_ROUNDS}. */
  withRound(
    rounds: readonly AutomationRound[] | undefined,
    round: AutomationRound,
  ): AutomationRound[] {
    return [...(rounds ?? []), round].slice(-MAX_ROUNDS);
  }

  /** A turn ended: a repeat that is not paused runs next after the interval, or after the wait the person chose for this once. */
  repeatAfterTurn(repeat: TaskRepeat, now: string, tokens: number): TaskRepeat {
    const { nextInSeconds, nextRunAt, roundTokensFrom, ...kept } = repeat;
    const last = kept.rounds?.at(-1);
    const byEvent = roundTokensFrom !== undefined && last?.outcome === 'event';
    const rest =
      roundTokensFrom !== undefined && (last?.outcome === 'worked' || byEvent)
        ? {
            ...kept,
            rounds: [
              ...kept.rounds!.slice(0, -1),
              { ...last, tokens: Math.max(0, tokens - roundTokensFrom) },
            ],
          }
        : kept;
    // A round an event started leaves the schedule as it was: the next scheduled round is still when it was due.
    if (repeat.paused) return rest;
    if (byEvent && nextRunAt && nextInSeconds === undefined) return { ...rest, nextRunAt };
    return { ...rest, nextRunAt: this.later(now, nextInSeconds ?? repeat.everySeconds) };
  }
}
