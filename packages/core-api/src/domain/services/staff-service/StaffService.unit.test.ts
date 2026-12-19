import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { flush, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { DepartmentNameTakenFailure } from '../../models/DepartmentNameTakenFailure';
import { DepartmentNotFoundFailure } from '../../models/DepartmentNotFoundFailure';
import { DirectorStaysFailure } from '../../models/DirectorStaysFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { HiddenAgentTypeFailure } from '../../models/HiddenAgentTypeFailure';
import { InvalidStaffFailure } from '../../models/InvalidStaffFailure';
import { StaffNotFoundFailure } from '../../models/StaffNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';

const models = new TestModels();

const STORAGE = new StorageFailure('disk full');
const HIRE = { floorId: 'floor-1', departmentId: 'dep-1', agentTypeId: 'software-engineer' };

describe('StaffService', () => {
  describe('happy path', () => {
    it('hires a person with the name in turn, drawn as the person they are named after, and moves the turn on', async () => {
      const office = testOffice({ staff: [] });

      const [member] = await office.staffService.hire(HIRE);

      expect(office.nameTurns.next).toBe(1);
      expect(member).toEqual({
        id: 'hire-1',
        floorId: 'floor-1',
        departmentId: 'dep-1',
        agentTypeId: 'software-engineer',
        name: 'Ada Lovelace',
        look: models.hireNames.lookOfName('Ada Lovelace'),
        notes: '',
        hiredAt: TEST_NOW,
        autoHired: false,
      });
      expect(office.staff.find('hire-1')).toEqual(member);
      expect(office.events.notices).toEqual([
        expect.objectContaining({
          kind: 'hired',
          staffId: 'hire-1',
          name: member!.name,
          agentTypeId: 'software-engineer',
          read: false,
        }),
      ]);
    });

    it('hires with the chosen name and model', async () => {
      const office = testOffice();

      const [member] = await office.staffService.hire({ ...HIRE, name: 'Zé', modelId: 'opus' });

      expect(member).toEqual(expect.objectContaining({ name: 'Zé', modelId: 'opus' }));
    });

    it("gives a hire their agent type's default model unless one is chosen", async () => {
      // Arrange
      const office = testOffice({ agentTypes: [anAgentType({ model: 'tier:pro' })] });

      // Act
      const [typeDefault] = await office.staffService.hire(HIRE);
      const [chosen] = await office.staffService.hire({ ...HIRE, modelId: 'sonnet' });

      // Assert
      expect({ typeDefault: typeDefault?.modelId, chosen: chosen?.modelId }).toEqual({
        typeDefault: 'tier:pro',
        chosen: 'sonnet',
      });
    });

    it("gives a hire their agent type's default effort unless one is chosen", async () => {
      // Arrange
      const office = testOffice({ agentTypes: [anAgentType({ effort: 'high' })] });

      // Act
      const [typeDefault] = await office.staffService.hire(HIRE);
      const [chosen] = await office.staffService.hire({ ...HIRE, effort: 'low' });

      // Assert
      expect({ typeDefault: typeDefault?.effort, chosen: chosen?.effort }).toEqual({
        typeDefault: 'high',
        chosen: 'low',
      });
    });

    it('skips names already taken on the floor', async () => {
      // Arrange
      const office = testOffice({ staff: [aStaffMember({ name: 'Ada Lovelace' })] });

      // Act
      const [member] = await office.staffService.hire(HIRE);

      // Assert
      expect({ name: member!.name, turn: office.nameTurns.next }).toEqual({
        name: 'Alan Turing',
        turn: 2,
      });
    });

    it('gives a chosen name not on the list the look of the hire’s id and leaves the turn', async () => {
      // Arrange
      const office = testOffice({ staff: [] });
      office.nameTurns.next = 4;

      // Act
      const [member] = await office.staffService.hire({ ...HIRE, name: 'Rita' });

      // Assert
      expect({ look: member!.look, turn: office.nameTurns.next }).toEqual({
        look: models.looks.lookFromSeed('hire-1'),
        turn: 4,
      });
    });

    it('hires for a task into an existing department', async () => {
      // Arrange
      const office = testOffice({ staff: [] });
      const department = { kind: 'existing' as const, department: aFloor().departments[0]! };

      // Act
      const [member] = await office.staffService.hireForTask({
        floorId: 'floor-1',
        agentTypeId: 'software-engineer',
        name: 'Zeno',
        department,
      });

      // Assert
      expect({ member, notices: office.events.notices }).toEqual({
        member: expect.objectContaining({ name: 'Zeno', departmentId: 'dep-1', autoHired: true }),
        notices: [],
      });
    });

    it('hires for a task into a new department made for the agent type', async () => {
      // Arrange
      const office = testOffice({ staff: [], floors: [aFloor({ departments: [] })] });

      // Act
      const [member] = await office.staffService.hireForTask({
        floorId: 'floor-1',
        agentTypeId: 'software-engineer',
        name: 'Zeno',
        department: { kind: 'new', name: 'Engineering' },
      });

      // Assert
      expect({ member, departments: office.floors.find('floor-1')?.departments }).toEqual({
        member: expect.objectContaining({
          name: 'Zeno',
          departmentId: 'department-1',
          autoHired: true,
        }),
        departments: [
          {
            id: 'department-1',
            name: 'Engineering',
            color: expect.any(String),
            defaultAgentTypeId: 'software-engineer',
          },
        ],
      });
    });

    it('lists and updates people', async () => {
      const office = testOffice();

      const [updated] = await office.staffService.update('staff-1', {
        notes: 'Prefers small commits',
      });
      const [everyone] = await office.staffService.list();

      expect(updated!.notes).toBe('Prefers small commits');
      expect(everyone).toEqual([updated]);
    });

    it('opens their sessions afresh when their agent type, model or effort changes, and not for other changes', async () => {
      const office = testOffice();
      const recycle = vi.spyOn(office.runner, 'recycle');

      await office.staffService.update('staff-1', { notes: 'Prefers small commits' });
      await office.staffService.update('staff-1', { modelId: 'pro' });
      await office.staffService.update('staff-1', { effort: 'high' });

      expect(recycle.mock.calls).toEqual([['staff-1'], ['staff-1']]);
    });

    it('fires a person after closing their open tasks', async () => {
      const office = testOffice({
        tasks: [aTask({ status: 'stopped' }), aTask({ id: 'task-2', status: 'closed' })],
      });
      await office.journal.load();

      const [, failure] = await office.staffService.fire('staff-1');

      expect(failure).toBeUndefined();
      expect(office.journal.get('task-1')!.status).toBe('closed');
      expect(office.staff.find('staff-1')).toBeUndefined();
      expect(office.events.notices).toEqual([
        expect.objectContaining({
          kind: 'released',
          name: 'Rita',
          agentTypeId: 'software-engineer',
        }),
      ]);
    });
  });

  describe('hiring a director', () => {
    it('hires a person of the hidden floor director type', async () => {
      // Arrange
      const office = testOffice({
        staff: [],
        agentTypes: [anAgentType({ id: 'floor-director', hidden: true })],
      });

      // Act
      const [member] = await office.staffService.hireDirector({
        floorId: 'floor-1',
        departmentId: 'dep-1',
        name: 'Zé',
      });

      // Assert
      expect(member).toEqual(
        expect.objectContaining({ agentTypeId: 'floor-director', name: 'Zé', autoHired: false }),
      );
    });
  });

  describe('the floor’s lead leaving', () => {
    const LED = aFloor({ lead: { staffId: 'staff-1', since: TEST_NOW } });

    it('leaves the head desk empty when the lead is fired, and a desk led by someone else as it is', async () => {
      // Arrange
      const office = testOffice({
        floors: [LED, aFloor({ id: 'floor-2', lead: { staffId: 'staff-2', since: TEST_NOW } })],
        staff: [
          aStaffMember(),
          aStaffMember({ id: 'staff-2', floorId: 'floor-2' }),
          aStaffMember({ id: 'staff-3' }),
          aStaffMember({ id: 'staff-4', floorId: 'gone' }),
        ],
      });
      await office.journal.load();

      // Act
      await office.staffService.fire('staff-1');
      await office.staffService.fire('staff-3');
      await office.staffService.fire('staff-4');

      // Assert
      expect({
        first: office.floors.find('floor-1')?.lead,
        second: office.floors.find('floor-2')?.lead,
        left: office.staff.all().map((member) => member.id),
      }).toEqual({
        first: undefined,
        second: { staffId: 'staff-2', since: TEST_NOW },
        left: ['staff-2'],
      });
    });

    it.each(['get', 'save'] as const)(
      'says when the floor cannot be read or kept (%s)',
      async (operation) => {
        // Arrange
        const office = testOffice({
          floors: [LED],
          staff: [aStaffMember(), aStaffMember({ id: 'staff-2' })],
        });
        await office.journal.load();
        office.floors.failOn(operation, new StorageFailure('disk'));

        // Act
        const [, failure] = await office.staffService.fire('staff-1');

        // Assert
        expect(failure).toEqual(new StorageFailure('disk'));
      },
    );
  });

  describe('the floor director staying', () => {
    const LED = aFloor({ lead: { staffId: 'staff-1', since: TEST_NOW } });

    it('keeps the director in their office and of their type, and lets other changes through', async () => {
      // Arrange
      const office = testOffice({
        floors: [LED],
        staff: [aStaffMember(), aStaffMember({ id: 'staff-2', name: 'Ana' })],
        agentTypes: [anAgentType(), anAgentType({ id: 'reviewer' })],
      });

      // Act
      const results = [
        await office.staffService.update('staff-1', { departmentId: 'dep-2' }),
        await office.staffService.update('staff-1', { agentTypeId: 'reviewer' }),
        await office.staffService.update('staff-1', {
          departmentId: 'dep-1',
          agentTypeId: 'software-engineer',
          name: 'Zé',
        }),
        await office.staffService.update('staff-2', { agentTypeId: 'reviewer' }),
      ];

      // Assert
      expect(results.map(([member, failure]) => failure ?? member?.name)).toEqual([
        new DirectorStaysFailure('staff-1'),
        new DirectorStaysFailure('staff-1'),
        'Zé',
        'Ana',
      ]);
    });

    it('never fires the director with the lounge', async () => {
      // Arrange
      const office = testOffice({ floors: [LED], staff: [aStaffMember()] });
      await office.journal.load();

      // Act
      const [result] = await office.staffService.fireLounge('floor-1', ['staff-1']);

      // Assert
      expect({ result, left: office.staff.all().map((m) => m.id) }).toEqual({
        result: { fired: [], kept: ['staff-1'] },
        left: ['staff-1'],
      });
    });

    it('says when it cannot read the floor', async () => {
      // Arrange
      const office = testOffice({ floors: [LED], staff: [aStaffMember()] });
      office.floors.failOn('get', STORAGE);

      // Act
      const [, updateFailure] = await office.staffService.update('staff-1', {
        departmentId: 'dep-2',
      });
      const [, loungeFailure] = await office.staffService.fireLounge('floor-1', ['staff-1']);

      // Assert
      expect([updateFailure, loungeFailure]).toEqual([STORAGE, STORAGE]);
    });
  });

  describe('leaving', () => {
    const DEPARTMENTS = [
      {
        id: 'dep-1',
        name: 'Engineering',
        color: 'violet' as const,
        defaultAgentTypeId: 'software-engineer',
      },
      { id: 'dep-2', name: 'Quality', color: 'teal' as const },
    ];

    it('fires someone mid-turn: their running task closes first', async () => {
      // Arrange
      const office = testOffice({ tasks: [aTask()] });
      await office.journal.load();
      void office.runner.start('task-1', { kind: 'first' });
      await flush();

      // Act
      const [, failure] = await office.staffService.fire('staff-1');
      await flush();

      // Assert
      expect({
        failure,
        task: office.journal.get('task-1')?.status,
        cancelled: office.runtime.lastSession.cancelled,
        person: office.staff.find('staff-1'),
      }).toEqual({ failure: undefined, task: 'closed', cancelled: 1, person: undefined });
    });

    it('removes a department with its last person, and keeps one that still has people', async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor({ departments: DEPARTMENTS })],
        staff: [
          aStaffMember(),
          aStaffMember({ id: 'staff-2', name: 'Ana', departmentId: 'dep-1' }),
          aStaffMember({ id: 'staff-3', name: 'Rui', departmentId: 'dep-2' }),
        ],
      });

      // Act
      await office.staffService.fire('staff-1');
      await office.staffService.fire('staff-3');

      // Assert
      expect(office.floors.find('floor-1')?.departments.map((d) => d.id)).toEqual(['dep-1']);
    });

    it('removes the department a person moved out of when they were its last', async () => {
      // Arrange
      const office = testOffice({ floors: [aFloor({ departments: DEPARTMENTS })] });

      // Act
      const [moved] = await office.staffService.update('staff-1', { departmentId: 'dep-2' });

      // Assert
      expect({
        moved: moved?.departmentId,
        departments: office.floors.find('floor-1')?.departments.map((d) => d.id),
      }).toEqual({
        moved: 'dep-2',
        departments: ['dep-2'],
      });
    });

    it('lets a person go when their floor or department is gone already', async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor({ departments: [] })],
        staff: [aStaffMember(), aStaffMember({ id: 'staff-2', floorId: 'gone' })],
      });

      // Act
      const [, noDepartment] = await office.staffService.fire('staff-1');
      const [, noFloor] = await office.staffService.fire('staff-2');

      // Assert
      expect({ noDepartment, noFloor, left: office.staff.all() }).toEqual({
        noDepartment: undefined,
        noFloor: undefined,
        left: [],
      });
    });

    it('fires the lounge as the user saw it: anyone who got work, helps on an open task or left the floor stays', async () => {
      // Arrange
      const office = testOffice({
        staff: [
          aStaffMember(),
          aStaffMember({ id: 'staff-2', name: 'Ana' }),
          aStaffMember({ id: 'staff-3', name: 'Rui', floorId: 'floor-2' }),
          aStaffMember({ id: 'staff-4', name: 'Eva' }),
          aStaffMember({ id: 'staff-5', name: 'Zé' }),
        ],
        tasks: [
          aTask({ staffId: 'staff-2', status: 'idle' }),
          aTask({ id: 'task-4', staffId: 'staff-4', status: 'stopped' }),
          aTask({ id: 'task-5', staffId: 'staff-2', status: 'idle' }),
          aTask({ id: 'task-6', staffId: 'staff-5', status: 'closed', parentTaskId: 'task-5' }),
        ],
      });
      await office.journal.load();

      // Act
      const [result] = await office.staffService.fireLounge('floor-1', [
        'staff-1',
        'staff-2',
        'staff-3',
        'staff-4',
        'staff-5',
        'staff-1',
        'nope',
      ]);

      // Assert
      expect({
        result,
        left: office.staff.all().map((m) => m.id),
        stopped: office.journal.get('task-4')?.status,
      }).toEqual({
        result: { fired: ['staff-1', 'staff-4'], kept: ['staff-2', 'staff-3', 'staff-5', 'nope'] },
        left: ['staff-2', 'staff-3', 'staff-5'],
        stopped: 'closed',
      });
    });

    it.each([
      ['list', 'list'],
      ['remove', 'remove'],
    ] as const)(
      'reports a storage failure from staff.%s when firing the lounge',
      async (_, operation) => {
        // Arrange
        const office = testOffice();
        office.staff.failOn(operation, STORAGE);

        // Act
        const [, failure] = await office.staffService.fireLounge('floor-1', ['staff-1']);

        // Assert
        expect(failure).toEqual(STORAGE);
      },
    );

    it('releases people without work for longer than their floor allows, and tells how long', async () => {
      // Arrange
      const office = testOffice({
        floors: [
          aFloor({ departments: DEPARTMENTS }),
          aFloor({ id: 'floor-2', staffing: { release: false } }),
          aFloor({ id: 'floor-3', staffing: { releaseAfterHours: 100 } }),
        ],
        staff: [
          aStaffMember({ hiredAt: '2026-12-08T10:00:00.000Z' }),
          aStaffMember({ id: 'held', hiredAt: '2026-12-01T10:00:00.000Z', departmentId: 'dep-2' }),
          aStaffMember({ id: 'off', floorId: 'floor-2', hiredAt: '2026-12-01T10:00:00.000Z' }),
          aStaffMember({ id: 'patient', floorId: 'floor-3', hiredAt: '2026-12-08T10:00:00.000Z' }),
          aStaffMember({ id: 'fresh', hiredAt: '2026-12-10T10:00:00.000Z', departmentId: 'dep-2' }),
          aStaffMember({ id: 'lost', floorId: 'gone', hiredAt: '2026-12-01T10:00:00.000Z' }),
        ],
        tasks: [aTask({ staffId: 'held', status: 'stopped' })],
      });
      await office.journal.load();

      // Act
      const [released] = await office.staffService.releaseIdle();

      // Assert
      expect({ released, notices: office.events.notices }).toEqual({
        released: ['staff-1'],
        notices: [
          expect.objectContaining({ kind: 'released', name: 'Rita', withoutWorkHours: 72 }),
        ],
      });
    });

    it('keeps the floor’s lead at the head desk without work', async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor({ lead: { staffId: 'staff-1', since: TEST_NOW } })],
        staff: [aStaffMember({ hiredAt: '2026-12-01T10:00:00.000Z' })],
      });
      await office.journal.load();

      // Act
      const [released] = await office.staffService.releaseIdle();

      // Assert
      expect(released).toEqual([]);
    });

    it('counts the time without work from the close of their last task', async () => {
      // Arrange
      const office = testOffice({
        staff: [aStaffMember({ hiredAt: '2026-12-01T10:00:00.000Z' })],
        tasks: [
          aTask({ status: 'closed', closedAt: '2026-12-10T10:00:00.000Z' }),
          aTask({ id: 'task-2', status: 'closed', updatedAt: '2026-12-02T10:00:00.000Z' }),
        ],
      });
      await office.journal.load();

      // Act
      const [released] = await office.staffService.releaseIdle();

      // Assert
      expect(released).toEqual([]);
    });

    it('keeps someone while queued work on their floor fits what they know', async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor({ departments: DEPARTMENTS }), aFloor({ id: 'floor-2' })],
        staff: [aStaffMember({ hiredAt: '2026-12-01T10:00:00.000Z' })],
        tasks: [
          aTask({ id: 'fits', staffId: undefined, status: 'queued' }),
          aTask({
            id: 'other-type',
            staffId: undefined,
            status: 'queued',
            agentTypeId: 'reviewer',
          }),
          aTask({ id: 'other-floor', staffId: undefined, status: 'queued', floorId: 'floor-2' }),
          aTask({ id: 'theirs', staffId: 'someone-else', status: 'queued' }),
          aTask({ id: 'started', staffId: undefined, status: 'closed' }),
        ],
      });
      await office.journal.load();

      // Act
      const [kept] = await office.staffService.releaseIdle();
      office.journal.save({ ...office.journal.get('fits')!, status: 'closed' });
      const [released] = await office.staffService.releaseIdle();

      // Assert
      expect({ kept, released }).toEqual({ kept: [], released: ['staff-1'] });
    });

    it.each([
      ['floors', 'list'],
      ['staff', 'list'],
      ['staff', 'remove'],
    ] as const)(
      'reports a storage failure from %s.%s when releasing',
      async (repository, operation) => {
        // Arrange
        const office = testOffice({
          staff: [aStaffMember({ hiredAt: '2026-12-01T10:00:00.000Z' })],
        });
        office[repository].failOn(operation, STORAGE);

        // Act
        const [, failure] = await office.staffService.releaseIdle();

        // Assert
        expect(failure).toEqual(STORAGE);
      },
    );

    it('reports a storage failure when the department a person left cannot be checked', async () => {
      // Arrange
      const office = testOffice({ floors: [aFloor({ departments: DEPARTMENTS })] });
      office.staff.failOn('list', STORAGE);

      // Act
      const [, failure] = await office.staffService.update('staff-1', { departmentId: 'dep-2' });

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  describe('error handling', () => {
    it('refuses to hire, or move someone to, a hidden type', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [anAgentType(), anAgentType({ id: 'floor-director', hidden: true })],
      });

      // Act
      const [, hired] = await office.staffService.hire({ ...HIRE, agentTypeId: 'floor-director' });
      const [, updated] = await office.staffService.update('staff-1', {
        agentTypeId: 'floor-director',
      });

      // Assert
      expect([hired, updated, office.staff.all().length]).toEqual([
        new HiddenAgentTypeFailure('floor-director'),
        new HiddenAgentTypeFailure('floor-director'),
        1,
      ]);
    });

    it('leaves a move to a type the office does not have to the staff rules', async () => {
      // Arrange
      const office = testOffice();

      // Act
      const [updated, failure] = await office.staffService.update('staff-1', {
        agentTypeId: 'nope',
      });

      // Assert
      expect({ type: updated?.agentTypeId, failure }).toEqual({
        type: 'nope',
        failure: undefined,
      });
    });

    it('accepts the hidden type a person already has, so a director can be edited', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [anAgentType({ id: 'floor-director', hidden: true })],
        staff: [aStaffMember({ agentTypeId: 'floor-director' })],
      });

      // Act
      const [updated, failure] = await office.staffService.update('staff-1', {
        agentTypeId: 'floor-director',
        name: 'Zé',
      });

      // Assert
      expect({ type: updated?.agentTypeId, name: updated?.name, failure }).toEqual({
        type: 'floor-director',
        name: 'Zé',
        failure: undefined,
      });
    });

    it('reports a storage failure when reading the type someone is moved to', async () => {
      // Arrange
      const office = testOffice();
      office.agentTypes.failOn('get', STORAGE);

      // Act
      const [, failure] = await office.staffService.update('staff-1', {
        agentTypeId: 'automation-qa',
      });

      // Assert
      expect(failure).toEqual(STORAGE);
    });

    it.each([
      ['floor', { ...HIRE, floorId: 'nope' }, new FloorNotFoundFailure('nope')],
      ['department', { ...HIRE, departmentId: 'nope' }, new DepartmentNotFoundFailure('nope')],
      ['agent type', { ...HIRE, agentTypeId: 'nope' }, new AgentTypeNotFoundFailure('nope')],
      ['name', { ...HIRE, name: ' ' }, new InvalidStaffFailure('A name has 1 to 30 characters.')],
    ])('refuses to hire with an unknown %s', async (_, input, expected) => {
      const office = testOffice();

      const [, failure] = await office.staffService.hire(input);

      expect(failure).toEqual(expected);
    });

    it.each([
      ['floors', 'get'],
      ['agentTypes', 'get'],
      ['staff', 'list'],
      ['staff', 'save'],
    ] as const)(
      'reports a storage failure from %s.%s when hiring',
      async (repository, operation) => {
        const office = testOffice();
        office[repository].failOn(operation, STORAGE);

        const [, failure] = await office.staffService.hire(HIRE);

        expect(failure).toEqual(STORAGE);
      },
    );

    it('refuses to hire for a task on a missing floor or into a department name already taken', async () => {
      // Arrange
      const office = testOffice();
      const hire = { floorId: 'floor-1', agentTypeId: 'software-engineer', name: 'Zeno' };

      // Act
      const [, missing] = await office.staffService.hireForTask({
        ...hire,
        floorId: 'nope',
        department: { kind: 'new', name: 'Quality' },
      });
      const [, taken] = await office.staffService.hireForTask({
        ...hire,
        department: { kind: 'new', name: 'engineering' },
      });

      // Assert
      expect({ missing, taken }).toEqual({
        missing: new FloorNotFoundFailure('nope'),
        taken: new DepartmentNameTakenFailure('engineering'),
      });
    });

    it.each([
      ['floors', 'get'],
      ['floors', 'save'],
    ] as const)(
      'reports a storage failure from %s.%s when hiring for a task',
      async (repository, operation) => {
        // Arrange
        const office = testOffice();
        office[repository].failOn(operation, STORAGE);

        // Act
        const [, failure] = await office.staffService.hireForTask({
          floorId: 'floor-1',
          agentTypeId: 'software-engineer',
          name: 'Zeno',
          department: { kind: 'new', name: 'Quality' },
        });

        // Assert
        expect(failure).toEqual(STORAGE);
      },
    );

    it('refuses to update an unknown person or with invalid changes', async () => {
      const office = testOffice();

      const [, missing] = await office.staffService.update('nope', {});
      const [, invalid] = await office.staffService.update('staff-1', { name: '' });

      expect(missing).toEqual(new StaffNotFoundFailure('nope'));
      expect(invalid).toEqual(new InvalidStaffFailure('A name has 1 to 30 characters.'));
    });

    it.each(['get', 'save'] as const)(
      'reports a storage failure from staff.%s when updating',
      async (operation) => {
        const office = testOffice();
        office.staff.failOn(operation, STORAGE);

        const [, failure] = await office.staffService.update('staff-1', {});

        expect(failure).toEqual(STORAGE);
      },
    );

    it('refuses to fire an unknown person', async () => {
      // Arrange
      const office = testOffice();

      // Act
      const [, missing] = await office.staffService.fire('nope');

      // Assert
      expect(missing).toEqual(new StaffNotFoundFailure('nope'));
    });

    it('reports a storage failure when the floor cannot be read after the person left', async () => {
      // Arrange
      const office = testOffice();
      const remove = office.staff.remove.bind(office.staff);
      vi.spyOn(office.staff, 'remove').mockImplementation(async (id) => {
        office.floors.failOn('get', STORAGE);
        return remove(id);
      });

      // Act
      const [, failure] = await office.staffService.fire('staff-1');

      // Assert
      expect(failure).toEqual(STORAGE);
    });

    it.each([
      ['staff', 'get'],
      ['staff', 'remove'],
      ['staff', 'list'],
      ['floors', 'get'],
      ['floors', 'save'],
    ] as const)(
      'reports a storage failure from %s.%s when firing',
      async (repository, operation) => {
        const office = testOffice();
        office[repository].failOn(operation, STORAGE);

        const [, failure] = await office.staffService.fire('staff-1');

        expect(failure).toEqual(STORAGE);
      },
    );
  });
});
