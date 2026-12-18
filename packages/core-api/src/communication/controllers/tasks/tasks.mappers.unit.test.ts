import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { NoAssigneeFailure } from '../../../domain/models/NoAssigneeFailure';
import type { StaffingDecision } from '../../../domain/models/Staffing';
import { staffingCheckView, taskStartView } from './tasks.mappers';

const rita = aStaffMember();

describe('tasks.mappers', () => {
  describe('#taskStartView', () => {
    describe('happy path', () => {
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
            {
              name: 'Tests',
              failure: { name: 'NoAssigneeFailure', agentTypeId: 'tester', typeTitle: 'Tester' },
            },
          ],
        });
      });
    });
  });

  describe('#staffingCheckView', () => {
    describe('happy path', () => {
      it.each<[StaffingDecision, unknown]>([
        [
          { kind: 'assign', staff: rita },
          { kind: 'assign', staffId: 'staff-1', staffName: 'Rita' },
        ],
        [
          {
            kind: 'hire',
            name: 'Zeno',
            department: { kind: 'existing', department: aFloor().departments[0]! },
          },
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
  });
});
