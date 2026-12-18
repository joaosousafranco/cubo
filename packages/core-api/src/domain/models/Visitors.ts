import { Injectable } from '@nestjs/common';
import type { ListedSession } from '../ports/AgentRuntime';
import type { Visitor } from './Visitor';

/** The visitors among a harness's sessions, and the first message of the task one moves in as. */
@Injectable()
export class Visitors {
  /** The visitors among a harness's sessions: those the office did not start, the most recently active first. */
  visitorsFrom(
    sessions: readonly ListedSession[],
    place: { readonly floorId: string; readonly harnessId: string; readonly resumable: boolean },
    owned: ReadonlySet<string>,
  ): Visitor[] {
    return sessions
      .filter((session) => !owned.has(session.sessionId))
      .map((session) => ({
        sessionId: session.sessionId,
        floorId: place.floorId,
        harnessId: place.harnessId,
        ...(session.title ? { title: session.title } : {}),
        ...(session.updatedAt ? { updatedAt: session.updatedAt } : {}),
        canMoveIn: place.resumable,
      }));
  }

  /** The most recently active first; those that never said when last. */
  byActivity(a: Visitor, b: Visitor): number {
    return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
  }

  /** The first message of a task a visitor moves in as: what it was doing, then where things stand. */
  moveInPrompt(visitor: Visitor): string {
    const title = visitor.title?.trim() || 'A session from outside the office';
    return `${title}\n\n[Moved in] This session began outside the office, in this folder, and has moved in as an office task. Say in a few lines where the work stands and what is left, then wait for the user.`;
  }
}
