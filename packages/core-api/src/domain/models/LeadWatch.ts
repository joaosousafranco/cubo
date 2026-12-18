import { Injectable } from '@nestjs/common';
import type { Task } from './Task';

/** How long a lead may work without a word before the director is told it looks stuck. */
export const QUIET_MS = 15 * 60 * 1000;

/** Why a lead looks blocked: its task failed, the office stopped it, it has been quiet too long, or a part of it failed. */
export type BlockedReason = 'failed' | 'interrupted' | 'quiet' | 'partFailed';

/** A lead the director should help, and since when it is so. */
export type BlockedLead = {
  readonly taskId: string;
  readonly reason: BlockedReason;
  readonly since: string;
};

/** What a reason means, in the words the director reads. */
export const BLOCKED_REASONS: Readonly<Record<BlockedReason, string>> = {
  failed: 'the task failed',
  interrupted: 'the office stopped it while it ran',
  quiet: 'it has been working without a word for 15 minutes',
  partFailed: 'a sub-task of it failed',
};

/** Which of a floor's leads look blocked, for its director. */
@Injectable()
export class LeadWatch {
  /**
   * The floor's leads that look blocked: its open top-level tasks the director does not own that failed, were interrupted,
   * have been quiet too long while working, or wait on a sub-task that failed. Questions for the user and permissions are
   * left out: the director already saw the questions, and only the user can grant a permission.
   */
  blockedLeads(
    tasks: readonly Task[],
    watch: { readonly floorId: string; readonly directorId: string; readonly now: string },
  ): BlockedLead[] {
    const leads = tasks.filter(
      (task) =>
        task.floorId === watch.floorId &&
        !task.parentTaskId &&
        task.staffId !== watch.directorId &&
        task.status !== 'closed',
    );
    return leads.flatMap((task): BlockedLead[] => {
      if (task.status === 'failed')
        return [{ taskId: task.id, reason: 'failed', since: task.updatedAt }];
      if (task.status === 'stopped' && task.interruptedAt) {
        return [{ taskId: task.id, reason: 'interrupted', since: task.interruptedAt }];
      }
      if (
        task.status === 'working' &&
        Date.parse(watch.now) - Date.parse(task.updatedAt) >= QUIET_MS
      ) {
        return [{ taskId: task.id, reason: 'quiet', since: task.updatedAt }];
      }
      if (task.status !== 'idle') return [];
      const failedPart = tasks.find(
        (part) => part.parentTaskId === task.id && part.status === 'failed',
      );
      return failedPart
        ? [{ taskId: task.id, reason: 'partFailed', since: failedPart.updatedAt }]
        : [];
    });
  }
}
