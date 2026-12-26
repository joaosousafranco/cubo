import { Injectable } from '@nestjs/common';
import type { Task } from './Task';

/**
 * Whether a task is held to careful mode because of an event trigger: `careful` when it, or a task it came from, is an
 * automation that starts on events; `unreadable` when the tasks it came from cannot all be found, so nothing is assumed.
 */
export type EventPinState = 'free' | 'careful' | 'unreadable';

type Linked = Pick<Task, 'repeat' | 'parentTaskId' | 'startedFrom' | 'eventRound'>;

/** How far back a task's origins are followed before they are taken for a loop. */
const MAX_ORIGINS = 50;

/**
 * Works out the careful pin of a task from its automation's trigger, at every request: the task's own mode, dial and plan
 * setting are never written, so nothing needs restoring. A task that ran a round on an event stays pinned, and so do the
 * tasks it starts, until the user starts it fresh: ending the round, removing the trigger or the next scheduled round do
 * not lift it.
 */
@Injectable()
export class EventPin {
  stateOf(task: Linked, taskOf: (id: string) => Linked | undefined): EventPinState {
    let at: Linked | undefined = task;
    for (let steps = 0; at && steps < MAX_ORIGINS; steps += 1) {
      if (at.repeat?.onEvent || at.eventRound) return 'careful';
      const origin: string | undefined = at.parentTaskId ?? at.startedFrom;
      if (origin === undefined) return 'free';
      at = taskOf(origin);
    }
    return 'unreadable';
  }
}
