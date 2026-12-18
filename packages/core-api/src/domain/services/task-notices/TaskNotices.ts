import type { NoticeBody } from '@cubo/contract/contract/Notices';
import { Injectable } from '@nestjs/common';

import type { Task } from '../../models/Task';

/** The notices the office raises about tasks. */
@Injectable()
export class TaskNotices {
  /** How a task found its person, for its toast. */
  outcome(task: Task, outcome: 'assigned' | 'hired' | 'queued', name?: string): NoticeBody {
    return {
      kind: 'taskOutcome',
      taskId: task.id,
      title: task.title,
      outcome,
      agentTypeId: task.agentTypeId,
      ...(task.staffId ? { staffId: task.staffId } : {}),
      ...(name ? { name } : {}),
    };
  }
}
