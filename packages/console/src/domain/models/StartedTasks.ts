import { z } from 'zod';

const started = z.object({ taskId: z.string().min(1) });

/** The task a command started, as the office answered it. */
export class StartedTasks {
  /** The task a command started, as the office answered it: its id, or nothing when the answer names none. */
  startedTaskId(value: unknown): string | undefined {
    const read = started.safeParse(value);
    return read.success ? read.data.taskId : undefined;
  }
}
