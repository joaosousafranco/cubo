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
