import type { AgentActivity } from '@cubo/contract/kernel/AgentActivity';
import { Injectable } from '@nestjs/common';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';

/** How long a working turn may go without a word from its agent, with nothing running, before the office calls it stalled. */
export const STALL_MS = 10 * 60 * 1000;
/** How often the office looks for stalled turns. */
export const STALL_CHECK_MS = 60 * 1000;
/** How many times in a row the office carries a stalled task on before it stops it for the user. */
export const MAX_STALL_CARRY_ONS = 2;

/** What the office does with a stalled turn: carries it on in a new turn, or stops the task for the user. */
export type StallAction = 'carry-on' | 'stop';

/**
 * Watches the turns that run for a word from their agent. A turn whose agent goes silent, with no tool call running, no
 * command running in its terminals and no permission waiting, has stalled: its harness lost the reply mid-way and nothing
 * will end the turn on its own.
 */
@Injectable()
export class TurnWatch {
  /** When each running turn last heard from its agent, in milliseconds. */
  private readonly heardAt = new Map<string, number>();
  /** The tool calls each running turn has in progress. */
  private readonly running = new Map<string, Set<string>>();
  /** How many times in a row each task stalled since a turn of it last ended on its own. */
  private readonly stalls = new Map<string, number>();

  constructor(private readonly clock: Clock) {}

  /** A turn started: it has heard from nobody yet, so its silence counts from now. */
  started(taskId: string): void {
    this.heardAt.set(taskId, this.nowMs());
    this.running.set(taskId, new Set());
  }

  /** The agent of a running turn said or did something. */
  heard(taskId: string, activity: AgentActivity): void {
    if (!this.heardAt.has(taskId)) return;
    this.heardAt.set(taskId, this.nowMs());
    if (activity.type !== 'tool') return;
    const running = this.running.get(taskId)!;
    if (activity.status === 'in_progress') running.add(activity.toolCallId);
    if (activity.status === 'completed' || activity.status === 'failed')
      running.delete(activity.toolCallId);
  }

  /** The turn's prompt came back, however it ended: there is nothing left to watch. */
  ended(taskId: string): void {
    this.heardAt.delete(taskId);
    this.running.delete(taskId);
  }

  /** A turn ended on its own: the stalls before it no longer count. */
  settled(taskId: string): void {
    this.stalls.delete(taskId);
  }

  /** The working tasks whose turn has stalled; `busy` says whether a command of the task still runs in a terminal. */
  stalled(tasks: readonly Task[], busy: (taskId: string) => boolean): readonly string[] {
    const now = this.nowMs();
    return tasks
      .filter((task) => {
        const heardAt = this.heardAt.get(task.id);
        return (
          task.status === 'working' &&
          heardAt !== undefined &&
          now - heardAt >= STALL_MS &&
          this.running.get(task.id)!.size === 0 &&
          !busy(task.id)
        );
      })
      .map((task) => task.id);
  }

  /** What to do with a task whose turn stalled; its silence counts again from now, so it is not acted on twice at once. */
  stallSeen(taskId: string): StallAction {
    const count = (this.stalls.get(taskId) ?? 0) + 1;
    this.stalls.set(taskId, count);
    this.heardAt.set(taskId, this.nowMs());
    return count <= MAX_STALL_CARRY_ONS ? 'carry-on' : 'stop';
  }

  private nowMs(): number {
    return Date.parse(this.clock.now());
  }
}
