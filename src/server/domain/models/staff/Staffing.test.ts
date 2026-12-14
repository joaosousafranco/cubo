import { aFloor, anAgentType, aStaffMember, aTask } from '../../../test/builders';
import type { Floor } from '../floor/Floor';
import { NoAssigneeFailure } from '../task/failures/NoAssigneeFailure';
import type { Task } from '../task/Task';
import {
  checkForPerson,
  checkStaffing,
  departmentFor,
  departmentNameFor,
  hasWork,
  helpsOnOpenTask,
  isBusy,
  needsDepartment,
  peopleWorking,
  type StaffingRequest,
  withoutWorkSince,
} from './Staffing';
import type { StaffMember } from './StaffMember';

const developer = anAgentType({ id: 'software-engineer', title: 'Software Engineer' });
const engineering = {
  id: 'dep-1',
  name: 'Engineering',
  color: 'violet' as const,
  defaultAgentTypeId: 'software-engineer',
};

function person(id: string, overrides: Partial<StaffMember> = {}): StaffMember {
  return aStaffMember({ id, name: id, ...overrides });
}

function task(staffId: string, status: Task['status'], updatedAt = '2026-12-11T10:00:00.000Z'): Task {
  return aTask({ id: `${staffId}-${status}-${updatedAt}`, staffId, status, updatedAt });
}

function request(overrides: Partial<StaffingRequest> = {}): StaffingRequest {
  return {
    floor: aFloor(),
    agentType: developer,
    staff: [],
    tasks: [],
    limit: 4,
    autoHire: true,
    hireName: 'Zeno',
    ...overrides,
  };
}

