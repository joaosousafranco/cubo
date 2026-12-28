import { isFailure } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookRules } from '../../models/PlaybookRules';
import { RUN_PREFIX } from '../../models/Repeat';
import { StaffNotFoundFailure } from '../../models/StaffNotFoundFailure';
import type { Task } from '../../models/Task';
import { CARRY_ON_LEAD } from '../../models/Teamwork';
import type { TurnEnd } from '../../ports/AgentRuntime';
import type { TaskContextFailure } from '../task-context-resolver/TaskContextResolver';

export type StartIntent =
  | { readonly kind: 'first' }
  /** Carries on after a stop; `colleagues` when the task's sub-tasks carry on too. */
  | { readonly kind: 'continue'; readonly colleagues?: boolean }
  /**
   * `followsOn` when it follows a turn just ended into a new session: it was queued, or `steered`, sent while the person
   * worked, which a session that kept the conversation is told.
   */
  | { readonly kind: 'message'; readonly text: string; readonly followsOn?: 'queued' | 'steered' };

export const CONTINUE_PROMPT =
  'You were interrupted. Carry on with the task from where you left off.';

/** What the office prompts a task's person with, and what it tells the user when a turn or a session does not go as asked. */
@Injectable()
export class TaskPrompts {
  constructor(private readonly playbookRules: PlaybookRules) {}

  /** The task as a person reads it from the start: its prompt, and the brief of their step when it follows a playbook. */
  briefOf(task: Pick<Task, 'prompt' | 'playbook'>): string {
    const { playbook } = task;
    return playbook?.state === 'running'
      ? `${task.prompt}\n\n${this.playbookRules.stepBrief(playbook)}`
      : task.prompt;
  }

  /** What a turn is prompted with: the task's brief, or the user's message, as a session that kept its context needs it. */
  promptFor(task: Task, intent: StartIntent, keptContext: boolean): string {
    switch (intent.kind) {
      case 'first':
        return this.briefOf(task);
      case 'continue':
        if (!keptContext) return this.briefOf(task);
        return intent.colleagues ? CARRY_ON_LEAD : CONTINUE_PROMPT;
      case 'message': {
        if (keptContext) return intent.text;
        // The brief of a playbook's next step, sent to a new session, is already part of the task as it reads it.
        const brief = this.briefOf(task);
        return brief.endsWith(intent.text) ? brief : `${brief}\n\n${intent.text}`;
      }
    }
  }

  /**
   * The line a later run of a repeating task starts with, so its person knows the work comes again: the office's own count
   * of runs, for a message that is a scheduled run. Empty for a first run, a one-off task and any other message.
   */
  repeatNote(task: Pick<Task, 'repeat'>, text: string): string {
    const runs = task.repeat?.runs ?? 0;
    if (runs < 2 || !text.startsWith(RUN_PREFIX)) return '';
    return `[This is run ${runs} of a repeating task: work you did by hand in an earlier run comes again. If it gives the same answer every time, script it.]\n\n`;
  }

  /** The notice a turn that stopped short leaves in the conversation, when it stopped for a reason the user should know. */
  noticeForStopReason(stopReason: TurnEnd['stopReason']): string | undefined {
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

  /** Why a task's session could not open, in the user's words. */
  describeContextFailure(failure: TaskContextFailure): string {
    if (isFailure(FloorNotFoundFailure)(failure)) return 'The floor of this task was removed.';
    if (isFailure(StaffNotFoundFailure)(failure))
      return 'The person this task was given to has left the office.';
    if (isFailure(AgentTypeNotFoundFailure)(failure))
      return 'The agent type of this person no longer exists.';
    if (isFailure(HarnessNotFoundFailure)(failure))
      return 'The harness this task runs on was removed.';
    return 'The office could not read its records.';
  }
}
