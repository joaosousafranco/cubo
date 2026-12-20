import type { PlanItem } from '@cubo/contract/kernel/AgentActivity';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
import { Injectable } from '@nestjs/common';
import type { Task, TaskStatus } from './Task';

export const GOAL_MAX = 160;
export const DIRECTION_MAX = 80;
export const CARD_FILES_MAX = 20;

/** The floor director's minimal, high-level knowledge of one open task. */
export type TaskCard = {
  readonly taskId: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly parentTaskId?: string;
  /** The task's own id for a top-level task, its parent's for a sub-task: what overlaps compare across. */
  readonly rootTaskId: string;
  readonly runMode: RunMode;
  readonly person?: string;
  readonly type: string;
  /** The first line of the prompt. */
  readonly goal: string;
  /** The plan item in progress, then the next pending one. */
  readonly direction: readonly string[];
  /** Every path the task touched: overlaps compare them all, and a description shows the first {@link CARD_FILES_MAX}. */
  readonly files: readonly string[];
  /** The ids of the spec requirements the tree's intended change changes or removes: on the root's card only. */
  readonly requirements: readonly string[];
};

/**
 * What a card takes from outside the task: who works on it, its type's title, its touched paths and the requirements
 * its intended change touches.
 */
export type TaskCardExtras = {
  readonly person?: string;
  readonly type: string;
  readonly files: readonly string[];
  readonly requirements: readonly string[];
};

/** Makes a task's card and writes it as a few lines for prompts and tools. */
@Injectable()
export class TaskCards {
  of(task: Task, extras: TaskCardExtras): TaskCard {
    return {
      taskId: task.id,
      title: task.title,
      status: task.status,
      ...(task.parentTaskId ? { parentTaskId: task.parentTaskId } : {}),
      rootTaskId: task.parentTaskId ?? task.id,
      runMode: task.runMode,
      ...(extras.person ? { person: extras.person } : {}),
      type: extras.type,
      goal: this.cut(task.prompt.trim().split('\n', 1)[0]!.trim(), GOAL_MAX),
      direction: this.direction(task.plan),
      files: extras.files,
      requirements: task.parentTaskId ? [] : extras.requirements,
    };
  }

  describe(card: TaskCard): string {
    const who = card.person ? `${card.person}, ${card.type}` : card.type;
    const lines = [`${card.title} [${card.status}] (${who})`, `Goal: ${card.goal}`];
    if (card.direction.length > 0) lines.push(`Direction: ${card.direction.join('; ')}`);
    if (card.files.length > 0)
      lines.push(`Files: ${card.files.slice(0, CARD_FILES_MAX).join(', ')}`);
    if (card.requirements.length > 0) lines.push(`Requirements: ${card.requirements.join(', ')}`);
    return lines.join('\n');
  }

  private direction(plan: readonly PlanItem[]): readonly string[] {
    const doing = plan.find((item) => item.status === 'in_progress');
    const next = plan.find((item) => item.status === 'pending');
    return [doing, next]
      .filter((item): item is PlanItem => item !== undefined)
      .map((item) => this.cut(item.content, DIRECTION_MAX));
  }

  private cut(text: string, max: number): string {
    return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
  }
}
