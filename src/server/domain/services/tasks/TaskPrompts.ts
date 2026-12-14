import { isFailure } from '@jsfsi-core/ts-crossplatform';

import { AgentTypeNotFoundFailure } from '../../models/agent-type/failures/AgentTypeNotFoundFailure';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import { HarnessNotFoundFailure } from '../../models/harness/failures/HarnessNotFoundFailure';
import { stepBrief } from '../../models/playbook/Playbook';
import { StaffNotFoundFailure } from '../../models/staff/failures/StaffNotFoundFailure';
import type { Task } from '../../models/task/Task';
import { CARRY_ON_LEAD } from '../../models/teamwork/Teamwork';
import type { TurnEnd } from '../../ports/AgentRuntime';
import type { TaskContextFailure } from './TaskContextResolver';

export type StartIntent =
  | { readonly kind: 'first' }
  /** Carries on after a stop; `colleagues` when the task's sub-tasks carry on too. */
  | { readonly kind: 'continue'; readonly colleagues?: boolean }
  | { readonly kind: 'message'; readonly text: string };

export const CONTINUE_PROMPT = 'You were interrupted. Carry on with the task from where you left off.';

/** The task as a person reads it from the start: its prompt, and the brief of their step when it follows a playbook. */
export function briefOf(task: Pick<Task, 'prompt' | 'playbook'>): string {
  const { playbook } = task;
  return playbook?.state === 'running' ? `${task.prompt}\n\n${stepBrief(playbook)}` : task.prompt;
}

export function promptFor(task: Task, intent: StartIntent, keptContext: boolean): string {
  switch (intent.kind) {
    case 'first':
      return briefOf(task);
    case 'continue':
      if (!keptContext) return briefOf(task);
      return intent.colleagues ? CARRY_ON_LEAD : CONTINUE_PROMPT;
    case 'message': {
      if (keptContext) return intent.text;
      // The brief of a playbook's next step, sent to a new session, is already part of the task as it reads it.
      const brief = briefOf(task);
      return brief.endsWith(intent.text) ? brief : `${brief}\n\n${intent.text}`;
    }
  }
}

export function noticeForStopReason(stopReason: TurnEnd['stopReason']): string | undefined {
  switch (stopReason) {
    case 'max_tokens':
      return 'office:stop-max-tokens';
    case 'max_turn_requests':
      return 'office:stop-max-turn-requests';
    case 'refusal':
      return 'office:stop-refusal';
    default:
      return undefined;
  }
}

export function describeContextFailure(failure: TaskContextFailure): string {
  if (isFailure(FloorNotFoundFailure)(failure)) return 'The floor of this task was removed.';
  if (isFailure(StaffNotFoundFailure)(failure)) return 'The person this task was given to has left the office.';
  if (isFailure(AgentTypeNotFoundFailure)(failure)) return 'The agent type of this person no longer exists.';
  if (isFailure(HarnessNotFoundFailure)(failure)) return 'The harness this task runs on was removed.';
  return 'The office could not read its records.';
}
