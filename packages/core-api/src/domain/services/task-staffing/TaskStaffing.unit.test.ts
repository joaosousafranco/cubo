import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { answerOracle, flush, testOffice } from '../../../../test/TestOffice';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { NoAssigneeFailure } from '../../models/NoAssigneeFailure';
import { StaffNotFoundFailure } from '../../models/StaffNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { TaskStartCancelledFailure } from '../../models/TaskStartCancelledFailure';

const STORAGE = new StorageFailure('disk full');
const DEVELOPERS = { kind: 'agentType' as const, agentTypeId: 'software-engineer' };
const TESTERS = { kind: 'agentType' as const, agentTypeId: 'automation-qa' };
const RITA = { kind: 'person' as const, staffId: 'staff-1' };
const tester = anAgentType({ id: 'automation-qa', title: 'Tester', description: 'Tests things' });
const docs = { id: 'docs', name: 'Docs', color: 'amber' as const };
const engineering = aFloor().departments[0]!;

async function loaded(options: Parameters<typeof testOffice>[0] = {}) {
  const office = testOffice(options);
  await office.journal.load();
  return office;
}

describe('TaskStaffing', () => {
  describe('check', () => {
    it('shows the person of the type without work, with the numbers behind it', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const [result] = await office.staffing.check('floor-1', DEVELOPERS);

      // Assert
      expect(result).toEqual({
        check: {
          decision: { kind: 'assign', staff: aStaffMember() },
          ofType: 1,
          ofTypeWorking: 0,
          peopleWorking: 0,
          limit: 4,
        },
        agentType: anAgentType(),
      });
    });

    it('shows a hire with a free name, or the name given, when everyone of the type has work', async () => {
      // Arrange
      const office = await loaded({ tasks: [aTask({ status: 'idle' })] });

      // Act
      const [free] = await office.staffing.check('floor-1', DEVELOPERS);
      const [given] = await office.staffing.check('floor-1', DEVELOPERS, { hireName: ' Zeno ' });

      // Assert
      expect([free?.check.decision, given?.check.decision]).toEqual([
        {
          kind: 'hire',
          name: 'Ada Lovelace',
          department: { kind: 'existing', department: engineering },
        },
        { kind: 'hire', name: 'Zeno', department: { kind: 'existing', department: engineering } },
      ]);
    });

    it('leaves the task being staffed out of the work it counts', async () => {
      // Arrange
      const office = await loaded({ tasks: [aTask({ status: 'idle' })] });

      // Act
      const [result] = await office.staffing.check('floor-1', DEVELOPERS, { taskId: 'task-1' });

      // Assert
      expect(result?.check.decision.kind).toBe('assign');
    });

    it('shows what happens to a task given to a person, with their agent type', async () => {
      // Arrange
      const office = await loaded({
        tasks: [aTask({ staffId: 'x', status: 'working' })],
        settings: { maxWorking: 1 },
      });

      // Act
      const [result] = await office.staffing.check('floor-1', RITA);

      // Assert
      expect(result).toEqual({
        check: {
          decision: { kind: 'queue', staff: aStaffMember() },
          ofType: 1,
          ofTypeWorking: 0,
          peopleWorking: 1,
          limit: 1,
        },
        agentType: anAgentType(),
      });
    });

    it.each([
      ['a missing floor', 'nope', DEVELOPERS, {}, new FloorNotFoundFailure('nope')],
      [
        'a missing agent type',
        'floor-1',
        TESTERS,
        {},
        new AgentTypeNotFoundFailure('automation-qa'),
      ],
      [
        'a person not on the floor',
        'floor-1',
        { kind: 'person' as const, staffId: 'nope' },
        {},
        new StaffNotFoundFailure('nope'),
      ],
      [
        'a person whose type is gone',
        'floor-1',
        RITA,
        { agentTypes: [] },
        new AgentTypeNotFoundFailure('software-engineer'),
      ],
      [
        'nobody of the type with hiring off',
        'floor-1',
        DEVELOPERS,
        { staff: [], settings: { autoHire: false } },
        new NoAssigneeFailure('software-engineer', 'Software Engineer'),
      ],
    ])('refuses %s', async (_, floorId, target, options, expected) => {
      // Arrange
      const office = await loaded(options);

      // Act
      const [, failure] = await office.staffing.check(floorId, target);

      // Assert
      expect(failure).toEqual(expected);
    });

    it.each([
      ['floors', 'get'],
      ['staff', 'list'],
      ['agentTypes', 'get'],
    ] as const)('reports a storage failure from %s.%s', async (repository, operation) => {
      // Arrange
      const office = await loaded();
      office[repository].failOn(operation, STORAGE);

      // Act
      const [, failure] = await office.staffing.check('floor-1', DEVELOPERS);

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  describe('assign', () => {
    it('gives the task to a person, or queues it for them at the limit', async () => {
      // Arrange
      const office = await loaded();
      const atLimit = await loaded({
        tasks: [aTask({ staffId: 'x', status: 'working' })],
        settings: { maxWorking: 1 },
      });

      // Act
      const [now] = await office.staffing.assign('floor-1', RITA);
      const [later] = await atLimit.staffing.assign('floor-1', RITA);

      // Assert
      expect([now?.assignment, later?.assignment]).toEqual([
        { kind: 'assigned', staff: aStaffMember() },
        { kind: 'queued', staff: aStaffMember() },
      ]);
    });

    it('queues a task for the first free one of its type at the limit', async () => {
      // Arrange
      const office = await loaded({
        tasks: [aTask({ status: 'working' })],
        settings: { maxWorking: 1 },
      });

      // Act
      const [staffed] = await office.staffing.assign('floor-1', DEVELOPERS);

      // Assert
      expect(staffed).toEqual({ assignment: { kind: 'queued' }, agentType: anAgentType() });
    });

    it('hires into the department of the type without asking which fits', async () => {
      // Arrange
      const office = await loaded({ tasks: [aTask({ status: 'idle' })] });

      // Act
      const [staffed] = await office.staffing.assign('floor-1', DEVELOPERS, { hireName: 'Zeno' });

      // Assert
      expect({ staffed, questions: office.oracleRuntime.sessions.length }).toEqual({
        staffed: {
          assignment: {
            kind: 'hired',
            staff: expect.objectContaining({ name: 'Zeno', departmentId: 'dep-1' }),
          },
          agentType: anAgentType(),
        },
        questions: 0,
      });
    });

    it('asks which department fits a type that has none, and seats the hire there', async () => {
      // Arrange
      const office = await loaded({
        agentTypes: [anAgentType(), tester],
        floors: [aFloor({ departments: [engineering, docs] })],
      });

      // Act
      const assigning = office.staffing.assign('floor-1', TESTERS, { hireName: 'Zeno' });
      await answerOracle(office, '1');
      const [staffed] = await assigning;

      // Assert
      expect({
        question: office.oracleRuntime.sessions[0]?.prompts[0],
        folder: office.oracleRuntime.requests[0]?.cwd,
        departmentId: staffed?.assignment.staff?.departmentId,
      }).toEqual({
        question: expect.stringContaining('1. Engineering — Builds things\n2. Docs\n\n'),
        folder: '/work/orders-api',
        departmentId: 'dep-1',
      });
    });

    it('leaves a hidden type out of what a department does, when asking which department fits', async () => {
      // Arrange
      const office = await loaded({
        agentTypes: [
          anAgentType(),
          tester,
          anAgentType({
            id: 'floor-director',
            description: 'Directs the whole floor',
            hidden: true,
          }),
        ],
        floors: [aFloor({ departments: [engineering, docs] })],
        staff: [
          aStaffMember({ id: 'director', agentTypeId: 'floor-director', departmentId: 'docs' }),
        ],
      });

      // Act
      const assigning = office.staffing.assign('floor-1', TESTERS, { hireName: 'Zeno' });
      await answerOracle(office, '1');
      await assigning;

      // Assert
      expect(office.oracleRuntime.sessions[0]?.prompts[0]).not.toContain('Directs the whole floor');
    });

    it('opens a department for the type when none fits, or the office cannot tell', async () => {
      // Arrange
      const options = {
        agentTypes: [anAgentType(), tester],
        floors: [aFloor({ departments: [docs] })],
      };
      const declined = await loaded(options);
      const unanswered = await loaded(options);

      // Act
      const assigning = declined.staffing.assign('floor-1', TESTERS);
      await answerOracle(declined, '0');
      const [ownDepartment] = await assigning;
      const failing = unanswered.staffing.assign('floor-1', TESTERS);
      await flush();
      unanswered.oracleRuntime.lastSession.failTurn('offline');
      const [cannotTell] = await failing;

      // Assert
      expect([ownDepartment, cannotTell].map((s) => s?.assignment.kind)).toEqual([
        'hired',
        'hired',
      ]);
      expect(declined.floors.find('floor-1')?.departments.map((d) => d.name)).toEqual([
        'Docs',
        'Quality',
      ]);
    });

    it('hires into the department its last person of the type left', async () => {
      // Arrange
      const quality = { id: 'dep-2', name: 'Quality', color: 'teal' as const };
      const office = await loaded({
        agentTypes: [anAgentType(), tester],
        floors: [aFloor({ departments: [engineering, quality] })],
        staff: [
          aStaffMember(),
          aStaffMember({ id: 'staff-2', agentTypeId: 'automation-qa', departmentId: 'dep-2' }),
        ],
      });
      await office.staffService.fire('staff-1');
      await office.staffService.fire('staff-2');

      // Act
      const [developer] = await office.staffing.assign('floor-1', DEVELOPERS);
      const [testerHire] = await office.staffing.assign('floor-1', TESTERS);

      // Assert
      expect({
        joined: [developer, testerHire].map((s) => s?.assignment.staff?.departmentId),
        departments: office.floors.find('floor-1')?.departments.map((d) => d.id),
        questions: office.oracleRuntime.sessions.length,
      }).toEqual({ joined: ['dep-1', 'dep-2'], departments: ['dep-1', 'dep-2'], questions: 0 });
    });

    it('gives a new task to nobody who is leaving the floor', async () => {
      // Arrange
      const office = await loaded();
      vi.spyOn(office.staffService, 'isLeaving').mockImplementation((id) => id === 'staff-1');

      // Act
      const [staffed] = await office.staffing.assign('floor-1', DEVELOPERS);

      // Assert
      expect([staffed?.assignment.kind, staffed?.assignment.staff?.id]).toEqual([
        'hired',
        'hire-1',
      ]);
    });

    it('asks nothing when hiring is off or the floor has no departments yet', async () => {
      // Arrange
      const off = await loaded({
        agentTypes: [anAgentType(), tester],
        staff: [aStaffMember({ agentTypeId: 'automation-qa' })],
        settings: { autoHire: false },
      });
      const empty = await loaded({
        agentTypes: [anAgentType(), tester],
        floors: [aFloor({ departments: [] })],
        staff: [],
      });

      // Act
      const [leastBusy] = await off.staffing.assign('floor-1', TESTERS);
      const [hired] = await empty.staffing.assign('floor-1', TESTERS);

      // Assert
      expect({
        kinds: [leastBusy?.assignment.kind, hired?.assignment.kind],
        questions: off.oracleRuntime.sessions.length + empty.oracleRuntime.sessions.length,
        departments: empty.floors.find('floor-1')?.departments.map((d) => d.name),
      }).toEqual({ kinds: ['assigned', 'hired'], questions: 0, departments: ['Quality'] });
    });

    it('still asks which department fits when the agent types cannot be read', async () => {
      // Arrange
      const office = await loaded({ agentTypes: [anAgentType(), tester] });
      office.agentTypes.failOn('list', STORAGE);

      // Act
      void office.staffing.assign('floor-1', TESTERS);
      await flush();

      // Assert
      expect(office.oracleRuntime.lastSession.prompts[0]).toContain('1. Engineering\n\n');
    });

    it('hires nobody once the start is cancelled', async () => {
      // Arrange
      const office = await loaded({ agentTypes: [anAgentType(), tester] });
      const cancel = new AbortController();
      const assigning = office.staffing.assign('floor-1', TESTERS, { signal: cancel.signal });
      await flush();

      // Act
      cancel.abort();
      const [, failure] = await assigning;

      // Assert
      expect({ failure, staff: office.staff.all().length }).toEqual({
        failure: new TaskStartCancelledFailure(''),
        staff: 1,
      });
    });

    it('reports a failed hire', async () => {
      // Arrange
      const office = await loaded({ tasks: [aTask({ status: 'idle' })] });
      office.staff.failOn('save', STORAGE);

      // Act
      const [, failure] = await office.staffing.assign('floor-1', DEVELOPERS);

      // Assert
      expect(failure).toEqual(STORAGE);
    });

    it.each([
      ['a missing floor', 'nope', DEVELOPERS, new FloorNotFoundFailure('nope')],
      [
        'a missing person',
        'floor-1',
        { kind: 'person' as const, staffId: 'nope' },
        new StaffNotFoundFailure('nope'),
      ],
      ['a missing agent type', 'floor-1', TESTERS, new AgentTypeNotFoundFailure('automation-qa')],
    ])('refuses %s', async (_, floorId, target, expected) => {
      // Arrange
      const office = await loaded();

      // Act
      const [, failure] = await office.staffing.assign(floorId, target);

      // Assert
      expect(failure).toEqual(expected);
    });

    it("follows the floor's own hiring over the office's", async () => {
      // Arrange
      const office = await loaded({
        staff: [],
        floors: [aFloor({ staffing: { autoHire: false } })],
      });

      // Act
      const [, failure] = await office.staffing.assign('floor-1', DEVELOPERS);

      // Assert
      expect(failure).toEqual(new NoAssigneeFailure('software-engineer', 'Software Engineer'));
    });

    it('treats the hidden floor director type as unknown, for a check or an assignment', async () => {
      // Arrange
      const office = await loaded({
        agentTypes: [anAgentType(), anAgentType({ id: 'floor-director', hidden: true })],
      });
      const director = { kind: 'agentType' as const, agentTypeId: 'floor-director' };

      // Act
      const [, checked] = await office.staffing.check('floor-1', director);
      const [, assigned] = await office.staffing.assign('floor-1', director);

      // Assert
      expect([checked, assigned]).toEqual([
        new AgentTypeNotFoundFailure('floor-director'),
        new AgentTypeNotFoundFailure('floor-director'),
      ]);
    });

    it('refuses a type nobody does when hiring is off', async () => {
      // Arrange
      const office = await loaded({ staff: [], settings: { autoHire: false } });

      // Act
      const [, failure] = await office.staffing.assign('floor-1', DEVELOPERS);

      // Assert
      expect(failure).toEqual(new NoAssigneeFailure('software-engineer', 'Software Engineer'));
    });
  });

  describe('staffWaiting', () => {
    it('gives a waiting task a person', async () => {
      // Arrange
      const office = await loaded({ tasks: [aTask({ staffId: undefined })] });

      // Act
      const staffed = await office.staffing.staffWaiting(office.journal.get('task-1')!);

      // Assert
      expect({ staffed, staffId: office.journal.get('task-1')?.staffId }).toEqual({
        staffed: true,
        staffId: 'staff-1',
      });
    });

    it('tells of a hire made for a waiting task, and not of someone free taking it', async () => {
      // Arrange
      const hiring = await loaded({ staff: [], tasks: [aTask({ staffId: undefined })] });
      const free = await loaded({ tasks: [aTask({ staffId: undefined })] });

      // Act
      await hiring.staffing.staffWaiting(hiring.journal.get('task-1')!);
      await free.staffing.staffWaiting(free.journal.get('task-1')!);

      // Assert
      expect({ hiring: hiring.events.notices, free: free.events.notices }).toEqual({
        hiring: [
          expect.objectContaining({
            kind: 'taskOutcome',
            taskId: 'task-1',
            outcome: 'hired',
            staffId: 'hire-1',
          }),
        ],
        free: [],
      });
    });

    it('gives nobody when staffing fails, the task left the queue or has someone already', async () => {
      // Arrange
      const noOne = await loaded({
        staff: [],
        settings: { autoHire: false },
        tasks: [aTask({ staffId: undefined })],
      });
      const left = await loaded({ tasks: [aTask({ staffId: undefined, status: 'closed' })] });
      const taken = await loaded({ tasks: [aTask({ staffId: 'someone' })] });

      // Act
      const results = await Promise.all(
        [noOne, left, taken].map((office) =>
          office.staffing.staffWaiting(office.journal.get('task-1')!),
        ),
      );

      // Assert
      expect({
        results,
        reserved: [left, taken].map((office) => office.reservations.isReserved('staff-1')),
      }).toEqual({ results: [false, false, false], reserved: [false, false] });
    });

    it('lets go of the person once the waiting task is theirs', async () => {
      // Arrange
      const office = await loaded({ tasks: [aTask({ staffId: undefined })] });

      // Act
      const staffed = await office.staffing.staffWaiting(office.journal.get('task-1')!);

      // Assert
      expect({ staffed, reserved: office.reservations.isReserved('staff-1') }).toEqual({
        staffed: true,
        reserved: false,
      });
    });
  });

  describe('someone who leaves while a task picks them', () => {
    /** Rita leaves the floor while staffing awaits, after it read who is on the floor. */
    function ritaLeavesWhileItLooks(office: Awaited<ReturnType<typeof loaded>>) {
      const get = office.agentTypes.get.bind(office.agentTypes);
      vi.spyOn(office.agentTypes, 'get').mockImplementationOnce(async (id) => {
        await office.staff.remove('staff-1');
        return get(id);
      });
    }

    it('reserves whoever it picks until they are released', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const [staffed] = await office.staffing.assign('floor-1', DEVELOPERS);
      const held = office.reservations.isReserved('staff-1');
      office.staffing.release(staffed!);

      // Assert
      expect({ held, after: office.reservations.isReserved('staff-1') }).toEqual({
        held: true,
        after: false,
      });
    });

    it('picks again for a type when the person it picked left before it held them', async () => {
      // Arrange
      const office = await loaded();
      ritaLeavesWhileItLooks(office);

      // Act
      const [staffed] = await office.staffing.assign('floor-1', DEVELOPERS);

      // Assert
      expect({
        assignment: [staffed?.assignment.kind, staffed?.assignment.staff?.id],
        onFloor: office.staff.all().map((member) => member.id),
        reserved: ['staff-1', 'hire-1'].map((id) => office.reservations.isReserved(id)),
      }).toEqual({
        assignment: ['hired', 'hire-1'],
        onFloor: ['hire-1'],
        reserved: [false, true],
      });
    });

    it('refuses a task by name when the person left before it held them', async () => {
      // Arrange
      const office = await loaded();
      const get = office.staff.get.bind(office.staff);
      vi.spyOn(office.staff, 'get').mockImplementationOnce(async (id) => {
        await office.staff.remove('staff-1');
        return get(id);
      });

      // Act
      const [, failure] = await office.staffing.assign('floor-1', RITA);

      // Assert
      expect({ failure, reserved: office.reservations.isReserved('staff-1') }).toEqual({
        failure: new StaffNotFoundFailure('staff-1'),
        reserved: false,
      });
    });

    it.each([
      ['a check', 'check'],
      ['an assignment', 'assign'],
    ] as const)('refuses %s by name for someone on their way out', async (_, operation) => {
      // Arrange
      const office = await loaded();
      vi.spyOn(office.staffService, 'isLeaving').mockImplementation((id) => id === 'staff-1');

      // Act
      const [, failure] = await office.staffing[operation]('floor-1', RITA);

      // Assert
      expect(failure).toEqual(new StaffNotFoundFailure('staff-1'));
    });

    it('refuses a task by name for someone who began to leave after it picked them', async () => {
      // Arrange
      const office = await loaded();
      vi.spyOn(office.staffService, 'isLeaving').mockReturnValueOnce(false).mockReturnValue(true);

      // Act
      const [, failure] = await office.staffing.assign('floor-1', RITA);

      // Assert
      expect({ failure, reserved: office.reservations.isReserved('staff-1') }).toEqual({
        failure: new StaffNotFoundFailure('staff-1'),
        reserved: false,
      });
    });

    it('gives up after picking twice someone who has gone', async () => {
      // Arrange
      const office = await loaded({ settings: { autoHire: false } });
      vi.spyOn(office.staff, 'get').mockResolvedValue([undefined, undefined]);

      // Act
      const [, failure] = await office.staffing.assign('floor-1', DEVELOPERS);

      // Assert
      expect({ failure, reserved: office.reservations.isReserved('staff-1') }).toEqual({
        failure: new StaffNotFoundFailure('staff-1'),
        reserved: false,
      });
    });

    it('reports a storage failure reading the person it picked, and lets go of them', async () => {
      // Arrange
      const office = await loaded();
      office.staff.failOn('get', STORAGE);

      // Act
      const [, failure] = await office.staffing.assign('floor-1', DEVELOPERS);

      // Assert
      expect({ failure, reserved: office.reservations.isReserved('staff-1') }).toEqual({
        failure: STORAGE,
        reserved: false,
      });
    });
  });
});
