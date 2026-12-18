import type {
  StaffingCheckView,
  StaffingDecisionView,
  StartedTaskView,
  TaskStartView,
} from '@cubo/contract/contract/OfficeSnapshot';

import type { StaffingDecision } from '../../../domain/models/Staffing';
import type { StaffingResult } from '../../../domain/services/task-staffing/TaskStaffing';
import type { StartedTask, TaskStart } from '../../../domain/services/tasks-service/TasksService';
import { failureView } from '../commands/commands.mappers';

export function taskStartView(start: TaskStart): TaskStartView {
  return {
    ...startedTaskView(start),
    also: start.also.map(startedTaskView),
    notStarted: start.notStarted.map(({ name, failure }) => ({
      name,
      failure: failureView(failure),
    })),
  };
}

function startedTaskView({ task, outcome, staffName }: StartedTask): StartedTaskView {
  return { task, outcome, ...(staffName ? { staffName } : {}) };
}

export function staffingCheckView({ check, agentType }: StaffingResult): StaffingCheckView {
  return {
    agentTypeId: agentType.id,
    decision: decisionView(check.decision),
    ofType: check.ofType,
    ofTypeWorking: check.ofTypeWorking,
    peopleWorking: check.peopleWorking,
    limit: check.limit,
  };
}

function decisionView(decision: StaffingDecision): StaffingDecisionView {
  switch (decision.kind) {
    case 'assign':
      return { kind: 'assign', staffId: decision.staff.id, staffName: decision.staff.name };
    case 'hire': {
      const { department } = decision;
      return {
        kind: 'hire',
        name: decision.name,
        departmentName: department.kind === 'new' ? department.name : department.department.name,
        newDepartment: department.kind === 'new',
      };
    }
    case 'queue':
      return decision.staff
        ? { kind: 'queue', staffId: decision.staff.id, staffName: decision.staff.name }
        : { kind: 'queue' };
  }
}
