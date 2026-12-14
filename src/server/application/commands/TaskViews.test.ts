import type { StaffingDecision } from '../../domain/models/staff/Staffing';
import { NoAssigneeFailure } from '../../domain/models/task/failures/NoAssigneeFailure';
import { aFloor, anAgentType, aStaffMember, aTask } from '../../test/builders';
import { staffingCheckView, taskStartView } from './TaskViews';

const rita = aStaffMember();

describe('TaskViews', () => {
  it('shows a start with the other leads and the pieces that could not start', () => {
    // Act
    const view = taskStartView({
      task: aTask(),
      outcome: 'hired',
      staffName: 'Zeno',
      also: [{ task: aTask({ id: 'task-2' }), outcome: 'queued' }],
      notStarted: [{ name: 'Tests', failure: new NoAssigneeFailure('tester', 'Tester') }],
    });

    // Assert
    expect(view).toEqual({
      task: aTask(),
      outcome: 'hired',
      staffName: 'Zeno',
      also: [{ task: aTask({ id: 'task-2' }), outcome: 'queued' }],
      notStarted: [
        { name: 'Tests', failure: { name: 'NoAssigneeFailure', agentTypeId: 'tester', typeTitle: 'Tester' } },
      ],
    });
  });

  it.each<[StaffingDecision, unknown]>([
    [
      { kind: 'assign', staff: rita },
      { kind: 'assign', staffId: 'staff-1', staffName: 'Rita' },
    ],
    [
      { kind: 'hire', name: 'Zeno', department: { kind: 'existing', department: aFloor().departments[0]! } },
      { kind: 'hire', name: 'Zeno', departmentName: 'Engineering', newDepartment: false },
    ],
    [
      { kind: 'hire', name: 'Zeno', department: { kind: 'new', name: 'Quality' } },
      { kind: 'hire', name: 'Zeno', departmentName: 'Quality', newDepartment: true },
    ],
    [
      { kind: 'queue', staff: rita },
      { kind: 'queue', staffId: 'staff-1', staffName: 'Rita' },
    ],
    [{ kind: 'queue' }, { kind: 'queue' }],
  ])('shows the staffing decision %#', (decision, expected) => {
    // Act
    const view = staffingCheckView({
      check: { decision, ofType: 2, ofTypeWorking: 1, peopleWorking: 3, limit: 4 },
      agentType: anAgentType(),
    });

    // Assert
    expect(view).toEqual({
      agentTypeId: 'software-engineer',
      decision: expected,
      ofType: 2,
      ofTypeWorking: 1,
      peopleWorking: 3,
      limit: 4,
    });
  });
});
