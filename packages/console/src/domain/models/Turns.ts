import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { RewindPreview, TurnCheckpoint } from '@cubo/contract/kernel/Rewind';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { z } from 'zod';

type UserEntry = Extract<TranscriptEntry, { kind: 'user' }>;
export type Operation = Extract<TranscriptEntry, { kind: 'tool' }>;

/** One turn of a task: the message that started it, what followed, its operations and files, and its checkpoint. */
export type Turn = {
  readonly number: number;
  readonly message: UserEntry;
  readonly operations: readonly Operation[];
  readonly files: readonly string[];
  readonly checkpoint?: TurnCheckpoint;
};

const preview = z.object({
  files: z.array(z.string()),
  blockedBy: z.object({ taskId: z.string(), title: z.string(), file: z.string() }).optional(),
});

/** A task's turns and what rewinding one would do. */
export class Turns {
  /** A task's turns, oldest first: each starts with a message and runs until the next one. */
  turnsOf(
    entries: readonly TranscriptEntry[],
    checkpoints: readonly TurnCheckpoint[] = [],
  ): Turn[] {
    const turns: { message: UserEntry; operations: Operation[] }[] = [];
    for (const entry of entries) {
      if (entry.kind === 'user') turns.push({ message: entry, operations: [] });
      else if (entry.kind === 'tool') turns.at(-1)?.operations.push(entry);
    }
    return turns.map(({ message, operations }, index) => {
      const checkpoint = checkpoints.find((each) => each.entryId === message.id);
      return {
        number: index + 1,
        message,
        operations,
        files: [
          ...new Set(operations.flatMap((operation) => operation.diffs.map((diff) => diff.path))),
        ],
        ...(checkpoint ? { checkpoint } : {}),
      };
    });
  }

  /** Whether a task can be rewound now: it must be stopped, waiting for you, and still open. */
  canRewind(task: Pick<TaskView, 'status'>): boolean {
    return task.status === 'idle' || task.status === 'stopped' || task.status === 'failed';
  }

  /** What the office said a rewind would do, or nothing when the answer does not read as that. */
  readPreview(value: unknown): RewindPreview | undefined {
    const read = preview.safeParse(value);
    return read.success ? read.data : undefined;
  }
}
