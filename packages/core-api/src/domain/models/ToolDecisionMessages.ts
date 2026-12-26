import { Injectable } from '@nestjs/common';

/**
 * What the office tells a task's agent after the user turns a proposed tool down. Only the tool's name, which was checked
 * as a short word, is in it: the agent's own `why`, `instead` and `evidence` are never repeated, because another task that
 * joined the proposal reads these messages too.
 */
@Injectable()
export class ToolDecisionMessages {
  /** *Use what's installed*: this task goes on without the tool, and a later task may propose it. */
  skipped(tool: string): string {
    return `[From the office] The user chose not to install ${tool} for this task. Carry on with what you said you would do instead, or without it. You may propose ${tool} again in a later task.`;
  }

  /** *Decline*: no one proposes the tool on this floor again until the user allows it. */
  declined(tool: string): string {
    return `[From the office] The user declined ${tool} on this floor. Do not propose it again here. Carry on with what you said you would do instead, or without it.`;
  }
}
