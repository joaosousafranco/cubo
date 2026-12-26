import { PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { flush, testOffice } from '../../../../test/TestOffice';
import { DelegationRefusedFailure } from '../../models/DelegationRefusedFailure';
import { InvalidTaskFailure } from '../../models/InvalidTaskFailure';
import type { SpecChange } from '../../models/SpecChange';
import { StorageFailure } from '../../models/StorageFailure';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { HireNamer } from '../hire-namer/HireNamer';
import type { TasksService } from '../tasks-service/TasksService';
import { TeamworkService } from './TeamworkService';

const models = new TestModels();

const STORAGE = new StorageFailure(new Error('disk'));

function teamwork(office: ReturnType<typeof testOffice>) {
  return office.teamwork;
}

async function loaded(options: Parameters<typeof testOffice>[0] = {}) {
  const office = testOffice({
    staff: [
      aStaffMember({ hiredAt: '2026-12-01T00:00:00.000Z' }),
      aStaffMember({
        id: 'staff-2',
        name: 'Bruno',
        agentTypeId: 'automation-qa',
        departmentId: 'gone',
        hiredAt: '2026-12-02T00:00:00.000Z',
      }),
      aStaffMember({ id: 'staff-3', name: 'Carla', hiredAt: '2026-12-03T00:00:00.000Z' }),
      aStaffMember({ id: 'staff-4', name: 'Elsewhere', floorId: 'floor-2' }),
    ],
    agentTypes: [anAgentType()],
    tasks: [
      aTask({ id: 'task-1', staffId: 'staff-1', status: 'working' }),
      aTask({ id: 'task-2', staffId: 'staff-2', status: 'idle' }),
      aTask({ id: 'task-3', staffId: 'staff-2', status: 'closed' }),
    ],
    ...options,
  });
  await office.journal.load();
  return office;
}

const TESTER = anAgentType({ id: 'automation-qa', title: 'Tester', harnessId: 'harness-1' });
const REVIEWER = anAgentType({ id: 'reviewer', title: 'Reviewer' });
const TEAM = [anAgentType(), TESTER, REVIEWER];

/** Rita works on task-1; Bruno, the tester, has an idle task; Carla, a developer, is free. */
function team(options: Parameters<typeof testOffice>[0] = {}) {
  return loaded({ agentTypes: TEAM, ...options });
}

const BRIEF = { agentType: 'automation-qa', brief: 'Test the rounding\n\nIn src/vat.ts' };

function subTasksOf(office: ReturnType<typeof testOffice>, taskId = 'task-1') {
  return office.journal.all().filter((t) => t.parentTaskId === taskId);
}

describe('TeamworkService', () => {
  describe('colleagues', () => {
    it('lists the people on the caller’s floor, with what they are doing', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const [colleagues] = await teamwork(office).colleagues('task-1');

      // Assert
      expect(colleagues).toEqual([
        {
          name: 'Rita',
          agentTypeId: 'software-engineer',
          agentTypeTitle: 'Software Engineer',
          department: 'Engineering',
          isYou: true,
          status: 'working',
          openTasks: 1,
        },
        {
          name: 'Bruno',
          agentTypeId: 'automation-qa',
          agentTypeTitle: 'automation-qa',
          isYou: false,
          status: 'has work',
          openTasks: 1,
        },
        {
          name: 'Carla',
          agentTypeId: 'software-engineer',
          agentTypeTitle: 'Software Engineer',
          department: 'Engineering',
          isYou: false,
          status: 'free',
          openTasks: 0,
        },
      ]);
    });

    it('refuses when the task’s floor was removed', async () => {
      // Arrange
      const office = await loaded({ floors: [] });

      // Act
      const [, failure] = await teamwork(office).colleagues('task-1');

      // Assert
      expect(failure).toEqual(new DelegationRefusedFailure('The floor of this task was removed.'));
    });

    it('refuses a caller that is not a task', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const [, failure] = await teamwork(office).colleagues('nope');

      // Assert
      expect(failure).toEqual(new TaskNotFoundFailure('nope'));
    });

    it.each(['staff', 'agentTypes', 'floors'] as const)(
      'reports a storage failure reading %s',
      async (repository) => {
        // Arrange
        const office = await loaded();
        office[repository].failOn(repository === 'floors' ? 'get' : 'list', STORAGE);

        // Act
        const [, failure] = await teamwork(office).colleagues('task-1');

        // Assert
        expect(failure).toEqual(STORAGE);
      },
    );
  });

  describe('delegate', () => {
    it('refuses to give work out when the office has people work alone', async () => {
      // Arrange
      const office = await team({ settings: { teamwork: 'alone' } });

      // Act
      const [, failure] = await teamwork(office).delegate('task-1', BRIEF);

      // Assert
      expect({
        message: failure instanceof DelegationRefusedFailure ? failure.message : undefined,
        subTasks: subTasksOf(office),
      }).toEqual({
        message: expect.stringContaining('The office has people work alone'),
        subTasks: [],
      });
    });

    it('says the reports come back together when the office keeps hand-offs few', async () => {
      // Arrange
      const office = await team({ settings: { teamwork: 'lean' } });

      // Act
      const [text] = await teamwork(office).delegate('task-1', BRIEF);

      // Assert
      expect(text).toContain('come back to you together, in one message');
    });

    it('gives the work to the only person of the type, in the task’s run mode, with no notice', async () => {
      // Arrange
      const office = await team({
        tasks: [
          aTask({
            id: 'task-1',
            staffId: 'staff-1',
            status: 'working',
            runMode: 'yolo',
            title: 'Fix VAT',
          }),
        ],
      });

      // Act
      const [text] = await teamwork(office).delegate('task-1', { ...BRIEF, to: 'anyone' });

      // Assert
      const [subTask] = subTasksOf(office);
      expect({
        text: text?.split('. It works')[0],
        subTask: { ...subTask, id: undefined },
        notices: office.events.notices,
      }).toEqual({
        text: 'Delegated: Bruno (Tester) has started on the sub-task',
        subTask: expect.objectContaining({
          staffId: 'staff-2',
          agentTypeId: 'automation-qa',
          harnessId: 'harness-1',
          title: 'Test the rounding',
          prompt: expect.stringContaining(
            'A sub-task from Rita (Software Engineer), part of the task "Fix VAT".',
          ),
          runMode: 'yolo',
          parentTaskId: 'task-1',
        }),
        notices: [],
      });
    });

    it('marks a sub-task of a task in an event round, so it stays held when that task stops', async () => {
      // Arrange
      const office = await team({
        tasks: [aTask({ id: 'task-1', staffId: 'staff-1', status: 'working', eventRound: true })],
      });

      // Act
      await teamwork(office).delegate('task-1', { ...BRIEF, to: 'anyone' });

      // Assert
      expect(subTasksOf(office).map((task) => task.eventRound)).toEqual([true]);
    });

    it('marks a sub-task of a task that is held only through the automation it came from', async () => {
      // Arrange
      const automation = aTask({
        id: 'origin',
        status: 'idle',
        repeat: {
          instruction: 'Watch',
          everySeconds: 600,
          paused: false,
          runs: 0,
          quietRuns: 0,
          onEvent: { sourceId: 's1', types: ['issue.opened'] },
        },
      });
      const office = await team({
        tasks: [
          automation,
          aTask({ id: 'task-1', staffId: 'staff-1', status: 'working', startedFrom: 'origin' }),
        ],
      });

      // Act
      await teamwork(office).delegate('task-1', { ...BRIEF, to: 'anyone' });

      // Assert
      expect(subTasksOf(office).map((task) => task.eventRound)).toEqual([true]);
    });

    it('marks no sub-task of a task outside an event round', async () => {
      // Arrange
      const office = await team();

      // Act
      await teamwork(office).delegate('task-1', { ...BRIEF, to: 'anyone' });

      // Assert
      expect(subTasksOf(office).map((task) => task.eventRound)).toEqual([undefined]);
    });

    it('runs a sub-task for a type on any harness on the office’s harness', async () => {
      // Arrange
      const { harnessId: _harness, ...anyTester } = TESTER;
      const office = await team({
        agentTypes: [anAgentType(), anyTester],
        settings: { officeHarnessId: 'harness-1' },
      });

      // Act
      await teamwork(office).delegate('task-1', { ...BRIEF, to: 'anyone' });

      // Assert
      expect(subTasksOf(office)[0]?.harnessId).toBe('harness-1');
    });

    it('prefers someone of the type without work, and names their department', async () => {
      // Arrange
      const office = await team();

      // Act
      const [text] = await teamwork(office).delegate('task-1', {
        agentType: 'Software Engineer',
        brief: 'Review it',
      });

      // Assert
      expect({
        text: text?.split('. It works')[0],
        staffId: subTasksOf(office)[0]?.staffId,
      }).toEqual({
        text: 'Delegated: Carla (Software Engineer) in Engineering has started on the sub-task',
        staffId: 'staff-3',
      });
    });

    it('gives it to the least busy of the type when all have work', async () => {
      // Arrange
      const office = await team({
        tasks: [
          aTask({ id: 'task-1', staffId: 'staff-1', status: 'working' }),
          aTask({ id: 'task-2', staffId: 'staff-3', status: 'idle' }),
          aTask({ id: 'task-4', staffId: 'staff-3', status: 'idle' }),
        ],
      });

      // Act
      await teamwork(office).delegate('task-1', {
        agentType: 'software-engineer',
        brief: 'Review it',
      });

      // Assert
      expect(subTasksOf(office)[0]?.staffId).toBe('staff-1');
    });

    it('gives it to the longest-serving of the type when they are equally free', async () => {
      // Arrange
      const office = await team({
        tasks: [aTask({ id: 'task-2', staffId: 'staff-2', status: 'working' })],
      });

      // Act
      await teamwork(office).delegate('task-2', {
        agentType: 'software-engineer',
        brief: 'Review it',
      });

      // Assert
      expect(subTasksOf(office, 'task-2')[0]?.staffId).toBe('staff-1');
    });

    it('gives it to a colleague by name, whatever the case', async () => {
      // Arrange
      const office = await team();

      // Act
      await teamwork(office).delegate('task-1', {
        agentType: 'software-engineer',
        brief: 'Review it',
        to: ' CARLA ',
      });

      // Assert
      expect(subTasksOf(office)[0]?.staffId).toBe('staff-3');
    });

    it('hires someone new of the type when asked, named in turn and drawn as the person they are named after', async () => {
      // Arrange
      const office = await team();

      // Act
      const [text] = await teamwork(office).delegate('task-1', { ...BRIEF, to: 'new' });

      // Assert
      const [subTask] = subTasksOf(office);
      const [hired] = await office.staff.get(subTask!.staffId!);
      expect({
        text: text?.split(', who')[0],
        hired: hired?.name,
        look: hired?.look,
        turn: office.nameTurns.next,
      }).toEqual({
        text: 'Delegated: the office hired Ada Lovelace (Tester) in Quality',
        hired: 'Ada Lovelace',
        look: models.hireNames.lookOfName('Ada Lovelace'),
        turn: 1,
      });
    });

    describe('an agent type a task proposed', () => {
      const WRITER = anAgentType({
        id: 'content-writer',
        title: 'Content writer',
        builtIn: false,
        proposal: { taskId: 'task-1', taskTitle: 'Grow' },
      });

      it('goes to the task that proposed it, and to no other task', async () => {
        // Arrange
        const office = await team({
          agentTypes: [...TEAM, WRITER],
          tasks: [
            aTask({ id: 'task-1', staffId: 'staff-1', status: 'working' }),
            aTask({ id: 'task-6', staffId: 'staff-2', status: 'working' }),
          ],
        });
        const brief = { agentType: 'Content writer', brief: 'Write the post' };

        // Act
        const [own, ownFailure] = await teamwork(office).delegate('task-1', brief);
        const [, other] = await teamwork(office).delegate('task-6', brief);

        // Assert
        expect(ownFailure).toBeUndefined();
        expect(own).toMatch(/^Delegated: the office hired .* \(Content writer\)/);
        expect(other).toEqual(
          new DelegationRefusedFailure(
            'There is no agent type called "Content writer". The office has: automation-qa (Tester), reviewer (Reviewer), software-engineer (Software Engineer).',
          ),
        );
      });
    });

    it('hires someone when nobody of the type works on the floor', async () => {
      // Arrange
      const office = await team();

      // Act
      const [text] = await teamwork(office).delegate('task-1', {
        agentType: 'reviewer',
        brief: 'Review it',
      });

      // Assert
      expect(text).toMatch(/^Delegated: the office hired /);
    });

    it('queues the sub-task when the office is at its limit', async () => {
      // Arrange
      const office = await team({ settings: { maxWorking: 1 } });

      // Act
      const [text] = await teamwork(office).delegate('task-1', {
        agentType: 'software-engineer',
        brief: 'Review it',
      });

      // Assert
      expect(text?.split(', until')[0]).toBe(
        'Delegated: the sub-task waits in the queue for Carla (Software Engineer) in Engineering',
      );
    });

    it('names the type alone when the person who delegates is gone', async () => {
      // Arrange
      const office = await team({
        tasks: [aTask({ id: 'task-1', staffId: 'staff-9', status: 'working', title: 'Fix VAT' })],
      });

      // Act
      await teamwork(office).delegate('task-1', BRIEF);

      // Assert
      expect(subTasksOf(office)[0]?.prompt).toEqual(
        expect.stringContaining('A sub-task from a Software Engineer, part of the task "Fix VAT".'),
      );
    });

    it.each([
      [
        'an empty brief',
        'task-1',
        { ...BRIEF, brief: '  ' },
        'Write a brief: what the colleague should do',
      ],
      ['a missing task', 'nope', BRIEF, 'That task does not exist.'],
      [
        'a task not in a turn',
        'task-2',
        BRIEF,
        'Only a task in a turn can delegate; this one is idle.',
      ],
      [
        'an unknown type',
        'task-1',
        { ...BRIEF, agentType: 'poet' },
        'There is no agent type called "poet". The office has: automation-qa (Tester), reviewer (Reviewer), software-engineer (Software Engineer).',
      ],
      [
        'an unknown colleague',
        'task-1',
        { ...BRIEF, to: 'Zé' },
        'Nobody called "Zé" works on this floor.',
      ],
      [
        'a colleague of another type',
        'task-1',
        { ...BRIEF, to: 'Carla' },
        'Carla is not a Tester.',
      ],
    ])('refuses %s', async (_, taskId, input, message) => {
      // Arrange
      const office = await team();

      // Act
      const [, failure] = await teamwork(office).delegate(taskId, input);

      // Assert
      expect({
        message: failure instanceof DelegationRefusedFailure && failure.message,
        sub: subTasksOf(office),
      }).toEqual({
        message: expect.stringContaining(message),
        sub: [],
      });
    });

    it('refuses the hidden floor director type as unknown, and leaves it out of the types it lists', async () => {
      // Arrange
      const office = await team({
        agentTypes: [
          ...TEAM,
          anAgentType({ id: 'floor-director', title: 'Director', hidden: true }),
        ],
      });

      // Act
      const [, failure] = await teamwork(office).delegate('task-1', {
        ...BRIEF,
        agentType: 'floor-director',
      });

      // Assert
      expect(failure instanceof DelegationRefusedFailure && failure.message).toBe(
        'There is no agent type called "floor-director". The office has: automation-qa (Tester), reviewer (Reviewer), software-engineer (Software Engineer).',
      );
    });

    it('refuses to delegate from a sub-task', async () => {
      // Arrange
      const office = await team({
        tasks: [
          aTask({ id: 'task-1', staffId: 'staff-1', status: 'working', parentTaskId: 'task-0' }),
        ],
      });

      // Act
      const [, failure] = await teamwork(office).delegate('task-1', BRIEF);

      // Assert
      expect(failure instanceof DelegationRefusedFailure && failure.message).toMatch(
        /^This is a sub-task/,
      );
    });

    it.each([
      [
        'a hire with automatic hiring off',
        { ...BRIEF, to: 'new' },
        { autoHire: false },
        'Automatic hiring is off',
      ],
      [
        'a hire at the limit',
        { ...BRIEF, to: 'new' },
        { maxWorking: 1 },
        'The office is at its limit of 1 people',
      ],
      [
        'a type nobody has with hiring off',
        { ...BRIEF, agentType: 'reviewer' },
        { autoHire: false },
        'Nobody on this floor is a Reviewer',
      ],
    ])('refuses %s', async (_, input, settings, message) => {
      // Arrange
      const office = await team({ settings });

      // Act
      const [, failure] = await teamwork(office).delegate('task-1', input);

      // Assert
      expect(failure instanceof DelegationRefusedFailure && failure.message).toContain(message);
    });

    it('refuses when the hire fails', async () => {
      // Arrange
      const office = await team();
      office.staff.failOn('save', STORAGE);

      // Act
      const [, failure] = await teamwork(office).delegate('task-1', { ...BRIEF, to: 'new' });

      // Assert
      expect(failure).toEqual(new DelegationRefusedFailure('The office could not hire anyone.'));
    });

    it('reports a storage failure reading the floor', async () => {
      // Arrange
      const office = await team();
      office.floors.failOn('get', STORAGE);

      // Act
      const [, failure] = await teamwork(office).delegate('task-1', BRIEF);

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  describe('a helper a sweep meets while the sub-task is on its way', () => {
    describe('happy path', () => {
      it('keeps a new hire through a sweep that runs before the sub-task is saved, and gives it to them', async () => {
        // Arrange
        const office = await team();
        const taken = office.names.taken.bind(office.names);
        // The hire is on the floor, with no task yet: a sweep runs before the sub-task is saved.
        vi.spyOn(office.names, 'taken').mockImplementationOnce(async (name) => {
          await taken(name);
          await office.peopleLeaving.sweep('floor-1');
        });

        // Act
        const [, failure] = await teamwork(office).delegate('task-1', { ...BRIEF, to: 'new' });

        // Assert
        const hire = office.staff.all().find((member) => member.autoHired);
        expect({
          failure,
          hired: hire !== undefined,
          subTaskStaffIds: subTasksOf(office).map((t) => t.staffId),
          reserved: office.reservations.isReserved(hire?.id ?? ''),
        }).toEqual({
          failure: undefined,
          hired: true,
          subTaskStaffIds: [hire?.id],
          reserved: false,
        });
      });

      it('holds the person it picks until the sub-task is saved, then lets go', async () => {
        // Arrange
        const office = await team();
        const save = office.journal.save.bind(office.journal);
        const heldAtSave: boolean[] = [];
        vi.spyOn(office.journal, 'save').mockImplementation((task) => {
          heldAtSave.push(office.reservations.isReserved('staff-3'));
          return save(task);
        });

        // Act
        await teamwork(office).delegate('task-1', {
          agentType: 'software-engineer',
          brief: 'Fix it',
          to: 'Carla',
        });

        // Assert
        expect({
          heldAtSave: heldAtSave[0],
          after: office.reservations.isReserved('staff-3'),
          subTaskStaffIds: subTasksOf(office).map((t) => t.staffId),
        }).toEqual({ heldAtSave: true, after: false, subTaskStaffIds: ['staff-3'] });
      });
    });

    describe('error handling', () => {
      const CARLA = { agentType: 'software-engineer', brief: 'Fix it', to: 'Carla' };

      it('refuses when the person it picked left the floor before it held them', async () => {
        // Arrange
        const office = await team();
        const list = office.agentTypes.list.bind(office.agentTypes);
        vi.spyOn(office.agentTypes, 'list').mockImplementationOnce(async () => {
          await office.staff.remove('staff-3');
          return list();
        });

        // Act
        const [, failure] = await teamwork(office).delegate('task-1', CARLA);

        // Assert
        expect({
          failure,
          subTasks: subTasksOf(office),
          reserved: office.reservations.isReserved('staff-3'),
        }).toEqual({
          failure: new DelegationRefusedFailure(
            'Carla has just left the floor. Delegate again: colleagues_list shows who works here now.',
          ),
          subTasks: [],
          reserved: false,
        });
      });

      it('refuses when the person it picked is on their way out', async () => {
        // Arrange
        const office = await team();
        vi.spyOn(office.staffService, 'isLeaving').mockReturnValue(true);

        // Act
        const [, failure] = await teamwork(office).delegate('task-1', CARLA);

        // Assert
        expect({
          failure,
          subTasks: subTasksOf(office),
          reserved: office.reservations.isReserved('staff-3'),
        }).toEqual({
          failure: new DelegationRefusedFailure(
            'Carla has just left the floor. Delegate again: colleagues_list shows who works here now.',
          ),
          subTasks: [],
          reserved: false,
        });
      });

      it('reports a storage failure reading the person it picked, and lets go of them', async () => {
        // Arrange
        const office = await team();
        office.staff.failOn('get', STORAGE);

        // Act
        const [, failure] = await teamwork(office).delegate('task-1', CARLA);

        // Assert
        expect({
          failure,
          subTasks: subTasksOf(office),
          reserved: office.reservations.isReserved('staff-3'),
        }).toEqual({ failure: STORAGE, subTasks: [], reserved: false });
      });
    });
  });

  describe('autonomy', () => {
    it('gives a sub-task the dial levels of the task it comes from', async () => {
      // Arrange
      const office = await team({
        tasks: [
          aTask({
            id: 'task-1',
            staffId: 'staff-1',
            status: 'working',
            levels: PRESET_LEVELS.autopilot,
          }),
        ],
      });

      // Act
      await teamwork(office).delegate('task-1', { ...BRIEF, to: 'anyone' });

      // Assert
      expect(subTasksOf(office)[0]?.levels).toEqual(PRESET_LEVELS.autopilot);
    });
  });

  describe('scenarios in a brief', () => {
    const CHANGE: SpecChange = {
      id: 'task-1',
      floorId: 'floor-1',
      deltas: [
        {
          id: 'dlt-1',
          kind: 'add',
          capability: 'Checkout',
          title: 'Pay by wallet',
          statement: 'A buyer pays with a wallet.',
          scenarios: [
            { id: 'scn-1', when: 'the wallet has funds', then: 'the order is paid' },
            { id: 'scn-2', when: 'the wallet is empty', then: 'the payment is refused' },
            { id: 'scn-3', when: 'the wallet is locked', then: 'the buyer is told' },
          ],
        },
      ],
      marks: [],
      createdAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
    };

    describe('happy path', () => {
      it('puts the text of the scenarios the colleague owns in their brief', async () => {
        // Arrange
        const office = await team({ specChanges: [CHANGE] });
        await office.specChanges.load();

        // Act
        const [text] = await teamwork(office).delegate('task-1', {
          ...BRIEF,
          scenarios: ['scn-3', 'scn-1'],
        });

        // Assert
        expect({
          text: text?.startsWith('Delegated'),
          prompt: subTasksOf(office)[0]?.prompt,
        }).toEqual({
          text: true,
          prompt: expect.stringContaining(
            'In src/vat.ts\n\nScenarios you own: check each and mark it with spec_verify (verified or failed, with ' +
              'evidence).\n- scn-1 When the wallet has funds, then the order is paid\n- scn-3 When the wallet is ' +
              'locked, then the buyer is told\n\nA sub-task from Rita',
          ),
        });
      });

      it('leaves the brief as it is when the colleague owns no scenarios', async () => {
        // Arrange
        const plain = await team({ specChanges: [CHANGE] });
        await plain.specChanges.load();
        const none = await team({ specChanges: [CHANGE] });
        await none.specChanges.load();

        // Act
        await teamwork(plain).delegate('task-1', BRIEF);
        await teamwork(none).delegate('task-1', { ...BRIEF, scenarios: [] });

        // Assert
        expect(subTasksOf(none)[0]?.prompt).toBe(subTasksOf(plain)[0]?.prompt);
      });
    });

    describe('error handling', () => {
      it('refuses scenarios that are not in the task’s intended change, naming them and the known ones', async () => {
        // Arrange
        const office = await team({ specChanges: [CHANGE] });
        await office.specChanges.load();

        // Act
        const [, failure] = await teamwork(office).delegate('task-1', {
          ...BRIEF,
          scenarios: ['scn-1', 'scn-9'],
        });

        // Assert
        expect({ failure, subTasks: subTasksOf(office) }).toEqual({
          failure: new DelegationRefusedFailure(
            "These scenarios are not in your task's intended change: scn-9. It has: scn-1, scn-2, scn-3.",
          ),
          subTasks: [],
        });
      });

      it('refuses scenarios when the task has no intended change', async () => {
        // Arrange
        const office = await team();

        // Act
        const [, failure] = await teamwork(office).delegate('task-1', {
          ...BRIEF,
          scenarios: ['scn-1'],
        });

        // Assert
        expect({ failure, subTasks: subTasksOf(office) }).toEqual({
          failure: new DelegationRefusedFailure(
            "These scenarios are not in your task's intended change: scn-1. It has none: record it with spec_intend first.",
          ),
          subTasks: [],
        });
      });
    });
  });

  describe('startTask', () => {
    it('starts a task of the user’s own for a named type, in the same run mode, without splitting it again', async () => {
      // Arrange
      const office = await team({
        tasks: [
          aTask({
            id: 'task-1',
            staffId: 'staff-1',
            status: 'working',
            runMode: 'yolo',
            title: 'Fix the backlog',
          }),
        ],
      });
      const create = vi.fn().mockResolvedValue(
        Ok({
          task: aTask({ id: 'task-9', title: 'Fix item 12', agentTypeId: 'automation-qa' }),
          outcome: 'assigned',
          staffName: 'Bruno',
          also: [],
          notStarted: [],
        }),
      );

      // Act
      const [text] = await withTasks(office, { create }).startTask('task-1', {
        prompt: 'Fix item 12',
        agentType: 'Tester',
      });

      // Assert
      expect({ text: text?.split('. It is')[0], input: create.mock.calls[0]?.[0] }).toEqual({
        text: 'Started "Fix item 12": Bruno (Tester) has started on it',
        input: {
          floorId: 'floor-1',
          prompt: expect.stringContaining(
            'Fix item 12\n\nStarted by Rita (Software Engineer) from the task "Fix the backlog"',
          ),
          target: { kind: 'agentType', agentTypeId: 'automation-qa' },
          runMode: 'yolo',
          maySplit: false,
          startedFrom: 'task-1',
        },
      });
    });

    it('starts the task marked when it comes from an automation that starts on events', async () => {
      // Arrange
      const office = await team({
        tasks: [
          aTask({
            id: 'task-1',
            staffId: 'staff-1',
            status: 'working',
            repeat: {
              instruction: 'Triage',
              everySeconds: 600,
              paused: false,
              runs: 0,
              quietRuns: 0,
              onEvent: { sourceId: 's1', types: ['issue.opened'] },
            },
          }),
        ],
      });
      const create = vi
        .fn()
        .mockResolvedValue(
          Ok({ task: aTask({ id: 'task-9' }), outcome: 'queued', also: [], notStarted: [] }),
        );

      // Act
      await withTasks(office, { create }).startTask('task-1', { prompt: 'Fix item 12' });

      // Assert
      expect(create.mock.calls[0]?.[0]).toEqual(
        expect.objectContaining({ startedFrom: 'task-1', eventRound: true }),
      );
    });

    it('lets the office pick the type when none is named', async () => {
      // Arrange
      const office = await team();
      const create = vi.fn().mockResolvedValue(
        Ok({
          task: aTask({ id: 'task-9', title: 'Fix item 12' }),
          outcome: 'queued',
          also: [],
          notStarted: [],
        }),
      );
      const own = withTasks(office, { create });

      // Act
      const [text] = await own.startTask('task-1', { prompt: 'Fix item 12', agentType: '  ' });

      // Assert
      expect({ text: text?.split('. It is')[0], input: create.mock.calls[0]?.[0] }).toEqual({
        text: 'Started "Fix item 12": it waits in the office\'s queue for a Software Engineer',
        input: expect.objectContaining({
          target: { kind: 'auto' },
          maySplit: false,
          startedFrom: 'task-1',
        }),
      });
    });

    it.each([
      ['an empty prompt', 'task-1', { prompt: ' ' }, 'Write the task'],
      ['a missing task', 'nope', { prompt: 'Fix it' }, 'That task is no longer open.'],
      [
        'an unknown type',
        'task-1',
        { prompt: 'Fix it', agentType: 'poet' },
        'There is no agent type called "poet"',
      ],
    ])('refuses %s', async (_, taskId, input, message) => {
      // Arrange
      const office = await team();

      // Act
      const [, failure] = await teamwork(office).startTask(taskId, input);

      // Assert
      expect(failure instanceof DelegationRefusedFailure && failure.message).toContain(message);
    });

    it('refuses to start tasks from a sub-task', async () => {
      // Arrange
      const office = await team({
        tasks: [aTask({ id: 'task-1', staffId: 'staff-1', parentTaskId: 'task-0' })],
      });

      // Act
      const [, failure] = await teamwork(office).startTask('task-1', { prompt: 'Fix it' });

      // Assert
      expect(failure instanceof DelegationRefusedFailure && failure.message).toMatch(
        /^A sub-task cannot start tasks/,
      );
    });

    it('reports a storage failure reading the floor', async () => {
      // Arrange
      const office = await team();
      office.staff.failOn('list', STORAGE);

      // Act
      const [, failure] = await teamwork(office).startTask('task-1', { prompt: 'Fix it' });

      // Assert
      expect(failure).toEqual(STORAGE);
    });

    it.each([
      ['its message', new DelegationRefusedFailure('Nobody does it.'), 'Nobody does it.'],
      ['its reason', new InvalidTaskFailure('A task needs a prompt.'), 'A task needs a prompt.'],
      ['a plain refusal', STORAGE, 'The office could not start it.'],
    ])('refuses with %s when the task does not start', async (_, cause, message) => {
      // Arrange
      const office = await team();
      const own = withTasks(office, { create: vi.fn().mockResolvedValue(Fail(cause)) });

      // Act
      const [, failure] = await own.startTask('task-1', { prompt: 'Fix it' });

      // Assert
      expect(failure).toEqual(new DelegationRefusedFailure(message));
    });
  });

  describe('dismiss', () => {
    /** Rita leads task-1; Bruno helps on it with a part still going and one that reported; Carla helps on another task. */
    function helped(parent: Partial<Parameters<typeof aTask>[0]> = {}) {
      return team({
        tasks: [
          aTask({ id: 'task-1', staffId: 'staff-1', status: 'idle', ...parent }),
          aTask({ id: 'sub-1', staffId: 'staff-2', status: 'working', parentTaskId: 'task-1' }),
          aTask({ id: 'sub-2', staffId: 'staff-2', status: 'closed', parentTaskId: 'task-1' }),
          aTask({ id: 'task-9', staffId: 'staff-1', status: 'idle' }),
          aTask({ id: 'sub-9', staffId: 'staff-3', status: 'idle', parentTaskId: 'task-9' }),
        ],
      });
    }

    it('closes the colleague’s parts of the task and lets them go from it, telling the lead they leave unless other work holds them', async () => {
      // Arrange
      const office = await helped();

      // Act
      const [text] = await teamwork(office).dismiss('task-1', ' bruno ');

      // Assert
      expect({
        text,
        parts: ['sub-1', 'sub-2', 'sub-9'].map((id) => {
          const task = office.journal.get(id)!;
          return [task.status, task.dismissedAt];
        }),
        changed: office.events.events.at(-1),
      }).toEqual({
        text:
          'Dismissed Bruno: they no longer work on this task and leave the floor unless other work holds them; their ' +
          'unfinished part was dropped. If you need this kind of help again, delegate it.',
        parts: [
          ['closed', '2026-12-11T10:00:00.000Z'],
          ['closed', '2026-12-11T10:00:00.000Z'],
          ['idle', undefined],
        ],
        changed: { type: 'office.changed' },
      });
    });

    it.each([
      ['someone who does not work here', 'Zé', 'Nobody called "Zé" helps on this task.'],
      ['someone who helps on another task', 'Carla', 'Nobody called "Carla" helps on this task.'],
    ])('refuses %s', async (_case, name, message) => {
      // Arrange
      const office = await helped();

      // Act
      const [, failure] = await teamwork(office).dismiss('task-1', name);

      // Assert
      expect(failure).toEqual(
        new DelegationRefusedFailure(
          `${message} Only a colleague you gave part of it to can be dismissed.`,
        ),
      );
    });

    it('refuses a colleague already dismissed', async () => {
      // Arrange
      const office = await helped();
      await teamwork(office).dismiss('task-1', 'Bruno');

      // Act
      const [, failure] = await teamwork(office).dismiss('task-1', 'Bruno');

      // Assert
      expect(failure).toEqual(
        new DelegationRefusedFailure(
          'Nobody called "Bruno" helps on this task. Only a colleague you gave part of it to can be dismissed.',
        ),
      );
    });

    it('refuses a sub-task, which has nobody to dismiss', async () => {
      // Arrange
      const office = await helped();

      // Act
      const [, failure] = await teamwork(office).dismiss('sub-9', 'Bruno');

      // Assert
      expect(failure).toEqual(
        new DelegationRefusedFailure(
          'This is a sub-task, which has nobody to dismiss: only the lead of the task lets colleagues go.',
        ),
      );
    });

    it('refuses a task that does not exist', async () => {
      // Arrange
      const office = await helped();

      // Act
      const [, failure] = await teamwork(office).dismiss('nope', 'Bruno');

      // Assert
      expect(failure).toEqual(new DelegationRefusedFailure('That task does not exist.'));
    });

    it('reports a storage failure reading the floor', async () => {
      // Arrange
      const office = await helped();
      office.floors.failOn('get', STORAGE);

      // Act
      const [, failure] = await teamwork(office).dismiss('task-1', 'Bruno');

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  describe('a lead who did a turn alone', () => {
    it('is not asked to share the task out: the office leaves sizing it to them', async () => {
      // Arrange
      const office = await team({
        tasks: [aTask({ id: 'task-1', staffId: 'staff-1', status: 'idle', title: 'Fix VAT' })],
      });

      // Act
      await teamwork(office).turnEnded(office.journal.get('task-1')!);
      await flush();

      // Assert
      expect(office.runtime.sessions).toEqual([]);
    });
  });

  describe('turnEnded', () => {
    async function withSubTask(parent: Partial<Parameters<typeof aTask>[0]> = {}, reply?: string) {
      const office = await team({
        tasks: [
          aTask({ id: 'task-1', staffId: 'staff-1', status: 'idle', title: 'Fix VAT', ...parent }),
          aTask({
            id: 'sub-1',
            staffId: 'staff-2',
            agentTypeId: 'automation-qa',
            status: 'idle',
            title: 'Test it',
            parentTaskId: 'task-1',
          }),
        ],
      });
      office.journal.addEntry('sub-1', { kind: 'agent', text: 'Earlier.' });
      if (reply) office.journal.addEntry('sub-1', { kind: 'agent', text: reply });
      office.journal.addEntry('sub-1', { kind: 'notice', severity: 'info', text: 'office:done' });
      return office;
    }

    it('sends the sub-task’s last reply to its task and closes the sub-task', async () => {
      // Arrange
      const office = await withSubTask({}, 'All green.');

      // Act
      await teamwork(office).turnEnded(office.journal.get('sub-1')!);
      await flush();

      // Assert
      expect({
        prompts: office.runtime.lastSession.prompts,
        sub: office.journal.get('sub-1')?.status,
      }).toEqual({
        prompts: [
          expect.stringContaining(
            'Bruno (Tester) finished the sub-task "Test it" and reports:\n\nAll green.',
          ),
        ],
        sub: 'closed',
      });
    });

    it('names the type alone when the sub-task’s person is gone', async () => {
      // Arrange
      const office = await withSubTask({}, 'All green.');
      await office.staff.remove('staff-2');

      // Act
      await teamwork(office).turnEnded(office.journal.get('sub-1')!);
      await flush();

      // Assert
      expect(office.runtime.lastSession.prompts[0]).toContain(
        'a Tester finished the sub-task "Test it"',
      );
    });

    it('lets a report wait while its task is stopped, and sends it after the task’s next turn', async () => {
      // Arrange
      const office = await withSubTask({ status: 'stopped' }, 'All green.');

      // Act
      await teamwork(office).turnEnded(office.journal.get('sub-1')!);
      const waiting = office.journal.get('sub-1')?.status;
      office.journal.save({ ...office.journal.get('task-1')!, status: 'idle' });
      await teamwork(office).turnEnded(office.journal.get('task-1')!);

      // Assert
      expect({ waiting, after: office.journal.get('sub-1')?.status }).toEqual({
        waiting: 'idle',
        after: 'closed',
      });
    });

    it('closes the sub-task without a report when its task is closed', async () => {
      // Arrange
      const office = await withSubTask({ status: 'closed' }, 'All green.');

      // Act
      await teamwork(office).turnEnded(office.journal.get('sub-1')!);

      // Assert
      expect({
        sessions: office.runtime.sessions.length,
        sub: office.journal.get('sub-1')?.status,
      }).toEqual({
        sessions: 0,
        sub: 'closed',
      });
    });

    it('closes the sub-task when its task is gone', async () => {
      // Arrange
      const office = await withSubTask({}, 'All green.');
      office.journal.remove('task-1');

      // Act
      await teamwork(office).turnEnded(office.journal.get('sub-1')!);

      // Assert
      expect(office.journal.get('sub-1')?.status).toBe('closed');
    });

    it('says the sub-task ended without a reply when its person wrote none', async () => {
      // Arrange
      const office = await team({
        tasks: [
          aTask({ id: 'task-1', staffId: 'staff-1', status: 'idle' }),
          aTask({
            id: 'sub-1',
            staffId: 'staff-2',
            agentTypeId: 'automation-qa',
            status: 'idle',
            title: 'Test it',
            parentTaskId: 'task-1',
          }),
        ],
      });

      // Act
      await teamwork(office).turnEnded(office.journal.get('sub-1')!);
      await flush();

      // Assert
      expect(office.runtime.lastSession.prompts[0]).toContain(
        'Bruno (Tester) ended the sub-task "Test it" without a reply.',
      );
    });

    it('reports no reply when the sub-task’s conversation cannot be read', async () => {
      // Arrange
      const office = await withSubTask({}, 'All green.');
      vi.spyOn(office.journal, 'transcript').mockResolvedValue(Fail(STORAGE));
      const send = vi.fn().mockResolvedValue(Ok(undefined));

      // Act
      await withTasks(office, { send }).turnEnded(office.journal.get('sub-1')!);

      // Assert
      expect(send).toHaveBeenCalledWith(
        'task-1',
        'Bruno (Tester) ended the sub-task "Test it" without a reply.',
      );
    });

    it('takes in no reports when its sub-tasks still work', async () => {
      // Arrange
      const office = await withSubTask();
      office.journal.save({ ...office.journal.get('sub-1')!, status: 'working' });

      // Act
      await teamwork(office).turnEnded(office.journal.get('task-1')!);

      // Assert
      expect(office.journal.get('sub-1')?.status).toBe('working');
    });

    describe('when the office keeps hand-offs few', () => {
      async function withTwo() {
        const office = await team({
          settings: { teamwork: 'lean' },
          tasks: [
            aTask({ id: 'task-1', staffId: 'staff-1', status: 'idle', title: 'Fix VAT' }),
            aTask({
              id: 'sub-1',
              staffId: 'staff-2',
              agentTypeId: 'automation-qa',
              status: 'idle',
              title: 'Test it',
              parentTaskId: 'task-1',
            }),
            aTask({
              id: 'sub-2',
              staffId: 'staff-3',
              status: 'working',
              title: 'Review it',
              parentTaskId: 'task-1',
            }),
          ],
        });
        office.journal.addEntry('sub-1', { kind: 'agent', text: 'All green.' });
        office.journal.addEntry('sub-2', { kind: 'agent', text: 'Looks good.' });
        return office;
      }

      it('holds the reports until every sub-task has ended, then sends them in one message', async () => {
        // Arrange
        const office = await withTwo();

        // Act
        await teamwork(office).turnEnded(office.journal.get('sub-1')!);
        const held = {
          sub: office.journal.get('sub-1')?.status,
          sessions: office.runtime.sessions.length,
        };
        office.journal.save({ ...office.journal.get('sub-2')!, status: 'idle' });
        await teamwork(office).turnEnded(office.journal.get('sub-2')!);
        await flush();

        // Assert
        expect({
          held,
          prompts: office.runtime.lastSession.prompts,
          closed: [office.journal.get('sub-1')?.status, office.journal.get('sub-2')?.status],
        }).toEqual({
          held: { sub: 'idle', sessions: 0 },
          prompts: [
            expect.stringContaining(
              'Bruno (Tester) finished the sub-task "Test it" and reports:\n\nAll green.\n\n---\n\n' +
                'Carla (Software Engineer) finished the sub-task "Review it" and reports:\n\nLooks good.',
            ),
          ],
          closed: ['closed', 'closed'],
        });
      });

      it('takes in the held reports when its own turn ends, and nothing when no sub-task has ended', async () => {
        // Arrange
        const office = await withTwo();
        const send = vi.fn().mockResolvedValue(Ok(undefined));
        const service = withTasks(office, { send });
        office.journal.save({ ...office.journal.get('sub-1')!, status: 'working' });

        // Act
        await service.turnEnded(office.journal.get('task-1')!);
        const none = send.mock.calls.length;
        office.journal.save({ ...office.journal.get('sub-1')!, status: 'idle' });
        office.journal.save({ ...office.journal.get('sub-2')!, status: 'idle' });
        await service.turnEnded(office.journal.get('task-1')!);

        // Assert
        expect({ none, sent: send.mock.calls.map(([to]) => to) }).toEqual({
          none: 0,
          sent: ['task-1'],
        });
      });
    });

    it('names the type when the floor is gone', async () => {
      // Arrange
      const office = await withSubTask({}, 'All green.');
      await office.floors.remove('floor-1');
      const send = vi.fn().mockResolvedValue(Ok(undefined));

      // Act
      await withTasks(office, { send }).turnEnded(office.journal.get('sub-1')!);

      // Assert
      expect(send).toHaveBeenCalledWith(
        'task-1',
        'a automation-qa finished the sub-task "Test it" and reports:\n\nAll green.',
      );
    });
  });
});

/** The office's teamwork with stand-in tasks. */
function withTasks(
  office: ReturnType<typeof testOffice>,
  tasks: Partial<Pick<TasksService, 'create' | 'send' | 'close'>>,
) {
  return new TeamworkService(
    office.journal,
    office.floors,
    office.staff,
    office.agentTypes,
    office.staffService,
    mock<TasksService>({
      create: office.tasksService.create.bind(office.tasksService),
      send: office.tasksService.send.bind(office.tasksService),
      close: office.tasksService.close.bind(office.tasksService),
      ...tasks,
    }),
    office.runner,
    office.settings,
    office.notices,
    office.ids,
    new HireNamer(office.nameTurns, models.hireNames),
    office.clock,
    models.staffing,
    models.taskLifecycle,
    models.agentTypeRules,
    models.teamwork,
    models.staffingPolicies,
    office.specChanges,
    models.intendedChanges,
    models.specChangeText,
    office.peopleLeaving,
    office.reservations,
    models.libraryProposals,
    models.eventPin,
  );
}
