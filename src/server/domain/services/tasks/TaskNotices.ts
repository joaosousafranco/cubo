import type { NoticeBody } from '#shared/contract/Notices';

import type { Task } from '../../models/task/Task';

/** How a task found its person, for its toast. */
export function outcomeNotice(task: Task, outcome: 'assigned' | 'hired' | 'queued', name?: string): NoticeBody {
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
