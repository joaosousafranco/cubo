import type { ListedSession } from '../../ports/AgentRuntime';

/** How many visitors a floor shows: the most recently active. */
export const MAX_VISITORS = 20;

/**
 * A session one of the floor's harnesses keeps for the floor's folder that the office did not start: someone working
 * there outside the office. The office only reads what the harness says of it; it can move in as a task.
 */
export type Visitor = {
  readonly sessionId: string;
  readonly floorId: string;
  readonly harnessId: string;
  /** What the harness calls it: what it is doing. */
  readonly title?: string;
  /** When it was last active, as the harness says. */
  readonly updatedAt?: string;
  /** Its harness can pick the session up again, so it can move in. */
  readonly canMoveIn: boolean;
};

/** The visitors among a harness's sessions: those the office did not start, the most recently active first. */
export function visitorsFrom(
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
export function byActivity(a: Visitor, b: Visitor): number {
  return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
}

/** The first message of a task a visitor moves in as: what it was doing, then where things stand. */
export function moveInPrompt(visitor: Visitor): string {
  const title = visitor.title?.trim() || 'A session from outside the office';
  return `${title}\n\n[Moved in] This session began outside the office, in this folder, and has moved in as an office task. Say in a few lines where the work stands and what is left, then wait for the user.`;
}