describe('Staffing', () => {
  describe('work', () => {
    it('is busy only while a turn of theirs runs', () => {
      expect([isBusy('a', [task('a', 'waiting')]), isBusy('a', [task('a', 'idle'), task('b', 'working')])]).toEqual([
        true,
        false,
      ]);
    });

    it('has work with an open task that is not stopped', () => {
      expect([
        hasWork('a', [task('a', 'idle')]),
        hasWork('a', [task('a', 'queued')]),
        hasWork('a', [task('a', 'stopped'), task('a', 'closed')]),
      ]).toEqual([true, true, false]);
    });

    it('keeps a helper on a task still open until the lead dismisses them, though their part reported', () => {
      // Arrange
      const lead = aTask({ id: 'main', staffId: 'lead', status: 'idle' });
      const part = aTask({ id: 'part', staffId: 'a', status: 'closed', parentTaskId: 'main' });

      // Act
      const helps = [
        helpsOnOpenTask('a', [lead, part]),
        helpsOnOpenTask('a', [{ ...lead, status: 'closed' }, part]),
        helpsOnOpenTask('a', [lead, { ...part, dismissedAt: '2026-12-11T10:00:00.000Z' }]),
        helpsOnOpenTask('a', [part]),
        helpsOnOpenTask('b', [lead, part]),
      ];

      // Assert
      expect(helps).toEqual([true, false, false, false, false]);
    });

    it('counts a helper without work from when the task they helped on closed, or from their dismissal', () => {
      // Arrange
      const member = { id: 'a', hiredAt: '2026-12-01T00:00:00.000Z' };
      const lead = aTask({ id: 'main', staffId: 'lead', status: 'idle', updatedAt: '2026-12-09T00:00:00.000Z' });
      const part = aTask({
        id: 'part',
        staffId: 'a',
        status: 'closed',
        parentTaskId: 'main',
        closedAt: '2026-12-05T00:00:00.000Z',
      });
      const closedLead = { ...lead, status: 'closed' as const, closedAt: '2026-12-08T00:00:00.000Z' };

      // Act
      const since = [
        withoutWorkSince(member, [lead, part]),
        withoutWorkSince(member, [closedLead, part]),
        withoutWorkSince(member, [closedLead, { ...part, dismissedAt: '2026-12-05T00:00:00.000Z' }]),
        withoutWorkSince(member, [{ ...closedLead, closedAt: '2026-12-02T00:00:00.000Z' }, part]),
        withoutWorkSince(member, [part]),
      ];

      // Assert
      expect(since).toEqual([
        undefined,
        '2026-12-08T00:00:00.000Z',
        '2026-12-05T00:00:00.000Z',
        '2026-12-05T00:00:00.000Z',
        '2026-12-05T00:00:00.000Z',
      ]);
    });

    it('counts each person working once, and nobody for tasks without a person', () => {
      expect(
        peopleWorking([
          task('a', 'working'),
          task('a', 'starting'),
          task('b', 'waiting'),
          task('c', 'idle'),
          aTask({ id: 'x', staffId: undefined, status: 'working' }),
        ]),
      ).toBe(2);
    });
  });

  describe('checkStaffing', () => {
    it('gives the task to the person of the type without work the longest, then the earliest hired', () => {
      // Arrange
      const staff = [
        person('busy'),
        person('new-hire'),
        person('recent', { hiredAt: '2026-12-01T00:00:00.000Z' }),
        person('rested', { hiredAt: '2026-12-02T00:00:00.000Z' }),
        person('rested-older', { hiredAt: '2026-11-02T00:00:00.000Z' }),
        person('tester', { agentTypeId: 'automation-qa', hiredAt: '2020-01-01T00:00:00.000Z' }),
        person('elsewhere', { floorId: 'floor-2', hiredAt: '2020-01-01T00:00:00.000Z' }),
      ];
      const tasks = [
        task('busy', 'working'),
        task('recent', 'closed', '2026-12-10T00:00:00.000Z'),
        task('recent', 'closed', '2026-12-03T00:00:00.000Z'),
        task('rested', 'closed', '2026-12-04T00:00:00.000Z'),
        task('rested', 'closed', '2026-12-05T00:00:00.000Z'),
        task('rested-older', 'closed', '2026-12-05T00:00:00.000Z'),
      ];

      // Act
      const [check] = checkStaffing(request({ staff, tasks }));

      // Assert
      expect(check).toEqual({
        decision: { kind: 'assign', staff: staff[4] },
        ofType: 5,
        ofTypeWorking: 1,
        peopleWorking: 1,
        limit: 4,
      });
    });

    it('queues for the free person at the limit of people working at once', () => {
      // Arrange
      const free = person('free');

      // Act
      const [check] = checkStaffing(request({ staff: [free], tasks: [task('x', 'working')], limit: 1 }));

      // Assert
      expect(check?.decision).toEqual({ kind: 'queue', staff: free });
    });

    it('hires when everyone of the type works', () => {
      // Act
      const [check] = checkStaffing(request({ staff: [person('busy')], tasks: [task('busy', 'idle')] }));

      // Assert
      expect(check).toEqual({
        decision: { kind: 'hire', name: 'Zeno', department: { kind: 'existing', department: engineering } },
        ofType: 1,
        ofTypeWorking: 1,
        peopleWorking: 0,
        limit: 4,
      });
    });

    it('queues for the first free one of the type at the limit instead of hiring', () => {
      // Act
      const [check] = checkStaffing(request({ tasks: [task('x', 'working')], limit: 1 }));

      // Assert
      expect(check?.decision).toEqual({ kind: 'queue' });
    });

    it('with hiring off, gives the task to the least busy person of the type, alongside their work', () => {
      // Arrange
      const staff = [
        person('two'),
        person('one', { hiredAt: '2026-12-02T00:00:00.000Z' }),
        person('one-older', { hiredAt: '2026-11-01T00:00:00.000Z' }),
      ];
      const tasks = [task('two', 'idle'), task('two', 'working'), task('one', 'idle'), task('one-older', 'idle')];

      // Act
      const [check] = checkStaffing(request({ staff, tasks, autoHire: false }));

      // Assert
      expect(check?.decision).toEqual({ kind: 'assign', staff: staff[2] });
    });

    it('with hiring off, queues for the least busy person at the limit', () => {
      // Arrange
      const busy = person('busy');

      // Act
      const [check] = checkStaffing(
        request({ staff: [busy], tasks: [task('busy', 'idle'), task('x', 'working')], autoHire: false, limit: 1 }),
      );

      // Assert
      expect(check?.decision).toEqual({ kind: 'queue', staff: busy });
    });

    it('with hiring off and nobody of the type, fails', () => {
      // Act
      const [, failure] = checkStaffing(request({ autoHire: false }));

      // Assert
      expect(failure).toEqual(new NoAssigneeFailure('software-engineer', 'Software Engineer'));
    });
  });

  describe('checkForPerson', () => {
    const ada = person('ada');

    it('gives the task at once, also alongside other work', () => {
      expect(checkForPerson(ada, [task('ada', 'idle')], 4)).toEqual({
        decision: { kind: 'assign', staff: ada },
        ofType: 1,
        ofTypeWorking: 1,
        peopleWorking: 0,
        limit: 4,
      });
    });

    it('queues at the limit when they are not already working', () => {
      expect(checkForPerson(ada, [task('x', 'working')], 1).decision).toEqual({ kind: 'queue', staff: ada });
    });

    it('gives the task at the limit when they are one of the people working', () => {
      expect(checkForPerson(ada, [task('ada', 'working')], 1)).toEqual({
        decision: { kind: 'assign', staff: ada },
        ofType: 1,
        ofTypeWorking: 1,
        peopleWorking: 1,
        limit: 1,
      });
    });
  });

  describe('departmentFor', () => {
    const quality = { id: 'q', name: 'quality', color: 'teal' as const };
    const other = { id: 'o', name: 'Other', color: 'amber' as const };
    const tester = anAgentType({ id: 'automation-qa', title: 'Automation QA' });
    const floorWith = (...departments: Floor['departments']): Floor => aFloor({ departments });

    it('takes the department that suggests the type', () => {
      expect(departmentFor(floorWith(other, engineering), developer, [])).toEqual({
        kind: 'existing',
        department: engineering,
      });
    });

    it('else the department where people of the type sit', () => {
      // Arrange
      const staff = [
        person('t', { agentTypeId: 'automation-qa', departmentId: 'o' }),
        person('away', { agentTypeId: 'automation-qa', departmentId: 'q', floorId: 'floor-2' }),
      ];

      // Act
      const choice = departmentFor(floorWith(quality, other), tester, staff);

      // Assert
      expect(choice).toEqual({ kind: 'existing', department: other });
    });

    it('else the department named for the type, ignoring case', () => {
      expect(departmentFor(floorWith(other, quality), tester, [])).toEqual({ kind: 'existing', department: quality });
    });

    it('else the department the office judged fits', () => {
      expect(departmentFor(floorWith(other), tester, [], 'o')).toEqual({ kind: 'existing', department: other });
    });

    it('else a new department named for the type', () => {
      expect(departmentFor(floorWith(other), tester, [], 'gone')).toEqual({ kind: 'new', name: 'Quality' });
    });

    it("never picks the director's office, even one that suggests the type, seats it or is named for it", () => {
      // Arrange
      const office = { id: 'd', name: 'Quality', color: 'rose' as const, director: true as const };
      const suggests = { ...office, defaultAgentTypeId: 'automation-qa' };
      const staff = [person('t', { agentTypeId: 'automation-qa', departmentId: 'd' })];

      // Act
      const choices = [
        departmentFor(floorWith(suggests), tester, []),
        departmentFor(floorWith(office), tester, staff),
        departmentFor(floorWith(office), tester, [], 'd'),
      ];

      // Assert
      expect(choices).toEqual([
        { kind: 'new', name: 'Quality' },
        { kind: 'new', name: 'Quality' },
        { kind: 'new', name: 'Quality' },
      ]);
    });

    it('needs a department only when it would make a new one', () => {
      expect([needsDepartment(floorWith(other), tester, []), needsDepartment(floorWith(quality), tester, [])]).toEqual([
        true,
        false,
      ]);
    });
  });

  describe('departmentNameFor', () => {
    it.each([
      ['software-engineer', 'Software Engineer', 'Engineering'],
      ['unit-director', 'Unit Director', 'Direction'],
      ['business-analyst', 'Business analyst', 'Product'],
      ['product-owner', 'Product Owner', 'Product'],
      ['tech-lead', 'Tech lead', 'Engineering'],
      ['code-reviewer', 'Code Reviewer', 'Engineering'],
      ['automation-qa', 'Automation QA', 'Quality'],
      ['functional-qa', 'Functional QA', 'Quality'],
      ['customer-success', 'Customer Success', 'Customer Success'],
      ['documentation-producer', 'Documentation Producer', 'Customer Success'],
      ['x1', ' Release manager ', 'Release manager'],
      ['x2', `${'Very long title '.repeat(3)}`, 'Very long title Very long title Very lon'],
    ])('names the department of %s', (id, title, name) => {
      expect(departmentNameFor({ id, title })).toBe(name);
    });
  });
});
