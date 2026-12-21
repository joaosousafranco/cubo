import { mock } from '@jsfsi-core/ts-crossplatform';

import type { Task } from '../src/domain/models/Task';
import type { PlaybookRunner } from '../src/domain/services/playbook-runner/PlaybookRunner';
import type { ReviewDesk } from '../src/domain/services/review-desk/ReviewDesk';
import type { TaskStaffing } from '../src/domain/services/task-staffing/TaskStaffing';
import { TaskTurns } from '../src/domain/services/task-turns/TaskTurns';
import type { TeamworkService } from '../src/domain/services/teamwork-service/TeamworkService';
import type { TemporaryStaff } from '../src/domain/services/temporary-staff/TemporaryStaff';
import type { TurnReader } from '../src/domain/services/turn-reader/TurnReader';

/** What a test does when a task waits for staff or ends a turn. */
export type TurnHooks = {
  staffWaiting(task: Task): Promise<boolean>;
  turnEnded(task: Task): Promise<void>;
  endedBeforeRestart?(task: Task): Promise<void>;
};

/** A task's turns as a test hears them: the hooks it gives, instead of the office's own order of things. */
export class TestTaskTurns extends TaskTurns {
  constructor(private readonly hooks: TurnHooks) {
    super(
      mock<TaskStaffing>(),
      mock<TeamworkService>(),
      mock<PlaybookRunner>(),
      mock<ReviewDesk>(),
      mock<TurnReader>(),
      mock<TemporaryStaff>(),
    );
  }

  override staffWaiting(task: Task): Promise<boolean> {
    return this.hooks.staffWaiting(task);
  }

  override async turnEnded(task: Task): Promise<void> {
    await this.hooks.turnEnded(task);
  }

  override async endedBeforeRestart(task: Task): Promise<void> {
    await this.hooks.endedBeforeRestart?.(task);
  }
}
