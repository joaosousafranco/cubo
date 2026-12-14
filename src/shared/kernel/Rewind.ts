/** The most attempts a race starts at once. */
export const MAX_ATTEMPTS = 3;

/** One of the attempts a race started at the same work: which race, which attempt and of how many. */
export type TaskRace = { readonly id: string; readonly attempt: number; readonly of: number };

/**
 * The files as a turn left them, kept so the task can be rewound to it: the turn is named by the user's message that started
 * it, and `at` is when it ended.
 */
export type TurnCheckpoint = { readonly entryId: string; readonly at: string };

/** What rewinding a task to a turn would do: the files it puts back, or the other task whose work it would undo. */
export type RewindPreview = {
  readonly files: readonly string[];
  readonly blockedBy?: { readonly taskId: string; readonly title: string; readonly file: string };
};
