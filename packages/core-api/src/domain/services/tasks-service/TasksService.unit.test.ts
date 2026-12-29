import { PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import {
  aFloor,
  anAgentType,
  anAnyHarnessAgentType,
  aStaffMember,
  aTask,
} from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { answerOracle, flush, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { DeskTaskFailure } from '../../models/DeskTaskFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { HarnessUnavailableFailure } from '../../models/HarnessUnavailableFailure';
import { InvalidRewindFailure } from '../../models/InvalidRewindFailure';
import { InvalidTaskFailure } from '../../models/InvalidTaskFailure';
import { InvalidTaskTransitionFailure } from '../../models/InvalidTaskTransitionFailure';
import { MessageAlreadySentFailure } from '../../models/MessageAlreadySentFailure';
import { NoAssigneeFailure } from '../../models/NoAssigneeFailure';
import { NoPendingPermissionFailure } from '../../models/NoPendingPermissionFailure';
import { PlaybookNotFoundFailure } from '../../models/PlaybookNotFoundFailure';
import type { SpecChange } from '../../models/SpecChange';
import { StaffNotFoundFailure } from '../../models/StaffNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { TaskStartCancelledFailure } from '../../models/TaskStartCancelledFailure';
import { CARRY_ON_LEAD } from '../../models/Teamwork';
import { TriageFailure } from '../../models/TriageFailure';
import { WorkspaceFailure } from '../../models/WorkspaceFailure';
import { CARD_TITLE_MAX } from '../permission-desk/PermissionDesk';
import { CONTINUE_PROMPT, TaskPrompts } from '../task-prompts/TaskPrompts';
import { STEER_PREFIX } from '../task-runner/TaskRunner';
import type { NewTaskInput } from './TasksService';

const models = new TestModels();

const STORAGE = new StorageFailure('disk full');
const NOTES = { name: 'notes.txt', mediaType: 'text/plain', data: 'aGk=' };
const FOR_RITA: NewTaskInput = {
  floorId: 'floor-1',
  prompt: 'Fix the bug',
  target: { kind: 'person', staffId: 'staff-1' },
};
const FOR_DEVELOPERS: NewTaskInput = {
  floorId: 'floor-1',
  prompt: 'Fix the bug',
  target: { kind: 'agentType', agentTypeId: 'software-engineer' },
};

async function loaded(options: Parameters<typeof testOffice>[0] = {}) {
  const office = testOffice(options);
  await office.tasksService.recover();
  return office;
}

describe('TasksService', () => {
  describe('creating a task', () => {
    it('runs a task of a type on any harness on the office’s harness', async () => {
      // Arrange
      const office = await loaded({
        agentTypes: [anAnyHarnessAgentType()],
        settings: { officeHarnessId: 'harness-1' },
      });

      // Act
      const [start] = await office.tasksService.create(FOR_RITA);
      await flush();

      // Assert
      expect(start?.task.harnessId).toBe('harness-1');
    });

    it('gives a task to a person and starts it right away', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const [start] = await office.tasksService.create(FOR_RITA);
      await flush();

      // Assert
      expect({
        start,
        list: office.tasksService.list(),
        prompts: office.runtime.lastSession.prompts,
      }).toEqual({
        start: {
          task: {
            id: 'task-1',
            floorId: 'floor-1',
            staffId: 'staff-1',
            agentTypeId: 'software-engineer',
            harnessId: 'harness-1',
            title: 'Fix the bug',
            prompt: 'Fix the bug',
            runMode: 'manual',
            finishOnItsOwn: true,
            status: 'starting',
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
            turns: 0,
            queuedMessages: [],
            plan: [],
          },
          outcome: 'assigned',
          staffName: 'Rita',
          also: [],
          notStarted: [],
        },
        list: [expect.objectContaining({ id: 'task-1', status: 'working' })],
        prompts: ['Fix the bug'],
      });
    });

    it('posts no notice when someone of the office takes the task or it queues, only when a hire took it', async () => {
      // Arrange
      const office = await loaded({ settings: { maxWorking: 2 } });
      await office.tasksService.create(FOR_RITA);
      await office.tasksService.create({ ...FOR_DEVELOPERS, hireName: 'Zeno' });

      // Act
      await office.tasksService.create(FOR_DEVELOPERS);

      // Assert
      expect(office.events.notices).toEqual([
        expect.objectContaining({
          kind: 'taskOutcome',
          taskId: 'task-2',
          outcome: 'hired',
          staffId: 'hire-1',
          name: 'Zeno',
          agentTypeId: 'software-engineer',
        }),
      ]);
    });

    it('names the task in the background from its prompt', async () => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create({
        ...FOR_RITA,
        prompt: 'Please fix the rounding of VAT on refunds',
      });

      // Act
      await answerOracle(office, 'Refund VAT rounding');

      // Assert
      expect({
        asked: office.oracleRuntime.lastSession.prompts[0]?.startsWith(
          'Name this task in 2 to 5 words',
        ),
        title: office.journal.get('task-1')?.title,
      }).toEqual({ asked: true, title: 'Refund VAT rounding' });
    });

    it('keeps the first line as the title when the model gives no usable name', async () => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);

      // Act
      await answerOracle(office, '**');

      // Assert
      expect(office.journal.get('task-1')?.title).toBe('Fix the bug');
    });

    it('keeps the first line as the title when naming fails or the task is gone', async () => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();

      // Act
      office.oracleRuntime.lastSession.failTurn('rate limited');
      office.journal.remove('task-1');
      await flush();

      // Assert
      expect(office.journal.get('task-1')).toBeUndefined();
    });

    it('uses the chosen run mode, else the agent type default', async () => {
      // Arrange
      const office = await loaded({ agentTypes: [anAgentType({ defaultRunMode: 'streamlined' })] });

      // Act
      const [chosen] = await office.tasksService.create({ ...FOR_RITA, runMode: 'yolo' });
      const [byDefault] = await office.tasksService.create(FOR_RITA);

      // Assert
      expect([chosen?.task.runMode, byDefault?.task.runMode]).toEqual(['yolo', 'streamlined']);
    });

    it('follows its floor’s dial when no run mode is picked, with custom levels and plan first', async () => {
      // Arrange
      const levels = { ...PRESET_LEVELS.balanced, network: 'go' } as const;
      const custom = await loaded({
        floors: [aFloor({ autonomy: { preset: 'custom', levels, planFirst: true } })],
      });
      const preset = await loaded({
        floors: [
          aFloor({
            autonomy: { preset: 'autopilot', levels: PRESET_LEVELS.autopilot, planFirst: false },
          }),
        ],
      });

      // Act
      const [own] = await custom.tasksService.create(FOR_RITA);
      const [named] = await preset.tasksService.create(FOR_RITA);

      // Assert
      expect(
        [own?.task, named?.task].map((task) => [task?.runMode, task?.levels, task?.planFirst]),
      ).toEqual([
        ['manual', levels, true],
        ['yolo', undefined, undefined],
      ]);
    });

    it('follows the preset its type earned on the floor ahead of the floor’s dial', async () => {
      // Arrange
      const office = await loaded({
        floors: [
          aFloor({
            autonomy: { preset: 'careful', levels: PRESET_LEVELS.careful, planFirst: true },
            typeDials: { 'software-engineer': 'balanced' },
          }),
        ],
      });

      // Act
      const [start] = await office.tasksService.create(FOR_RITA);

      // Assert
      expect([start?.task.runMode, start?.task.levels, start?.task.planFirst]).toEqual([
        'streamlined',
        undefined,
        undefined,
      ]);
    });

    it('gives a task for an agent type to someone of the type without work', async () => {
      // Arrange
      const office = await loaded({
        staff: [aStaffMember(), aStaffMember({ id: 'staff-2', name: 'Bruno' })],
      });
      await office.tasksService.create(FOR_RITA);

      // Act
      const [start] = await office.tasksService.create(FOR_DEVELOPERS);

      // Assert
      expect({ staffId: start?.task.staffId, outcome: start?.outcome }).toEqual({
        staffId: 'staff-2',
        outcome: 'assigned',
      });
    });

    it('hires someone, with the name the check showed, when everyone of the type has work', async () => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);

      // Act
      const [start] = await office.tasksService.create({ ...FOR_DEVELOPERS, hireName: 'Zeno' });

      // Assert
      expect({
        staffId: start?.task.staffId,
        outcome: start?.outcome,
        hire: office.staff.find('hire-1'),
      }).toEqual({
        staffId: 'hire-1',
        outcome: 'hired',
        hire: expect.objectContaining({ name: 'Zeno', departmentId: 'dep-1', autoHired: true }),
      });
    });

    it('with hiring off, gives the task to the least busy person, next to their other work', async () => {
      // Arrange
      const office = await loaded({ settings: { autoHire: false } });
      await office.tasksService.create(FOR_RITA);
      await flush();

      // Act
      const [start] = await office.tasksService.create(FOR_DEVELOPERS);
      await flush();

      // Assert
      expect({
        staffId: start?.task.staffId,
        status: office.journal.get('task-2')?.status,
      }).toEqual({
        staffId: 'staff-1',
        status: 'working',
      });
    });

    it('queues a task for the first free one of its type at the limit, and staffs it once there is room', async () => {
      // Arrange
      const office = await loaded({ settings: { maxWorking: 1 } });
      await office.tasksService.create(FOR_RITA);
      await flush();

      // Act
      const [start] = await office.tasksService.create(FOR_DEVELOPERS);
      await flush();
      const whileAtLimit = office.journal.get('task-2');
      office.runtime.sessions[0]!.finishTurn();
      await flush();
      await flush();

      // Assert
      expect({
        outcome: start?.outcome,
        waitedWithoutPerson: whileAtLimit?.staffId,
        status: whileAtLimit?.status,
        after: office.journal.get('task-2'),
      }).toEqual({
        outcome: 'queued',
        waitedWithoutPerson: undefined,
        status: 'queued',
        after: expect.objectContaining({ staffId: 'hire-1', status: 'working' }),
      });
    });
  });

  describe('letting the office decide', () => {
    const AUTO: NewTaskInput = {
      floorId: 'floor-1',
      prompt: 'Implement a snake game',
      target: { kind: 'auto' },
    };
    const tester = anAgentType({ id: 'tester', title: 'Tester', description: 'Tests things' });

    it('reads which agent type fits and names the task', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const creating = office.tasksService.create(AUTO);
      await answerOracle(office, 'type: software-engineer\nname: Snake game\nsplit: no');
      const [start] = await creating;

      // Assert
      expect({
        asked: office.oracleRuntime.requests[0]?.cwd,
        instruction: office.oracleRuntime.sessions[0]?.prompts[0]?.startsWith(
          'An office has these agent types:\n- software-engineer: Builds things',
        ),
        task: start?.task,
        outcome: start?.outcome,
        questions: office.oracleRuntime.sessions.length,
      }).toEqual({
        asked: '/work/orders-api',
        instruction: true,
        task: expect.objectContaining({
          staffId: 'staff-1',
          agentTypeId: 'software-engineer',
          title: 'Snake game',
          prompt: 'Implement a snake game',
        }),
        outcome: 'assigned',
        questions: 1,
      });
    });

    it.each([
      ['shares work out', 'share', true],
      ['works alone', 'alone', false],
    ] as const)(
      'when the office %s, tells the triage to give build work to its planner: %s',
      async (_, teamwork, told) => {
        // Arrange
        const office = await loaded({
          agentTypes: [anAgentType(), anAgentType({ id: 'product-owner', title: 'Product owner' })],
          settings: { teamwork },
        });

        // Act
        const creating = office.tasksService.create(AUTO);
        await answerOracle(office, 'type: software-engineer\nname: Snake game\nsplit: no');
        await creating;

        // Assert
        expect(
          office.oracleRuntime.sessions[0]?.prompts[0]?.includes(
            'goes to product-owner, who settles its requirements',
          ),
        ).toBe(told);
      },
    );

    it('asks the triage as the floor’s lead, and keeps who the lead gave the task to', async () => {
      // Arrange
      const office = await loaded({
        floors: [aFloor({ lead: { staffId: 'staff-2', since: TEST_NOW } })],
        staff: [
          aStaffMember(),
          aStaffMember({ id: 'staff-2', name: 'Marta', agentTypeId: 'tester' }),
        ],
        agentTypes: [anAgentType(), tester],
      });

      // Act
      const creating = office.tasksService.create(AUTO);
      await answerOracle(office, 'type: software-engineer\nname: Snake game\nsplit: no');
      await creating;

      // Assert
      expect({
        instruction: office.oracleRuntime.sessions[0]?.prompts[0]?.startsWith(
          'You are Marta, the lead of the floor "orders-api", and you hand out its work. An office has these agent types',
        ),
        log: office.lead
          .list()
          .map(({ kind, staffId, text, taskTitle }) => ({ kind, staffId, text, taskTitle })),
      }).toEqual({
        instruction: true,
        log: [{ kind: 'gave', staffId: 'staff-1', text: 'Rita', taskTitle: 'Snake game' }],
      });
    });

    it('names the task in the background when the triage gave no name', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const creating = office.tasksService.create(AUTO);
      await answerOracle(office, 'type: software-engineer');
      await creating;
      await answerOracle(office, 'Snake game');

      // Assert
      expect(office.journal.get('task-1')?.title).toBe('Snake game');
    });

    it('gives unrelated pieces of work a task and a lead each', async () => {
      // Arrange
      const office = await loaded({ agentTypes: [anAgentType(), tester] });
      const answer = [
        'type: software-engineer',
        'name: Game and tests',
        'split: no',
        'lead: software-engineer | Snake game | Build the snake game',
        'lead: tester | Login tests | Test the login page',
      ].join('\n');

      // Act
      const creating = office.tasksService.create({
        ...AUTO,
        prompt: 'Build snake and test login',
      });
      await answerOracle(office, answer);
      await answerOracle(office, '0');
      const [start] = await creating;

      // Assert
      expect({
        main: [start?.task.title, start?.task.agentTypeId, start?.task.prompt.split('\n')[0]],
        mainSaysOthers: start?.task.prompt.includes('"Login tests" is other people’s'),
        also: start?.also.map((a) => [
          a.task.title,
          a.task.agentTypeId,
          a.outcome,
          a.task.prompt.split('\n')[0],
        ]),
        notStarted: start?.notStarted,
      }).toEqual({
        main: ['Snake game', 'software-engineer', 'Build the snake game'],
        mainSaysOthers: true,
        also: [['Login tests', 'tester', 'hired', 'Test the login page']],
        notStarted: [],
      });
    });

    it('reports the leads that could not start', async () => {
      // Arrange
      const office = await loaded({
        agentTypes: [anAgentType(), tester],
        settings: { autoHire: false },
      });
      const answer =
        'type: software-engineer\nname: X\nlead: software-engineer | Game | Build it\nlead: tester | Tests | Test it';

      // Act
      const creating = office.tasksService.create(AUTO);
      await answerOracle(office, answer);
      const [start] = await creating;

      // Assert
      expect({ also: start?.also, notStarted: start?.notStarted }).toEqual({
        also: [],
        notStarted: [{ name: 'Tests', failure: new NoAssigneeFailure('tester', 'Tester') }],
      });
    });

    it.each([
      ['type: designer', 'the model named "designer", which is not an agent type here'],
      ['', 'the model gave no answer'],
    ])('fails when the office cannot tell which type fits (%#)', async (answer, reason) => {
      // Arrange
      const office = await loaded();

      // Act
      const creating = office.tasksService.create(AUTO);
      await answerOracle(office, answer);
      const [, failure] = await creating;

      // Assert
      expect(failure).toEqual(new TriageFailure(reason));
    });

    it('asks who takes a request of separate items to start a task for each', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const creating = office.tasksService.create({ ...AUTO, prompt: 'Fix every open bug' });
      await answerOracle(office, 'type: software-engineer\nname: Open bugs\nsplit: bug');
      const [start] = await creating;

      // Assert
      expect(start?.task.prompt).toBe(
        models.teamwork.coordinatorPrompt('Fix every open bug', 'bug'),
      );
    });

    it('neither splits nor leads a task another task started', async () => {
      // Arrange
      const office = await loaded({ agentTypes: [anAgentType(), tester] });
      const answer =
        'type: software-engineer\nname: Item 12\nsplit: bug\nlead: software-engineer | A | Do A\nlead: tester | B | Do B';

      // Act
      const creating = office.tasksService.create({
        ...AUTO,
        prompt: 'Fix item 12',
        maySplit: false,
        startedFrom: 'task-0',
      });
      await answerOracle(office, answer);
      const [start] = await creating;

      // Assert
      expect({
        prompt: start?.task.prompt,
        startedFrom: start?.task.startedFrom,
        also: start?.also,
      }).toEqual({
        prompt: 'Fix item 12',
        startedFrom: 'task-0',
        also: [],
      });
    });

    it('starts a task another task started in a round that took in event content marked, held to careful mode', async () => {
      // Arrange
      const office = await loaded({ agentTypes: [anAgentType()] });

      // Act
      const creating = office.tasksService.create({
        ...AUTO,
        prompt: 'Fix item 12',
        maySplit: false,
        startedFrom: 'task-0',
        eventRound: true,
      });
      await answerOracle(office, 'type: software-engineer\nname: Item 12');
      const [start] = await creating;

      // Assert
      expect(start?.task.eventRound).toBe(true);
    });

    it('keeps who gave the task for the user when the floor director started it', async () => {
      // Arrange
      const office = await loaded({ agentTypes: [anAgentType()] });

      // Act
      const creating = office.tasksService.create({
        ...AUTO,
        prompt: 'Fix the login',
        givenByDirector: { staffId: 'staff-9', name: 'Dora' },
      });
      await answerOracle(office, 'type: software-engineer\nname: Login');
      const [start] = await creating;

      // Assert
      expect(start?.task.givenByDirector).toEqual({ staffId: 'staff-9', name: 'Dora' });
    });

    it('races attempts at the same work on a git floor, each its own task, never split', async () => {
      // Arrange
      const office = await loaded({ floors: [aFloor({ git: { baseBranch: 'main' } })] });
      const answer =
        'type: software-engineer\nname: VAT\nlead: software-engineer | A | Do A\nlead: software-engineer | B | Do B';

      // Act
      const creating = office.tasksService.create({ ...AUTO, prompt: 'Fix the VAT', attempts: 3 });
      await answerOracle(office, answer);
      const [start] = await creating;

      // Assert
      const race = start!.task.race!;
      expect({
        first: [start?.task.prompt, race.attempt, race.of],
        also: start?.also.map(({ task }) => [task.prompt, task.agentTypeId, task.race]),
        notStarted: start?.notStarted,
      }).toEqual({
        first: ['Fix the VAT', 1, 3],
        also: [
          ['Fix the VAT', 'software-engineer', { id: race.id, attempt: 2, of: 3 }],
          ['Fix the VAT', 'software-engineer', { id: race.id, attempt: 3, of: 3 }],
        ],
        notStarted: [],
      });
    });

    it('gives a person’s race attempts to their type, and says which could not start', async () => {
      // Arrange
      const office = await loaded({ floors: [aFloor({ git: { baseBranch: 'main' } })] });
      const assign = office.staffing.assign.bind(office.staffing);
      vi.spyOn(office.staffing, 'assign')
        .mockImplementationOnce(assign)
        .mockImplementationOnce(async (_floorId, target) => {
          expect(target).toEqual({ kind: 'agentType', agentTypeId: 'software-engineer' });
          return Fail(new NoAssigneeFailure('software-engineer', 'Software Engineer'));
        });

      // Act
      const [start] = await office.tasksService.create({ ...FOR_RITA, attempts: 2 });

      // Assert
      expect({
        staff: start?.task.staffId,
        also: start?.also,
        notStarted: start?.notStarted,
      }).toEqual({
        staff: 'staff-1',
        also: [],
        notStarted: [
          { name: '#2', failure: new NoAssigneeFailure('software-engineer', 'Software Engineer') },
        ],
      });
    });

    it('races on a floor without git too, where each attempt works in a copy, and starts one task for one attempt', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const [race, failure] = await office.tasksService.create({ ...FOR_RITA, attempts: 2 });
      const [start] = await office.tasksService.create({ ...FOR_RITA, attempts: 1 });

      // Assert
      expect({
        failure,
        race: race?.task.race?.of,
        single: start?.task.race,
        also: start?.also,
      }).toEqual({
        failure: undefined,
        race: 2,
        single: undefined,
        also: [],
      });
    });

    it('fails when the office has no agent types but one-task ones', async () => {
      // Arrange
      const office = await loaded({ agentTypes: [anAgentType({ id: 'task-1', temporary: true })] });

      // Act
      const [, failure] = await office.tasksService.create(AUTO);

      // Assert
      expect(failure).toEqual(new TriageFailure('the office has no agent types'));
    });

    it('fails when the office has no agent types but the hidden floor director', async () => {
      // Arrange
      const office = await loaded({
        agentTypes: [anAgentType({ id: 'floor-director', hidden: true })],
      });

      // Act
      const [, failure] = await office.tasksService.create(AUTO);

      // Assert
      expect(failure).toEqual(new TriageFailure('the office has no agent types'));
    });

    it('does not choose among agent types tasks only proposed', async () => {
      // Arrange
      const office = await loaded({
        agentTypes: [
          anAgentType({ id: 'writer', proposal: { taskId: 'task-9', taskTitle: 'Grow' } }),
        ],
      });

      // Act
      const [, failure] = await office.tasksService.create(AUTO);

      // Assert
      expect(failure).toEqual(new TriageFailure('the office has no agent types'));
    });

    it('reports a storage failure when reading the agent types', async () => {
      // Arrange
      const office = await loaded();
      office.agentTypes.failOn('list', STORAGE);

      // Act
      const [, failure] = await office.tasksService.create(AUTO);

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  describe('following a playbook', () => {
    const PLAYBOOK = `---
name: check-and-fix
title: Check and fix
description: A tester checks, a developer fixes.
floors: folder
---
## Check
Who: tester

Find what is broken.

## Fix
Who: software-engineer
`;
    const tester = anAgentType({ id: 'tester', title: 'Tester' });

    async function withPlaybook(text = PLAYBOOK) {
      const office = await loaded({
        agentTypes: [anAgentType(), tester],
        staff: [
          aStaffMember(),
          aStaffMember({ id: 'staff-2', name: 'Tess', agentTypeId: 'tester' }),
        ],
      });
      await office.playbookLibrary.add(text);
      return office;
    }

    it('gives the task to its first step’s type, briefed with the playbook and its step', async () => {
      // Arrange
      const office = await withPlaybook();

      // Act
      const [start] = await office.tasksService.create({
        ...FOR_DEVELOPERS,
        playbookId: 'check-and-fix',
      });
      await flush();

      // Assert
      expect({
        task: start?.task,
        playbook: start?.task.playbook,
        prompt: office.runtime.lastSession.prompts[0],
      }).toEqual({
        task: expect.objectContaining({ staffId: 'staff-2', agentTypeId: 'tester' }),
        playbook: models.playbookRules.startPlaybook(office.playbookLibrary.get('check-and-fix')!),
        prompt: expect.stringContaining(
          'Fix the bug\n\nThis task follows the playbook “Check and fix”',
        ),
      });
    });

    it('refuses a playbook the library does not have', async () => {
      // Arrange
      const office = await withPlaybook();

      // Act
      const [, failure] = await office.tasksService.create({
        ...FOR_DEVELOPERS,
        playbookId: 'gone',
      });

      // Assert
      expect(failure).toEqual(new PlaybookNotFoundFailure('gone'));
    });

    it('lets the office choose among the playbooks for the floor, asking before it reads the type', async () => {
      // Arrange
      const office = await withPlaybook();

      // Act
      const creating = office.tasksService.create({
        ...FOR_DEVELOPERS,
        target: { kind: 'auto' },
        playbookId: 'auto',
      });
      await answerOracle(office, 'check-and-fix');
      const [start] = await creating;

      // Assert
      expect({
        asked: office.oracleRuntime.requests[0]?.cwd,
        instruction: office.oracleRuntime.sessions[0]?.prompts[0],
        task: start?.task,
      }).toEqual({
        asked: '/work/orders-api',
        instruction: expect.stringContaining(
          '- check-and-fix: Check and fix. A tester checks, a developer fixes.',
        ),
        task: expect.objectContaining({
          agentTypeId: 'tester',
          playbook: expect.objectContaining({ step: 0 }),
        }),
      });
    });

    it('follows none when the office finds none fits, or cannot answer', async () => {
      // Arrange
      const office = await withPlaybook();

      // Act
      const none = office.tasksService.create({ ...FOR_DEVELOPERS, playbookId: 'auto' });
      await answerOracle(office, 'none');
      const [first] = await none;
      const failing = office.tasksService.create({ ...FOR_DEVELOPERS, playbookId: 'auto' });
      await flush();
      office.oracleRuntime.lastSession.failTurn('rate limited');
      const [second] = await failing;

      // Assert
      expect(
        [first?.task, second?.task].map((task) => [task?.agentTypeId, task?.playbook]),
      ).toEqual([
        ['software-engineer', undefined],
        ['software-engineer', undefined],
      ]);
    });

    it('asks nothing when no playbook is for the floor', async () => {
      // Arrange
      const office = await withPlaybook(PLAYBOOK.replace('floors: folder', 'floors: git'));

      // Act
      const [start] = await office.tasksService.create({ ...FOR_DEVELOPERS, playbookId: 'auto' });

      await flush();

      // Assert
      expect({
        task: start?.task.playbook,
        asked: office.oracleRuntime.requests.map((request) => request.cwd),
      }).toEqual({ task: undefined, asked: ['/work/orders-api'] });
    });
  });

  describe('cancelling a start', () => {
    it('cancels while the office reads the task, and forgets the start', async () => {
      // Arrange
      const office = await loaded();
      const creating = office.tasksService.create({
        floorId: 'floor-1',
        prompt: 'Snake',
        target: { kind: 'auto' },
        startId: 'start-1',
      });
      await flush();

      // Act
      const cancelled = office.tasksService.cancelStart('start-1');
      const [, failure] = await creating;

      // Assert
      expect({
        cancelled,
        failure,
        again: office.tasksService.cancelStart('start-1'),
        tasks: office.tasksService.list(),
      }).toEqual({
        cancelled: true,
        failure: new TaskStartCancelledFailure('start-1'),
        again: false,
        tasks: [],
      });
    });

    it('cancels before the task is saved', async () => {
      // Arrange
      const office = await loaded();
      const creating = office.tasksService.create({ ...FOR_RITA, startId: 'start-1' });

      // Act
      office.tasksService.cancelStart('start-1');
      const [, failure] = await creating;

      // Assert
      expect({ failure, tasks: office.tasksService.list() }).toEqual({
        failure: new TaskStartCancelledFailure('start-1'),
        tasks: [],
      });
    });

    it('cannot cancel a start it does not know', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const cancelled = office.tasksService.cancelStart('nope');

      // Assert
      expect(cancelled).toBe(false);
    });
  });

  describe('checking staffing', () => {
    it('shows who would take a task given to an agent type', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const [result] = await office.tasksService.check(
        'floor-1',
        { kind: 'agentType', agentTypeId: 'software-engineer' },
        'Zeno',
      );

      // Assert
      expect(result?.check.decision).toEqual({ kind: 'assign', staff: aStaffMember() });
    });

    it('shows who would take it without a hire name', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const [result] = await office.tasksService.check('floor-1', {
        kind: 'person',
        staffId: 'staff-1',
      });

      // Assert
      expect(result?.check.decision).toEqual({ kind: 'assign', staff: aStaffMember() });
    });
  });

  describe('#markNotFromConsole', () => {
    it('writes a mark into the task’s conversation', async () => {
      // Arrange
      const office = await loaded({ tasks: [aTask({ status: 'idle' })] });

      // Act
      office.tasksService.markNotFromConsole('task-1');

      // Assert
      const [entries] = await office.tasksService.transcript('task-1');
      expect(entries?.map((entry) => entry.kind)).toEqual(['unpaired']);
    });
  });

  describe('happy path', () => {
    it('marks interrupted work as stopped when the office opens again', async () => {
      const office = await loaded({
        tasks: [aTask({ status: 'working' }), aTask({ id: 'task-2', status: 'idle' })],
      });

      const [entries] = await office.tasksService.transcript('task-1');

      expect(office.tasksService.list().map((t) => [t.status, t.interruptedAt])).toEqual([
        ['stopped', TEST_NOW],
        ['idle', undefined],
      ]);
      expect(entries).toEqual([
        {
          kind: 'notice',
          id: 'entry-1',
          severity: 'warning',
          text: 'office:interrupted',
          at: TEST_NOW,
        },
      ]);
    });

    it('makes the packet a turn that ended before a restart never got, for a task of the user’s own', async () => {
      // Arrange
      const office = testOffice({
        reviews: true,
        tasks: [
          aTask({ status: 'idle' }),
          aTask({ id: 'task-2', status: 'idle', recap: 'The conversation up to there' }),
          aTask({ id: 'task-3', status: 'idle', turnInterrupted: true }),
          aTask({ id: 'task-4', status: 'idle', needsReply: [{ text: 'Docs?', options: [] }] }),
          aTask({ id: 'task-5', status: 'idle', parentTaskId: 'task-9' }),
        ],
      });

      // Act
      await office.tasksService.recover();
      await vi.waitFor(() => expect(office.journal.get('task-1')!.review).toBeDefined());

      // Assert
      expect(
        office.tasksService.list().map((task) => [task.id, task.review?.summary !== undefined]),
      ).toEqual([
        ['task-1', true],
        ['task-2', false],
        ['task-3', false],
        ['task-4', false],
        ['task-5', false],
      ]);
    });

    it('asks the user what a recovered turn’s reply asks, instead of making it a packet', async () => {
      // Arrange
      const office = testOffice({ reviews: true, tasks: [aTask({ status: 'idle', turns: 1 })] });
      await office.journal.load();
      office.journal.addEntry('task-1', { kind: 'user', text: 'Fix the bug' });
      office.journal.addEntry('task-1', { kind: 'agent', text: 'Shall I also update the docs?' });

      // Act
      await office.tasksService.recover();
      await answerOracle(office, 'ask: Update the docs too?');
      await vi.waitFor(() => expect(office.journal.get('task-1')!.needsReply).toBeDefined());

      // Assert
      const tasks = office.tasksService.list();
      expect(new TaskStates().displayStateOf(tasks[0]!, { tasks })).toEqual({
        state: 'needsYou',
        need: 'question',
      });
    });

    it('ships a recovered turn of a task that finishes on its own once its check passes', async () => {
      // Arrange
      const office = testOffice({
        reviews: true,
        tasks: [
          aTask({
            status: 'idle',
            turns: 1,
            finishOnItsOwn: true,
            copy: { taskId: 'task-1', source: '/work/orders-api', path: '/office/task-1/copy' },
          }),
        ],
      });
      await office.rules.load();
      await office.rules.add({ kind: 'check', title: 'Build', text: 'npm run build' });
      office.checks.prints('built');
      office.copies.changed = [{ path: 'README.md', change: 'changed' }];

      // Act
      await office.tasksService.recover();
      await vi.waitFor(() => expect(office.journal.get('task-1')!.status).toBe('closed'));

      // Assert
      expect({
        outcome: office.journal.get('task-1')!.outcome,
        ran: office.checks.calls.length,
      }).toEqual({
        outcome: 'delivered',
        ran: 1,
      });
    });

    it('sends a message to an idle task on its live session', async () => {
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();
      office.runtime.lastSession.finishTurn();
      await flush();

      await office.tasksService.send('task-1', ' and the docs ');
      await flush();

      expect(office.runtime.lastSession.prompts).toEqual(['Fix the bug', 'and the docs']);
    });

    it.each<Task['status']>(['idle', 'stopped', 'failed'])(
      'resumes a %s task without a live session to send a message',
      async (status) => {
        const office = await loaded({ tasks: [aTask({ status, sessionId: 'old' })] });

        await office.tasksService.send('task-1', 'and the docs');
        await flush();

        expect(office.runtime.requests[0]!.resumeSessionId).toBe('old');
        expect(office.runtime.lastSession.prompts).toEqual(['and the docs']);
      },
    );

    it.each<Task['status']>(['idle', 'stopped'])(
      'holds a message for a %s task at the limit, and sends it once there is room',
      async (status) => {
        // Arrange
        const office = await loaded({
          settings: { maxWorking: 1 },
          staff: [aStaffMember(), aStaffMember({ id: 'staff-2', name: 'Joan' })],
          tasks: [aTask({ id: 'held', staffId: 'staff-2', status, sessionId: 'old' })],
        });
        await office.tasksService.create(FOR_RITA);
        await flush();

        // Act
        await office.tasksService.send('held', 'and the docs');
        await flush();
        const whileAtLimit = office.journal.get('held')!;
        const sessionsWhileAtLimit = office.runtime.sessions.length;
        office.runtime.sessions[0]!.finishTurn();
        await flush();
        await flush();

        // Assert
        expect({
          status: whileAtLimit.status,
          held: whileAtLimit.queuedMessages,
          sessionsWhileAtLimit,
          after: office.journal.get('held')!.status,
          prompts: office.runtime.lastSession.prompts,
        }).toEqual({
          status,
          held: ['and the docs'],
          sessionsWhileAtLimit: 1,
          after: 'working',
          prompts: ['and the docs'],
        });
      },
    );

    it('takes back a message held at the limit, so no turn starts when there is room', async () => {
      // Arrange
      const office = await loaded({
        settings: { maxWorking: 1 },
        staff: [aStaffMember(), aStaffMember({ id: 'staff-2', name: 'Joan' })],
        tasks: [aTask({ id: 'held', staffId: 'staff-2', status: 'idle', sessionId: 'old' })],
      });
      await office.tasksService.create(FOR_RITA);
      await flush();
      await office.tasksService.send('held', 'and the docs');

      // Act
      const [, failure] = office.tasksService.unqueue('held', 0, 'and the docs');
      office.runtime.sessions[0]!.finishTurn();
      await flush();
      await flush();

      // Assert
      expect({
        failure,
        held: office.journal.get('held')!.queuedMessages,
        status: office.journal.get('held')!.status,
        sessions: office.runtime.sessions.length,
      }).toEqual({ failure: undefined, held: [], status: 'idle', sessions: 1 });
    });

    it('sends a message at the limit at once when the task’s person already works', async () => {
      // Arrange
      const office = await loaded({
        settings: { maxWorking: 1 },
        tasks: [aTask({ id: 'other', status: 'idle', sessionId: 'old' })],
      });
      await office.tasksService.create(FOR_RITA);
      await flush();

      // Act
      await office.tasksService.send('other', 'and the docs');
      await flush();

      // Assert
      expect(office.runtime.lastSession.prompts).toEqual(['and the docs']);
    });

    it('makes a queued task the next to start', async () => {
      // Arrange
      const office = await loaded({
        settings: { maxWorking: 1 },
        staff: ['staff-1', 'staff-2', 'staff-3'].map((id) => aStaffMember({ id })),
        tasks: [
          aTask({ id: 'first', staffId: 'staff-1', createdAt: '2026-12-11T08:00:00.000Z' }),
          aTask({ id: 'older', staffId: 'staff-2', createdAt: '2026-12-11T09:00:00.000Z' }),
          aTask({ id: 'later', staffId: 'staff-3', createdAt: '2026-12-11T09:30:00.000Z' }),
        ],
      });
      await flush();

      // Act
      const [, failure] = await office.tasksService.prioritise('later');
      office.runtime.sessions[0]!.finishTurn();
      await flush();

      // Assert
      expect({
        failure,
        later: office.journal.get('later')!.status,
        older: office.journal.get('older')!.status,
      }).toEqual({ failure: undefined, later: 'working', older: 'queued' });
    });

    it('makes only a queued task the next to start', async () => {
      // Arrange
      const office = await loaded({ tasks: [aTask({ status: 'idle' })] });

      // Act
      const results = await Promise.all([
        office.tasksService.prioritise('task-1'),
        office.tasksService.prioritise('nope'),
      ]);

      // Assert
      expect(results.map(([, failure]) => failure)).toEqual([
        new InvalidTaskTransitionFailure('task-1', 'idle', 'prioritise'),
        new TaskNotFoundFailure('nope'),
      ]);
    });

    it('queues a message while the task is working', async () => {
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();

      await office.tasksService.send('task-1', 'and the docs');

      expect(office.journal.get('task-1')!.queuedMessages).toEqual(['and the docs']);
    });

    it('takes back a queued message, so it never goes', async () => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();
      await office.tasksService.send('task-1', 'and the docs');

      // Act
      const [, failure] = office.tasksService.unqueue('task-1', 0, 'and the docs');

      // Assert
      expect({ failure, queued: office.journal.get('task-1')!.queuedMessages }).toEqual({
        failure: undefined,
        queued: [],
      });
    });

    it('refuses to take back a message that was already sent', async () => {
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();

      const [, failure] = office.tasksService.unqueue('task-1', 0, 'gone');

      expect(failure).toEqual(new MessageAlreadySentFailure('task-1'));
    });

    it('refuses to take back a message of an unknown task', async () => {
      const office = await loaded();

      const [, failure] = office.tasksService.unqueue('nope', 0, 'x');

      expect(failure).toEqual(new TaskNotFoundFailure('nope'));
    });

    it('answers a raised hand', async () => {
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();
      const decision = office.runtime.lastSession.requestPermission({
        id: 'p1',
        title: 'Run tests',
        toolKind: 'execute',
        options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
      });
      await flush();

      const card = office.journal.get('task-1')!.pendingPermission!.id;

      const [, failure] = office.tasksService.answer('task-1', card, 'ok');

      expect(failure).toBeUndefined();
      expect(await decision).toEqual({ outcome: 'selected', optionId: 'ok' });
    });

    it('marks a cut title as cut in the note passed on with the answer', async () => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();
      const title = 'a'.repeat(CARD_TITLE_MAX + 1);
      void office.runtime.lastSession.requestPermission({
        id: 'p1',
        title,
        toolKind: 'execute',
        options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
      });
      await flush();
      const card = office.journal.get('task-1')!.pendingPermission!.id;

      // Act
      office.tasksService.answer('task-1', card, 'ok', 'fine');
      await flush();

      // Assert
      expect(office.journal.get('task-1')!.queuedMessages).toEqual([
        `[A note with my answer to “${title.slice(0, CARD_TITLE_MAX)}…”] fine`,
      ]);
    });

    it('passes a note given with the answer on as the person’s next message', async () => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();
      void office.runtime.lastSession.requestPermission({
        id: 'p1',
        title: 'Run tests',
        toolKind: 'execute',
        options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
      });
      await flush();

      const card = office.journal.get('task-1')!.pendingPermission!.id;

      // Act
      office.tasksService.answer('task-1', card, 'ok', '  only the unit ones ');
      await flush();

      // Assert
      expect(office.journal.get('task-1')!.queuedMessages).toEqual([
        '[A note with my answer to “Run tests”] only the unit ones',
      ]);
    });

    describe('attachments', () => {
      const shot = { name: 'shot.png', mediaType: 'image/png', data: 'aGk=' };

      it('sends a new task’s attachments with its first message', async () => {
        // Arrange
        const office = await loaded();

        // Act
        await office.tasksService.create({ ...FOR_RITA, attachments: [shot] });
        await flush();

        // Assert
        expect(office.runtime.lastSession.contents[0]).toContainEqual({
          type: 'image',
          mimeType: 'image/png',
          data: 'aGk=',
        });
      });

      it('keeps a new task’s attachments under its floor before the task is saved, and its first turn takes them', async () => {
        // Arrange
        const office = await loaded();
        const place = { floorId: 'floor-1', taskId: 'task-1' };
        const keep = office.attachments.keep.bind(office.attachments);
        const seen: { place: unknown; saved: boolean; kept: number }[] = [];
        vi.spyOn(office.attachments, 'keep').mockImplementation(async (at, attachments) => {
          const result = await keep(at, attachments);
          seen.push({
            place: at,
            saved: office.journal.get(at.taskId) !== undefined,
            kept: office.attachments.keptFor(at).length,
          });
          return result;
        });

        // Act
        await office.tasksService.create({ ...FOR_RITA, attachments: [shot] });
        await flush();

        // Assert
        expect({ seen, left: office.attachments.keptFor(place) }).toEqual({
          seen: [{ place, saved: false, kept: 1 }],
          left: [],
        });
      });

      it('sends a message’s attachments with it, and a steer’s with it', async () => {
        // Arrange
        const office = await loaded();
        await office.tasksService.create(FOR_RITA);
        await flush();

        // Act
        await office.tasksService.steer('task-1', 'Look at this', [shot]);
        await flush();
        office.runtime.lastSession.finishTurn();
        await flush();
        await office.tasksService.send('task-1', 'And this', [shot]);
        await flush();

        // Assert
        expect(office.runtime.lastSession.contents.map((content) => content.length)).toEqual([
          1, 2, 2,
        ]);
      });

      it.each([
        [
          'a new task',
          (office: Awaited<ReturnType<typeof loaded>>, attachments: (typeof shot)[]) =>
            office.tasksService.create({ ...FOR_RITA, attachments }),
        ],
        [
          'a message',
          (office: Awaited<ReturnType<typeof loaded>>, attachments: (typeof shot)[]) =>
            office.tasksService.send('task-1', 'hi', attachments),
        ],
        [
          'a steer',
          (office: Awaited<ReturnType<typeof loaded>>, attachments: (typeof shot)[]) =>
            office.tasksService.steer('task-1', 'hi', attachments),
        ],
      ])('refuses attachments over the limits on %s', async (_case, act) => {
        // Arrange
        const office = await loaded({ tasks: [aTask({ status: 'working' })] });

        // Act
        const [, failure] = await act(
          office,
          Array.from({ length: 21 }, () => shot),
        );

        // Assert
        expect(failure).toEqual(
          new InvalidTaskFailure('A message can have at most 20 attachments.'),
        );
      });

      it.each([
        [
          'a new task',
          (office: Awaited<ReturnType<typeof loaded>>) =>
            office.tasksService.create({ ...FOR_RITA, attachments: [shot] }),
        ],
        [
          'a steer',
          (office: Awaited<ReturnType<typeof loaded>>) =>
            office.tasksService.steer('task-1', 'hi', [shot]),
        ],
        [
          'a message',
          (office: Awaited<ReturnType<typeof loaded>>) =>
            office.tasksService.send('task-1', 'hi', [shot]),
        ],
      ])('reports attachments it cannot keep for %s', async (_case, act) => {
        // Arrange
        const office = await loaded({ tasks: [aTask({ status: 'working' })] });
        office.attachments.failOn('keep');

        // Act
        const [, failure] = await act(office);

        // Assert
        expect(failure).toBeInstanceOf(StorageFailure);
      });
    });

    it('interrupts a task, leaving it idle with its person', async () => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();

      // Act
      const [, failure] = await office.tasksService.interrupt('task-1');
      await flush();

      // Assert
      expect({ failure, status: office.journal.get('task-1')!.status }).toEqual({
        failure: undefined,
        status: 'idle',
      });
    });

    it('waits for the user’s message after an interrupt with none, until its next turn starts', async () => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();
      const shown = () => {
        const tasks = office.tasksService.list();
        return new TaskStates().displayStateOf(tasks[0]!, { tasks });
      };

      // Act
      await office.tasksService.interrupt('task-1');
      await flush();
      const interrupted = { marked: office.journal.get('task-1')!.turnInterrupted, shown: shown() };
      await office.tasksService.send('task-1', 'Carry on');
      await flush();
      const sent = { marked: office.journal.get('task-1')!.turnInterrupted, shown: shown() };

      // Assert
      expect({ interrupted, sent }).toEqual({
        interrupted: { marked: true, shown: { state: 'needsYou', need: 'message' } },
        sent: { marked: undefined, shown: { state: 'working' } },
      });
    });

    it('steers a working task, and sends a plain message to one that is not working', async () => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();

      // Act
      await office.tasksService.steer('task-1', '  Use the other API ');
      await flush();
      office.runtime.lastSession.finishTurn();
      await flush();
      await office.tasksService.steer('task-1', 'Thanks');
      await flush();

      // Assert
      expect(office.runtime.lastSession.prompts).toEqual([
        'Fix the bug',
        `${STEER_PREFIX} Use the other API`,
        'Thanks',
      ]);
    });

    it('queues a message sent now to a task waiting on a card before its turn', async () => {
      // Arrange
      const office = await loaded();
      office.runtime.controls = { ...office.runtime.controls, currentModeId: 'plan' };
      office.runtime.holdMode = true;
      await office.tasksService.create(FOR_RITA);
      await flush();
      const session = office.runtime.lastSession;
      void session.requestPermission({
        id: 'ask-1',
        title: 'Run the tests',
        toolKind: 'execute',
        options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
      });
      await flush();
      session.finishMode();
      await flush();

      // Act
      const [, failure] = await office.tasksService.steer('task-1', 'Use the other API');

      // Assert
      expect({ failure, queued: office.journal.get('task-1')?.queuedMessages }).toEqual({
        failure: undefined,
        queued: ['Use the other API'],
      });
    });

    it.each([
      ['an unknown task', 'nope', 'hi', TaskNotFoundFailure],
      ['an empty message', 'task-1', '  ', InvalidTaskFailure],
    ])('refuses to steer %s', async (_case, taskId, text, failureType) => {
      // Arrange
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);

      // Act
      const [, failure] = await office.tasksService.steer(taskId, text);

      // Assert
      expect(failure).toBeInstanceOf(failureType);
    });

    it.each([
      ['working', false],
      ['waiting on a raised hand', true],
    ])(
      'keeps a steer’s attachments for a task %s, and says when it cannot',
      async (_case, raiseHand) => {
        // Arrange
        const office = await loaded();
        await office.tasksService.create(FOR_RITA);
        await flush();
        if (raiseHand) {
          void office.runtime.lastSession.requestPermission({
            id: 'p1',
            title: 'Run',
            toolKind: 'execute',
            options: [],
          });
          await flush();
        }
        office.attachments.failOn('keep');

        // Act
        const [, failure] = await office.tasksService.steer('task-1', 'hi', []);

        // Assert
        expect({ failure, status: office.journal.get('task-1')!.status }).toEqual({
          failure: expect.any(StorageFailure),
          status: raiseHand ? 'waiting' : 'working',
        });
      },
    );

    it('refuses to interrupt an unknown task', async () => {
      // Arrange
      const office = await loaded();

      // Act
      const [, failure] = await office.tasksService.interrupt('nope');

      // Assert
      expect(failure).toBeInstanceOf(TaskNotFoundFailure);
    });

    it('stops, restarts and closes a task', async () => {
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();

      await office.tasksService.stop('task-1');
      await flush();
      const stopped = office.journal.get('task-1')!.status;
      await office.tasksService.restart('task-1');
      await flush();
      const restartedPrompts = [...office.runtime.lastSession.prompts];
      office.runtime.lastSession.finishTurn();
      await flush();
      await office.tasksService.close('task-1');

      expect(stopped).toBe('stopped');
      expect(restartedPrompts).toEqual(['Fix the bug', CONTINUE_PROMPT]);
      expect(office.journal.get('task-1')!.status).toBe('closed');
    });

    it('pauses a repeat when the user stops its task, and leaves it when the stop is refused', async () => {
      // Arrange
      const repeat = {
        instruction: 'Check',
        everySeconds: 600,
        paused: false,
        runs: 1,
        quietRuns: 0,
        nextRunAt: TEST_NOW,
      };
      const office = await loaded({
        tasks: [
          aTask({ id: 'task-1', status: 'idle', repeat }),
          aTask({ id: 'task-2', status: 'idle', repeat: { ...repeat, paused: true } }),
          aTask({ id: 'task-3', status: 'closed', repeat }),
        ],
      });
      const alreadyPaused = office.journal.get('task-2');

      // Act
      await office.tasksService.stop('task-1');
      await office.tasksService.stop('task-2');
      const [, refused] = await office.tasksService.stop('task-3');

      // Assert
      expect({
        paused: office.journal.get('task-1')?.repeat,
        alreadyPaused: office.journal.get('task-2')?.repeat === alreadyPaused?.repeat,
        refused: refused?.constructor.name,
        untouched: office.journal.get('task-3')?.repeat,
      }).toEqual({
        paused: { instruction: 'Check', everySeconds: 600, paused: true, runs: 1, quietRuns: 0 },
        alreadyPaused: true,
        refused: 'InvalidTaskTransitionFailure',
        untouched: repeat,
      });
    });

    describe('with sub-tasks', () => {
      const team = (lead: Task['status'], subs: Task['status'][]) =>
        loaded({
          staff: [aStaffMember(), aStaffMember({ id: 'staff-2', name: 'Bruno' })],
          tasks: [
            aTask({ id: 'task-1', status: lead }),
            ...subs.map((status, i) =>
              aTask({ id: `sub-${i + 1}`, staffId: 'staff-2', status, parentTaskId: 'task-1' }),
            ),
            aTask({ id: 'sub-done', staffId: 'staff-2', status: 'closed', parentTaskId: 'task-1' }),
          ],
        });
      const statuses = (office: ReturnType<typeof testOffice>) =>
        office.journal.all().map((task) => [task.id, task.status]);

      it('stops the task with its sub-tasks, and closes one still waiting for room', async () => {
        // Arrange
        const office = await loaded({
          staff: [aStaffMember(), aStaffMember({ id: 'staff-2', name: 'Bruno' })],
        });
        await office.tasksService.create(FOR_RITA);
        await flush();
        const sub = (id: string, status: Task['status']) =>
          office.journal.save(aTask({ id, staffId: 'staff-2', status, parentTaskId: 'task-1' }));
        sub('sub-1', 'queued');
        sub('sub-2', 'idle');
        sub('sub-3', 'stopped');

        // Act
        await office.tasksService.stop('task-1');
        await flush();

        // Assert
        expect(statuses(office)).toEqual([
          ['task-1', 'stopped'],
          ['sub-1', 'closed'],
          ['sub-2', 'stopped'],
          ['sub-3', 'stopped'],
        ]);
      });

      it('stops only the sub-tasks of a task waiting for its colleagues', async () => {
        // Arrange
        const office = await team('idle', ['idle']);

        // Act
        const [, failure] = await office.tasksService.stop('task-1');

        // Assert
        expect({ failure, statuses: statuses(office).slice(0, 2) }).toEqual({
          failure: undefined,
          statuses: [
            ['task-1', 'idle'],
            ['sub-1', 'stopped'],
          ],
        });
      });

      it('restarts the task with its stopped sub-tasks, telling it they carry on', async () => {
        // Arrange
        const office = await team('stopped', ['stopped', 'failed']);

        // Act
        await office.tasksService.restart('task-1');
        await flush();

        // Assert
        expect(office.runtime.sessions.map((session) => session.prompts[0])).toEqual([
          'Fix the bug',
          'Fix the bug',
          'Fix the bug',
        ]);
        expect(
          statuses(office)
            .slice(0, 3)
            .map(([, status]) => status),
        ).toEqual(['working', 'working', 'working']);
      });

      it('tells a restarted task with its own session that its colleagues carry on', async () => {
        // Arrange
        const office = await loaded({
          staff: [aStaffMember(), aStaffMember({ id: 'staff-2', name: 'Bruno' })],
        });
        await office.tasksService.create(FOR_RITA);
        await flush();
        office.journal.save(
          aTask({ id: 'sub-1', staffId: 'staff-2', status: 'stopped', parentTaskId: 'task-1' }),
        );
        await office.tasksService.stop('task-1');
        await flush();

        // Act
        await office.tasksService.restart('task-1');
        await flush();

        // Assert
        expect(office.runtime.sessions[0]?.prompts).toEqual(['Fix the bug', CARRY_ON_LEAD]);
      });

      it('leaves the sub-tasks open when the task cannot close', async () => {
        // Arrange
        const office = await team('idle', ['idle']);
        office.journal.save({ ...office.journal.get('task-1')!, status: 'working' });

        // Act
        const [, failure] = await office.tasksService.close('task-1');

        // Assert
        expect({
          failure: failure?.constructor.name,
          sub: office.journal.get('sub-1')?.status,
        }).toEqual({
          failure: 'InvalidTaskTransitionFailure',
          sub: 'idle',
        });
      });

      it('closes the task and its open sub-tasks', async () => {
        // Arrange
        const office = await team('idle', ['working', 'queued']);

        // Act
        await office.tasksService.close('task-1');

        // Assert
        expect(statuses(office).map(([, status]) => status)).toEqual([
          'closed',
          'closed',
          'closed',
          'closed',
        ]);
      });

      describe('the intended change to the floor’s spec', () => {
        const change = (id: string): SpecChange => ({
          id,
          floorId: 'floor-1',
          deltas: [],
          marks: [],
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        });

        describe('happy path', () => {
          it('lets the change of a packet closed by hand go, so it is never written later', async () => {
            // Arrange
            const office = testOffice({
              tasks: [
                aTask({
                  status: 'idle',
                  review: { since: TEST_NOW, summary: 'Done.', checks: [] },
                }),
              ],
              specChanges: [change('task-1')],
            });
            await office.journal.load();
            await office.specChanges.load();

            // Act
            await office.tasksService.close('task-1');
            const applied = await office.specChanges.apply(aTask({ status: 'idle' }), true);

            // Assert
            expect({ of: office.specChanges.of('task-1'), applied }).toEqual({
              of: undefined,
              applied: undefined,
            });
          });

          it('keeps the change of a followed pull request for when it ends', async () => {
            // Arrange
            const office = testOffice({
              tasks: [aTask({ status: 'idle', following: { since: TEST_NOW } })],
              specChanges: [change('task-1')],
            });
            await office.journal.load();
            await office.specChanges.load();

            // Act
            await office.tasksService.close('task-1');

            // Assert
            expect(office.specChanges.of('task-1')?.id).toBe('task-1');
          });
        });
      });

      it('sets the run mode of the task and of all its open sub-tasks, however deep, leaving the closed ones be', async () => {
        // Arrange
        const office = await team('working', ['working', 'idle']);
        office.journal.save(
          aTask({ id: 'sub-sub', staffId: 'staff-2', status: 'working', parentTaskId: 'sub-1' }),
        );

        // Act
        await office.tasksService.setRunMode('task-1', 'streamlined');

        // Assert
        expect(office.journal.all().map((task) => [task.id, task.runMode])).toEqual([
          ['task-1', 'streamlined'],
          ['sub-1', 'streamlined'],
          ['sub-2', 'streamlined'],
          ['sub-done', 'manual'],
          ['sub-sub', 'streamlined'],
        ]);
      });
    });

    it('changes the run mode and model', async () => {
      const office = await loaded();
      await office.tasksService.create(FOR_RITA);
      await flush();

      await office.tasksService.setRunMode('task-1', 'plan');
      await office.tasksService.setModel('task-1', 'sonnet');
      await office.tasksService.setEffort('task-1', 'high');

      expect(office.runtime.lastSession.modes).toEqual(['plan']);
      expect(office.runtime.lastSession.models).toEqual(['sonnet']);
      expect(office.runtime.lastSession.efforts).toEqual(['high']);
    });

    it.each([
      ['the office’s setting when the user leaves it', {}, { finishOnItsOwn: false }, undefined],
      ['what the user chose as it starts', { finishOnItsOwn: false }, {}, undefined],
      [
        'what the user chose over the office’s setting',
        { finishOnItsOwn: true },
        { finishOnItsOwn: false },
        true,
      ],
    ] as const)('finishes a new task on its own by %s', async (_, chosen, settings, finishes) => {
      // Arrange
      const office = await loaded({ settings });

      // Act
      const [start] = await office.tasksService.create({ ...FOR_RITA, ...chosen });

      // Assert
      expect(start?.task.finishOnItsOwn).toBe(finishes);
    });

    it('lets the user change whether a task finishes on its own', async () => {
      // Arrange
      const office = await loaded({ tasks: [aTask({ status: 'idle' })] });

      // Act
      office.tasksService.setFinishOnItsOwn('task-1', true);
      const on = office.journal.get('task-1')?.finishOnItsOwn;
      office.tasksService.setFinishOnItsOwn('task-1', false);

      // Assert
      expect({ on, off: office.journal.get('task-1')?.finishOnItsOwn }).toEqual({
        on: true,
        off: undefined,
      });
    });
  });

  describe('a message while a session is being replaced', () => {
    /** A working task whose person changed: its turn ended with a queued message, and the old session is still closing. */
    async function replacing(way: 'queued' | 'steered') {
      const office = await loaded();
      const [start] = await office.tasksService.create(FOR_RITA);
      await flush();
      const taskId = start!.task.id;
      const old = office.runtime.lastSession;
      old.holdClose = true;
      await office.runner.recycle('staff-1');
      if (way === 'queued') {
        await office.tasksService.send(taskId, 'First');
        old.finishTurn();
      } else {
        await office.tasksService.steer(taskId, 'First');
      }
      await flush();
      return { office, taskId, old };
    }

    it.each(['queued', 'steered'] as const)(
      'queues it, and the new session gets it once, after the %s one that replaced the session',
      async (way) => {
        // Arrange
        const { office, taskId, old } = await replacing(way);

        // Act
        await office.tasksService.send(taskId, 'Second');
        const during = {
          sessions: office.runtime.sessions.length,
          queued: office.journal.get(taskId)!.queuedMessages,
        };
        old.finishClose();
        await flush();
        const replacement = office.runtime.lastSession;
        replacement.finishTurn();
        await flush();
        replacement.finishTurn();
        await flush();

        // Assert
        expect({
          during,
          sessions: office.runtime.sessions.length,
          old: old.prompts.length,
          replacement: replacement.prompts.map((prompt) => /First|Second/.exec(prompt)?.[0]),
          queued: office.journal.get(taskId)!.queuedMessages,
          status: office.journal.get(taskId)!.status,
        }).toEqual({
          during: { sessions: 1, queued: ['Second'] },
          sessions: 2,
          old: 1,
          replacement: ['First', 'Second'],
          queued: [],
          status: 'idle',
        });
      },
    );

    it.each([
      ['queued', 'once the old session has closed'],
      ['steered', 'once the old session has closed'],
      ['queued', 'before the old session has closed'],
      ['steered', 'before the old session has closed'],
    ] as const)(
      'holds a stop made then, and sends the %s message ahead of one sent %s',
      async (way, when) => {
        // Arrange
        const { office, taskId, old } = await replacing(way);
        await office.tasksService.stop(taskId);
        if (when === 'once the old session has closed') {
          old.finishClose();
          await flush();
        }

        // Act
        await office.tasksService.send(taskId, 'Second');
        old.finishClose();
        await flush();

        // Assert
        const next = office.runtime.lastSession.prompts.join('');
        expect({
          status: office.journal.get(taskId)!.status,
          open: office.runtime.sessions.filter((session) => !session.closed).length,
          prompted: office.runtime.sessions.flatMap((session) => session.prompts).length,
          order: next.match(/First|Second/g),
          queued: office.journal.get(taskId)!.queuedMessages,
        }).toEqual({
          status: 'working',
          open: 1,
          prompted: 2,
          order: ['First', 'Second'],
          queued: [],
        });
      },
    );

    it('leaves no session open for a task stopped then', async () => {
      // Arrange
      const { office, taskId, old } = await replacing('queued');

      // Act
      await office.tasksService.stop(taskId);
      old.finishClose();
      await flush();

      // Assert
      expect({
        status: office.journal.get(taskId)!.status,
        live: office.runner.hasSession(taskId),
        open: office.runtime.sessions.filter((session) => !session.closed).length,
        prompted: office.runtime.sessions.flatMap((session) => session.prompts).length,
      }).toEqual({ status: 'stopped', live: false, open: 0, prompted: 1 });
    });

    it('holds a stop made then when you restart it before the old session has closed', async () => {
      // Arrange
      const { office, taskId, old } = await replacing('queued');
      await office.tasksService.stop(taskId);

      // Act
      await office.tasksService.restart(taskId);
      old.finishClose();
      await flush();

      // Assert
      expect({
        status: office.journal.get(taskId)!.status,
        open: office.runtime.sessions.filter((session) => !session.closed).length,
        prompted: office.runtime.sessions.flatMap((session) => session.prompts).length,
        first: office.runtime.lastSession.prompts.join('').includes('First'),
      }).toEqual({ status: 'working', open: 1, prompted: 2, first: true });
    });

    it('sends a file sent then with its own message, not with the one before', async () => {
      // Arrange
      const { office, taskId, old } = await replacing('queued');

      // Act
      await office.tasksService.send(taskId, 'Second', [NOTES]);
      old.finishClose();
      await flush();
      office.runtime.lastSession.finishTurn();
      await flush();

      // Assert
      expect(
        office.runtime.lastSession.prompts.map((prompt) => prompt.includes('notes.txt')),
      ).toEqual([false, true]);
    });

    it('keeps nothing of the message when the task is closed then', async () => {
      // Arrange
      const { office, taskId, old } = await replacing('queued');

      // Act
      await office.runner.dismiss(taskId);
      old.finishClose();
      await flush();
      const [transcript] = await office.journal.transcript(taskId);

      // Assert
      expect({
        said: transcript!.some((entry) => entry.kind === 'user' && entry.text === 'First'),
        live: office.runner.hasSession(taskId),
        open: office.runtime.sessions.filter((session) => !session.closed).length,
      }).toEqual({ said: false, live: false, open: 0 });
    });
  });

  describe('a message around the end of a turn', () => {
    /** A task whose first turn runs, or has just ended with its checkpoint still being taken. */
    async function running() {
      const office = await loaded();
      const [start] = await office.tasksService.create(FOR_RITA);
      await flush();
      const taskId = start!.task.id;
      office.checkpoints.holding = true;
      return { office, taskId, old: office.runtime.lastSession };
    }

    /** Lets the checkpoint be taken, and ends each turn that follows. */
    async function settle(office: Awaited<ReturnType<typeof running>>['office']) {
      office.checkpoints.holding = false;
      office.checkpoints.release();
      await flush();
      while (office.runtime.lastSession.turnRunning) {
        office.runtime.lastSession.finishTurn();
        await flush();
      }
    }

    /** What the sessions opened after the first were prompted with, by the words that matter. */
    function since(office: Awaited<ReturnType<typeof running>>['office']) {
      return office.runtime.sessions
        .slice(1)
        .flatMap((session) => session.prompts)
        .map((prompt) => prompt.match(/First|Second/g));
    }

    it('answers one sent after an edit, while the checkpoint is taken, in a new session', async () => {
      // Arrange
      const { office, taskId, old } = await running();
      await office.runner.recycle('staff-1');
      old.finishTurn();
      await flush();

      // Act
      await office.tasksService.send(taskId, 'First');
      await flush();
      await settle(office);

      // Assert
      expect({
        old: old.prompts.length,
        since: since(office),
        status: office.journal.get(taskId)!.status,
      }).toEqual({ old: 1, since: [['First']], status: 'idle' });
    });

    it('sends one that cut the turn short, after an edit while the checkpoint is taken', async () => {
      // Arrange
      const { office, taskId, old } = await running();
      await office.tasksService.steer(taskId, 'First');
      await flush();

      // Act
      await office.runner.recycle('staff-1');
      await settle(office);

      // Assert
      expect({
        old: [old.prompts.length, old.closed],
        since: since(office),
        status: office.journal.get(taskId)!.status,
      }).toEqual({ old: [1, true], since: [['First']], status: 'idle' });
    });

    it('keeps a queued message ahead of one sent after an edit while the checkpoint is taken', async () => {
      // Arrange
      const { office, taskId, old } = await running();
      await office.tasksService.send(taskId, 'First');
      old.finishTurn();
      await flush();

      // Act
      await office.runner.recycle('staff-1');
      await office.tasksService.send(taskId, 'Second');
      await flush();
      await settle(office);

      // Assert
      expect({ old: old.prompts.length, since: since(office) }).toEqual({
        old: 1,
        since: [['First', 'Second']],
      });
    });

    it('sends one sent after a plain interrupt once the checkpoint is taken', async () => {
      // Arrange
      const { office, taskId, old } = await running();
      await office.tasksService.interrupt(taskId);
      await flush();

      // Act
      await office.tasksService.send(taskId, 'First');
      await settle(office);

      // Assert
      expect(old.prompts.map((prompt) => prompt.includes('First'))).toEqual([false, true]);
    });

    it('closes a task with one still queued as its turn ends, and starts no other turn', async () => {
      // Arrange
      const { office, taskId, old } = await running();
      old.finishTurn();
      await flush();
      await office.tasksService.send(taskId, 'First');

      // Act
      const [, failure] = await Promise.all([
        office.tasksService.close(taskId),
        (async () => office.checkpoints.release())(),
      ]).then(([closed]) => closed);
      await flush();

      // Assert
      expect({
        failure,
        status: office.journal.get(taskId)!.status,
        queued: office.journal.get(taskId)!.queuedMessages,
        prompted: office.runtime.sessions.flatMap((session) => session.prompts).length,
        closed: old.closed,
      }).toEqual({
        failure: undefined,
        status: 'closed',
        queued: [],
        prompted: 1,
        closed: true,
      });
    });

    it('sends one sent after a stop while the checkpoint is taken', async () => {
      // Arrange
      const { office, taskId, old } = await running();
      old.finishTurn();
      await flush();
      await office.tasksService.stop(taskId);

      // Act
      await office.tasksService.send(taskId, 'First');
      await settle(office);

      // Assert
      expect({
        prompts: old.prompts.map((prompt) => prompt.includes('First')),
        status: office.journal.get(taskId)!.status,
      }).toEqual({ prompts: [false, true], status: 'idle' });
    });

    it('keeps the session of a task restarted and edited while the old turn’s checkpoint is taken', async () => {
      // Arrange
      const { office, taskId, old } = await running();
      old.finishTurn();
      await flush();
      await office.tasksService.stop(taskId);
      await office.tasksService.restart(taskId);
      await flush();
      await office.runner.recycle('staff-1');
      const current = office.runtime.lastSession;

      // Act
      office.checkpoints.release();
      await flush();

      // Assert
      expect({
        closed: current.closed,
        live: office.runner.hasSession(taskId),
        status: office.journal.get(taskId)!.status,
      }).toEqual({ closed: false, live: true, status: 'working' });
    });
  });

  describe('a task restarted while the old turn’s checkpoint is taken', () => {
    it('stays busy while the new turn ends, once the old one has', async () => {
      // Arrange
      const office = await loaded();
      const [start] = await office.tasksService.create(FOR_RITA);
      await flush();
      const taskId = start!.task.id;
      const session = office.runtime.lastSession;
      office.checkpoints.holding = true;
      session.finishTurn();
      await flush();
      await office.tasksService.stop(taskId);
      await office.tasksService.restart(taskId);
      await flush();
      session.finishTurn();
      await flush();

      // Act
      office.checkpoints.releaseOne();
      await flush();

      // Assert
      expect(office.runner.isBusy(taskId)).toBe(true);
    });
  });

  describe('a conversation rewritten while the task is held up', () => {
    const REWRITES = ['rewound', 'started fresh'] as const;
    type Rewrite = (typeof REWRITES)[number];
    type Office = Awaited<ReturnType<typeof loaded>>;

    /** A task at rest after one turn, which can be rewound to. */
    async function rested() {
      const office = await loaded();
      const [start] = await office.tasksService.create(FOR_RITA);
      await flush();
      const taskId = start!.task.id;
      office.runtime.lastSession.finishTurn();
      await flush();
      return { office, taskId, turn: office.checkpoints.taken[0]!.label };
    }

    /** The same with a message's session still opening, stopped by the user. */
    async function stoppedWhileOpening() {
      const { office, taskId, turn } = await rested();
      await office.runner.recycle('staff-1');
      office.runtime.holdOpen = true;
      await office.tasksService.send(taskId, 'First');
      await flush();
      await office.tasksService.stop(taskId);
      return { office, taskId, turn };
    }

    function open(office: Office) {
      office.runtime.holdOpen = false;
      office.runtime.finishOpen();
    }

    function rewrite(office: Office, way: Rewrite, taskId: string, turn: string) {
      return way === 'rewound'
        ? office.rewind.rewind(taskId, turn)
        : office.fresh.startFresh(taskId);
    }

    async function outcome(office: Office, taskId: string, since: number) {
      const [transcript] = await office.journal.transcript(taskId);
      const prompts = office.runtime.sessions.slice(since).flatMap((session) => session.prompts);
      return {
        prompts: prompts.map((prompt) => ({
          words: prompt.match(/First|Second|Third/g),
          file: prompt.includes('notes.txt'),
        })),
        said: transcript!.flatMap((entry) =>
          entry.kind === 'user' ? (entry.text.match(/First|Second|Third/g) ?? []) : [],
        ),
        status: office.journal.get(taskId)!.status,
        queued: office.journal.get(taskId)!.queuedMessages,
      };
    }

    const SECOND_ONCE = {
      prompts: [{ words: ['Second'], file: true }],
      said: ['Second'],
      status: 'working',
      queued: [],
    };

    it.each(REWRITES)(
      'sends one queued before it was %s once, after it, with its file',
      async (way) => {
        // Arrange
        const { office, taskId, turn } = await stoppedWhileOpening();
        await office.tasksService.send(taskId, 'Second', [NOTES]);
        const since = office.runtime.sessions.length;

        // Act
        const rewriting = rewrite(office, way, taskId, turn);
        open(office);
        const [, failure] = await rewriting;
        await flush();

        // Assert
        expect({ failure, ...(await outcome(office, taskId, since)) }).toEqual({
          failure: undefined,
          ...SECOND_ONCE,
        });
      },
    );

    it.each(REWRITES)('sends one sent while it waits to be %s once, after it', async (way) => {
      // Arrange
      const { office, taskId, turn } = await stoppedWhileOpening();
      const since = office.runtime.sessions.length;
      const rewriting = rewrite(office, way, taskId, turn);
      await flush();

      // Act
      await office.tasksService.send(taskId, 'Second', [NOTES]);
      open(office);
      const [, failure] = await rewriting;
      await flush();

      // Assert
      expect({ failure, ...(await outcome(office, taskId, since)) }).toEqual({
        failure: undefined,
        ...SECOND_ONCE,
      });
    });

    it.each([
      ['rewound', 'before'],
      ['started fresh', 'before'],
      ['rewound', 'after'],
      ['started fresh', 'after'],
    ] as const)(
      'runs one turn for a restart pressed to be %s, %s it was asked',
      async (way, when) => {
        // Arrange
        const { office, taskId, turn } = await stoppedWhileOpening();
        const since = office.runtime.sessions.length;
        if (when === 'before') await office.tasksService.restart(taskId);
        const rewriting = rewrite(office, way, taskId, turn);
        if (when === 'after') await office.tasksService.restart(taskId);

        // Act
        open(office);
        const [, failure] = await rewriting;
        await flush();
        const [entries] = await office.journal.transcript(taskId);

        // Assert
        const next = office.runtime.sessions.slice(since).flatMap((session) => session.prompts);
        expect({
          failure,
          turns: next.length,
          described: next[0]?.includes('Fix the bug'),
          closed: office.runtime.lastSession.closed,
          status: office.journal.get(taskId)!.status,
          rewritten: entries!.some(
            (entry) => entry.kind === 'notice' && /office:(rewound|started-fresh)/.test(entry.text),
          ),
        }).toEqual({
          failure: undefined,
          turns: 1,
          described: true,
          closed: false,
          status: 'working',
          rewritten: true,
        });
      },
    );

    it.each(REWRITES)(
      'changes nothing when the task is active by the time it is to be %s',
      async (way) => {
        // Arrange
        const { office, taskId, turn } = await stoppedWhileOpening();
        await office.tasksService.send(taskId, 'Second');
        const rewriting = rewrite(office, way, taskId, turn);
        office.journal.save({ ...office.journal.get(taskId)!, status: 'working' });
        const [before] = await office.journal.transcript(taskId);

        // Act
        open(office);
        const [, failure] = await rewriting;
        const [entries] = await office.journal.transcript(taskId);

        // Assert
        expect({
          failure: failure?.constructor.name,
          restored: office.checkpoints.restored,
          dropped: office.checkpoints.dropped,
          kept: entries!.slice(0, before!.length),
          queued: office.journal.get(taskId)!.queuedMessages,
          checkpoints: office.journal.get(taskId)!.checkpoints?.length,
        }).toEqual({
          failure: way === 'rewound' ? 'InvalidRewindFailure' : 'InvalidFreshStartFailure',
          restored: [],
          dropped: [],
          kept: before,
          queued: ['Second'],
          checkpoints: 1,
        });
      },
    );

    it.each(REWRITES)(
      'says the task is gone when its floor closed before it could be %s',
      async (way) => {
        // Arrange
        const { office, taskId, turn } = await stoppedWhileOpening();
        const rewriting = rewrite(office, way, taskId, turn);
        await office.floorsService.close('floor-1');

        // Act
        open(office);
        const [, failure] = await rewriting;

        // Assert
        expect(failure?.constructor.name).toBe('TaskNotFoundFailure');
      },
    );

    it.each(REWRITES)(
      'shows no card for what the old session asks while the task is %s',
      async (way) => {
        // Arrange
        const { office, taskId, turn } = await rested();
        const old = office.runtime.lastSession;
        old.holdClose = true;
        const rewriting = rewrite(office, way, taskId, turn);
        await flush();

        // Act
        const decision = await old.requestPermission({
          id: 'late',
          title: 'Run the tests',
          toolKind: 'execute',
          options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
        });
        old.finishClose();
        await rewriting;

        // Assert
        expect({ decision, card: office.journal.get(taskId)!.pendingPermission }).toEqual({
          decision: { outcome: 'cancelled' },
          card: undefined,
        });
      },
    );

    it.each(REWRITES)('is refused when the task is closed before it is %s', async (way) => {
      // Arrange
      const { office, taskId, turn } = await stoppedWhileOpening();
      const rewriting = rewrite(office, way, taskId, turn);
      await office.runner.dismiss(taskId);

      // Act
      open(office);
      const [, failure] = await rewriting;

      // Assert
      expect({
        failure: failure?.constructor.name,
        restored: office.checkpoints.restored,
        status: office.journal.get(taskId)!.status,
      }).toEqual({
        failure: way === 'rewound' ? 'InvalidRewindFailure' : 'InvalidFreshStartFailure',
        restored: [],
        status: 'closed',
      });
    });

    it('lets the task go when the files cannot be restored, and what was queued still goes', async () => {
      // Arrange
      const { office, taskId, turn } = await stoppedWhileOpening();
      await office.tasksService.send(taskId, 'Second');
      const since = office.runtime.sessions.length;
      const failure = new WorkspaceFailure('busy');
      vi.spyOn(office.checkpoints, 'restore').mockResolvedValueOnce(Fail(failure));

      // Act
      const rewinding = office.rewind.rewind(taskId, turn);
      open(office);
      const [, refused] = await rewinding;
      await flush();

      // Assert
      const next = office.runtime.sessions.slice(since).flatMap((session) => session.prompts);
      expect({
        refused,
        words: next.map((prompt) => prompt.match(/First|Second/g)),
        queued: office.journal.get(taskId)!.queuedMessages,
      }).toEqual({ refused: failure, words: [['First', 'Second']], queued: [] });
    });

    it.each([
      ['rewound', 'rewound'],
      ['rewound', 'started fresh'],
      ['started fresh', 'rewound'],
      ['started fresh', 'started fresh'],
    ] as const)(
      'takes two at once, %s then %s, one after the other, and then what was queued',
      async (first, second) => {
        // Arrange
        const { office, taskId, turn } = await stoppedWhileOpening();
        await office.tasksService.send(taskId, 'Second', [NOTES]);
        const since = office.runtime.sessions.length;

        // Act
        const both = Promise.all([
          rewrite(office, first, taskId, turn),
          rewrite(office, second, taskId, turn),
        ]);
        open(office);
        const [[, one], [, other]] = await both;
        await flush();

        // Assert
        expect({ one, other, ...(await outcome(office, taskId, since)) }).toEqual({
          one: undefined,
          // Starting fresh leaves no turn to rewind to.
          other:
            first === 'started fresh' && second === 'rewound'
              ? new InvalidRewindFailure('That turn has no checkpoint.')
              : undefined,
          ...SECOND_ONCE,
        });
      },
    );

    /** A task whose second turn has ended, or been cut short, with its checkpoint still being taken. */
    async function ending() {
      const { office, taskId, turn } = await rested();
      await office.tasksService.send(taskId, 'First');
      await flush();
      office.checkpoints.holding = true;
      return { office, taskId, turn, session: office.runtime.lastSession };
    }

    it.each(['queued', 'sent at once'] as const)(
      'is rewound once the turn’s checkpoint is taken, and then gets what was %s',
      async (way) => {
        // Arrange
        const { office, taskId, turn, session } = await ending();
        if (way === 'queued') {
          await office.tasksService.send(taskId, 'Second', [NOTES]);
          session.finishTurn();
        } else {
          await office.tasksService.steer(taskId, 'Second', [NOTES]);
        }
        await flush();
        const since = office.runtime.sessions.length;

        // Act
        const rewinding = office.rewind.rewind(taskId, turn);
        await flush();
        const early = office.checkpoints.restored.length;
        office.checkpoints.holding = false;
        office.checkpoints.release();
        const [, failure] = await rewinding;
        await flush();
        const now = await outcome(office, taskId, since);

        // Assert
        expect({
          early,
          failure,
          prompts: now.prompts,
          queued: now.queued,
          checkpoints: office.journal.get(taskId)!.checkpoints?.map((each) => each.entryId),
        }).toEqual({
          early: 0,
          failure: undefined,
          prompts: [{ words: ['Second'], file: true }],
          queued: [],
          checkpoints: [turn],
        });
      },
    );
  });

  describe('a card and a conversation that goes', () => {
    const ASKED = {
      id: 'request-1',
      title: 'Run the tests',
      toolKind: 'execute',
      options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
    } as const;

    it('leaves no card when the task is stopped while the agent asks before its turn', async () => {
      // Arrange
      const office = await loaded();
      office.runtime.controls = { ...office.runtime.controls, currentModeId: 'plan' };
      office.runtime.holdMode = true;
      const [start] = await office.tasksService.create(FOR_RITA);
      await flush();
      const taskId = start!.task.id;
      const session = office.runtime.lastSession;
      const decision = session.requestPermission(ASKED);
      await flush();
      const card = office.journal.get(taskId)!.pendingPermission!.id;

      // Act
      await office.tasksService.stop(taskId);
      session.finishMode();
      await flush();
      const [, late] = office.tasksService.answer(taskId, card, 'ok');

      // Assert
      expect({
        decision: await decision,
        status: office.journal.get(taskId)!.status,
        card: office.journal.get(taskId)!.pendingPermission,
        late: late?.constructor.name,
        closed: session.closed,
        prompts: session.prompts,
      }).toEqual({
        decision: { outcome: 'cancelled' },
        status: 'stopped',
        card: undefined,
        late: 'NoPendingPermissionFailure',
        closed: true,
        prompts: [],
      });
    });

    it('refuses to interrupt a task that asks before its turn, leaving its card to be answered', async () => {
      // Arrange
      const office = await loaded();
      office.runtime.controls = { ...office.runtime.controls, currentModeId: 'plan' };
      office.runtime.holdMode = true;
      const [start] = await office.tasksService.create(FOR_RITA);
      await flush();
      const taskId = start!.task.id;
      const session = office.runtime.lastSession;
      const decision = session.requestPermission(ASKED);
      await flush();
      const card = office.journal.get(taskId)!.pendingPermission!.id;

      // Act
      const [, refused] = await office.tasksService.interrupt(taskId);
      office.tasksService.answer(taskId, card, 'ok');
      session.finishMode();
      await flush();

      // Assert
      expect({
        refused: refused?.constructor.name,
        decision: await decision,
        status: office.journal.get(taskId)!.status,
        prompts: session.prompts.length,
      }).toEqual({
        refused: 'InvalidTaskTransitionFailure',
        decision: { outcome: 'selected', optionId: 'ok' },
        status: 'working',
        prompts: 1,
      });
    });

    it.each(['rewound', 'started fresh'] as const)(
      'leaves no card, shown or in line, once a stopped task is %s',
      async (way) => {
        // Arrange
        const office = await loaded();
        const [start] = await office.tasksService.create(FOR_RITA);
        await flush();
        const taskId = start!.task.id;
        office.runtime.lastSession.finishTurn();
        await flush();
        await office.tasksService.send(taskId, 'Second');
        await flush();
        const session = office.runtime.lastSession;
        const shown = session.requestPermission(ASKED);
        const inLine = session.requestPermission({ ...ASKED, id: 'request-2' });
        await flush();
        const card = office.journal.get(taskId)!.pendingPermission!.id;
        await office.tasksService.stop(taskId);
        await flush();

        // Act
        const [, failure] =
          way === 'rewound'
            ? await office.rewind.rewind(taskId, office.checkpoints.taken[0]!.label)
            : await office.fresh.startFresh(taskId);
        const [, late] = office.tasksService.answer(taskId, card, 'ok');

        // Assert
        expect({
          failure,
          decisions: await Promise.all([shown, inLine]),
          card: office.journal.get(taskId)!.pendingPermission,
          late: late?.constructor.name,
          closed: session.closed,
        }).toEqual({
          failure: undefined,
          decisions: [{ outcome: 'cancelled' }, { outcome: 'cancelled' }],
          card: undefined,
          late: 'NoPendingPermissionFailure',
          closed: true,
        });
      },
    );
  });

  describe('a sub-task dismissed as its turn is about to start', () => {
    it('starts no turn and leaves nothing marked as busy', async () => {
      // Arrange
      const office = await loaded({
        tasks: [
          aTask({ id: 'task-1', status: 'idle' }),
          aTask({ id: 'sub-1', status: 'idle', parentTaskId: 'task-1' }),
        ],
      });
      // The prompt is put together after the start's last check: a dismissal here falls in the gap before the turn.
      const promptFor = vi.spyOn(TaskPrompts.prototype, 'promptFor').mockImplementationOnce(() => {
        void office.runner.dismiss('sub-1');
        return 'Carry on';
      });

      // Act
      const [, failure] = await office.runner.start('sub-1', { kind: 'message', text: 'Carry on' });
      await flush();
      promptFor.mockRestore();

      // Assert
      expect({
        failure,
        status: office.journal.get('sub-1')!.status,
        prompted: office.runtime.sessions.flatMap((session) => session.prompts),
        busy: office.runner.isBusy('sub-1'),
        live: office.runner.hasSession('sub-1'),
      }).toEqual({
        failure: undefined,
        status: 'closed',
        prompted: [],
        busy: false,
        live: false,
      });
    });
  });

  describe('a message to a task with no session', () => {
    /** A task at rest whose session closed, as after an office restart. */
    async function sessionless() {
      const office = await loaded();
      const [start] = await office.tasksService.create(FOR_RITA);
      await flush();
      const taskId = start!.task.id;
      office.runtime.lastSession.finishTurn();
      await flush();
      await office.runner.rewriting(taskId, (forget) => forget());
      return { office, taskId };
    }

    it('goes ahead of the next one when its session failed to open', async () => {
      // Arrange
      const { office, taskId } = await sessionless();
      office.runtime.nextFailure = new HarnessUnavailableFailure('fake', 'gone');
      await office.tasksService.send(taskId, 'First', [NOTES]);
      await flush();

      // Act
      await office.tasksService.send(taskId, 'Second');
      await flush();

      // Assert
      const [prompt] = office.runtime.lastSession.prompts;
      expect({
        order: prompt?.match(/First|Second/g),
        file: prompt?.includes('notes.txt'),
      }).toEqual({ order: ['First', 'Second'], file: true });
    });

    it('opens the session again when its person is edited while a held message’s file is placed', async () => {
      // Arrange
      const { office, taskId } = await sessionless();
      office.runtime.nextFailure = new HarnessUnavailableFailure('fake', 'gone');
      await office.tasksService.send(taskId, 'First', [NOTES]);
      await flush();
      const since = office.runtime.sessions.length;
      const stage = office.attachments.stage.bind(office.attachments);
      vi.spyOn(office.attachments, 'stage').mockImplementationOnce(async (folder, files) => {
        const staged = await stage(folder, files);
        const [person] = await office.staff.get('staff-1');
        await office.staff.save({ ...person!, modelId: 'sonnet' });
        await office.runner.recycle('staff-1');
        return staged;
      });

      // Act
      await office.tasksService.send(taskId, 'Second');
      await flush();

      // Assert
      expect(
        office.runtime.sessions.slice(since).map((session) => ({
          closed: session.closed,
          prompts: session.prompts.map((prompt) => [
            prompt.match(/First|Second/g),
            prompt.includes('notes.txt'),
          ]),
        })),
      ).toEqual([
        { closed: true, prompts: [] },
        { closed: false, prompts: [[['First', 'Second'], true]] },
      ]);
    });

    it('keeps one queued behind it when the session failed to open', async () => {
      // Arrange
      const { office, taskId } = await sessionless();
      office.runtime.nextFailure = new HarnessUnavailableFailure('fake', 'gone');
      await Promise.all([
        office.tasksService.send(taskId, 'First'),
        office.tasksService.send(taskId, 'Second'),
      ]);
      await flush();

      // Act
      await office.tasksService.send(taskId, 'Third');
      await flush();

      // Assert
      expect(office.runtime.lastSession.prompts.join('').match(/First|Second|Third/g)).toEqual([
        'First',
        'Second',
        'Third',
      ]);
    });

    it('goes ahead of the next one when it was stopped while its session opened', async () => {
      // Arrange
      const { office, taskId } = await sessionless();
      office.runtime.holdOpen = true;
      await office.tasksService.send(taskId, 'First');
      await flush();
      await office.tasksService.stop(taskId);
      office.runtime.holdOpen = false;
      office.runtime.finishOpen();
      await flush();

      // Act
      await office.tasksService.send(taskId, 'Second');
      await flush();

      // Assert
      expect(office.runtime.lastSession.prompts.join('').match(/First|Second/g)).toEqual([
        'First',
        'Second',
      ]);
    });

    it('sends one sent before the stopped one’s session has opened, after it', async () => {
      // Arrange
      const { office, taskId } = await sessionless();
      office.runtime.holdOpen = true;
      await office.tasksService.send(taskId, 'First');
      await flush();
      await office.tasksService.stop(taskId);

      // Act
      await office.tasksService.send(taskId, 'Second');
      office.runtime.holdOpen = false;
      office.runtime.finishOpen();
      await flush();

      // Assert
      expect({
        order: office.runtime.lastSession.prompts.join('').match(/First|Second/g),
        queued: office.journal.get(taskId)!.queuedMessages,
      }).toEqual({ order: ['First', 'Second'], queued: [] });
    });

    it('forgets a stop whose session then failed to open', async () => {
      // Arrange
      const { office, taskId } = await sessionless();
      office.runtime.holdOpen = true;
      await office.tasksService.send(taskId, 'First');
      await flush();
      await office.tasksService.stop(taskId);
      office.runtime.nextFailure = new HarnessUnavailableFailure('fake', 'gone');
      office.runtime.holdOpen = false;
      office.runtime.finishOpen();
      await flush();

      // Act
      await office.tasksService.send(taskId, 'Second');
      await flush();

      // Assert
      expect({
        order: office.runtime.lastSession.prompts.join('').match(/First|Second/g),
        status: office.journal.get(taskId)!.status,
      }).toEqual({ order: ['First', 'Second'], status: 'working' });
    });

    it.each(['idle', 'stopped'] as const)(
      'takes two sent at the same instant to a task that is %s, in order',
      async (status) => {
        // Arrange
        const { office, taskId } = await sessionless();
        if (status === 'stopped') await office.tasksService.stop(taskId);

        // Act
        await Promise.all([
          office.tasksService.send(taskId, 'First'),
          office.tasksService.send(taskId, 'Second'),
        ]);
        await flush();
        office.runtime.lastSession.finishTurn();
        await flush();

        // Assert
        expect(
          office.runtime.lastSession.prompts.map((prompt) => prompt.match(/First|Second/g)),
        ).toEqual([['First'], ['Second']]);
      },
    );

    it('drops one that failed to open once the conversation is rewritten', async () => {
      // Arrange
      const { office, taskId } = await sessionless();
      office.runtime.nextFailure = new HarnessUnavailableFailure('fake', 'gone');
      await office.tasksService.send(taskId, 'First');
      await flush();
      await office.runner.rewriting(taskId, (forget) => forget());

      // Act
      await office.tasksService.send(taskId, 'Second');
      await flush();

      // Assert
      expect(office.runtime.lastSession.prompts.join('').match(/First|Second/g)).toEqual([
        'Second',
      ]);
    });

    it('drops one still opening when the conversation is rewritten', async () => {
      // Arrange
      const { office, taskId } = await sessionless();
      office.runtime.holdOpen = true;
      await office.tasksService.send(taskId, 'First');
      await flush();
      await office.tasksService.stop(taskId);
      const forgotten = office.runner.rewriting(taskId, (forget) => forget());
      office.runtime.holdOpen = false;
      office.runtime.finishOpen();
      await forgotten;

      // Act
      await office.tasksService.send(taskId, 'Second');
      await flush();

      // Assert
      expect(office.runtime.lastSession.prompts.join('').match(/First|Second/g)).toEqual([
        'Second',
      ]);
    });

    it('refuses one whose task closes while its files are kept', async () => {
      // Arrange
      const { office, taskId } = await sessionless();

      // Act
      const sending = office.tasksService.send(taskId, 'First', [NOTES]);
      await office.runner.dismiss(taskId);
      const [, failure] = await sending;

      // Assert
      expect({ failure, queued: office.journal.get(taskId)!.queuedMessages }).toEqual({
        failure: expect.any(InvalidTaskTransitionFailure),
        queued: [],
      });
    });

    it('keeps one stopped while its run mode is set, after it followed a turn', async () => {
      // Arrange
      const office = await loaded();
      const [start] = await office.tasksService.create(FOR_RITA);
      await flush();
      const taskId = start!.task.id;
      await office.runner.recycle('staff-1');
      await office.tasksService.send(taskId, 'First');
      office.runtime.controls = { ...office.runtime.controls, currentModeId: 'plan' };
      office.runtime.holdMode = true;
      office.runtime.lastSession.finishTurn();
      await flush();
      await office.tasksService.stop(taskId);
      office.runtime.holdMode = false;
      office.runtime.lastSession.finishMode();
      await flush();

      // Act
      await office.tasksService.send(taskId, 'Second');
      await flush();

      // Assert
      expect(office.runtime.lastSession.prompts.join('').match(/First|Second/g)).toEqual([
        'First',
        'Second',
      ]);
    });
  });

  describe('what you do to a task', () => {
    it('counts the touch before the work starts, and a review round on a packet or a send-back', async () => {
      // Arrange
      const packet = { since: TEST_NOW, summary: 'Done.', checks: [] };
      const office = await loaded({
        tasks: [
          aTask({ status: 'stopped', review: packet }),
          aTask({ id: 'task-2', status: 'idle' }),
        ],
      });
      let seen: Task | undefined;

      // Act
      await office.tasksService.byYou('task-1', async () => {
        seen = office.tasksService.list()[0];
        return office.tasksService.send('task-1', 'Tighten the tests');
      });
      await office.tasksService.byYou('task-2', async () => Ok(undefined), true);
      await flush();

      // Assert
      expect({
        seen: [seen?.touches, seen?.reviewRounds],
        counted: office.tasksService.list().map((task) => [task.touches, task.reviewRounds]),
      }).toEqual({
        seen: [1, 1],
        counted: [
          [1, 1],
          [1, 1],
        ],
      });
    });

    it('takes the touch back when what you did did not go through, and counts nothing on a task gone', async () => {
      // Arrange
      const office = await loaded({
        tasks: [
          aTask({ status: 'idle', touches: 2, reviewRounds: 1 }),
          aTask({ id: 'task-2', status: 'idle' }),
        ],
      });

      // Act
      const [, refused] = await office.tasksService.byYou('task-1', () =>
        office.tasksService.send('task-1', ' '),
      );
      await office.tasksService.byYou('task-2', () => office.tasksService.send('task-2', ''));
      const [, gone] = await office.tasksService.byYou('nope', () =>
        office.tasksService.send('nope', 'hi'),
      );

      // Assert
      expect({
        refused: refused?.name,
        gone: gone?.name,
        counted: office.tasksService.list().map((task) => [task.touches, task.reviewRounds]),
      }).toEqual({
        refused: 'InvalidTaskFailure',
        gone: 'TaskNotFoundFailure',
        counted: [
          [2, 1],
          [undefined, undefined],
        ],
      });
    });
  });

  describe('error handling', () => {
    it('keeps making the packets left open after one fails at start-up, and notes the one that failed', async () => {
      // Arrange
      const office = testOffice({
        reviews: true,
        tasks: [aTask({ status: 'idle' }), aTask({ id: 'task-2', status: 'idle' })],
      });
      const turnEnded = office.review.turnEnded.bind(office.review);
      vi.spyOn(office.review, 'turnEnded').mockImplementation(async (task) => {
        if (task.id === 'task-1') throw new Error('the disk went away');
        await turnEnded(task);
      });

      // Act
      const [, failure] = await office.tasksService.recover();
      await vi.waitFor(() => expect(office.journal.get('task-2')!.review).toBeDefined());
      const [entries] = await office.tasksService.transcript('task-1');

      // Assert
      expect({ failure, review: office.journal.get('task-1')!.review, entries }).toEqual({
        failure: undefined,
        review: undefined,
        entries: [
          {
            kind: 'notice',
            id: expect.any(String),
            severity: 'warning',
            text: 'office:packet-failed',
            at: TEST_NOW,
          },
        ],
      });
    });

    it('lets no failure of the packets left open escape at start-up, even when noting it fails', async () => {
      // Arrange
      const office = testOffice({ reviews: true, tasks: [aTask({ status: 'idle' })] });
      vi.spyOn(office.review, 'turnEnded').mockRejectedValue(new Error('the disk went away'));
      const record = vi.spyOn(office.journal, 'record').mockImplementation(() => {
        throw new Error('the disk is still away');
      });

      // Act
      const [, failure] = await office.tasksService.recover();
      await vi.waitFor(() => expect(record).toHaveBeenCalled());
      await flush();

      // Assert
      expect(failure).toBeUndefined();
    });

    it.each([
      ['floor', { ...FOR_RITA, floorId: 'nope' }, new FloorNotFoundFailure('nope')],
      [
        'person',
        { ...FOR_RITA, target: { kind: 'person', staffId: 'nope' } },
        new StaffNotFoundFailure('nope'),
      ],
      ['prompt', { ...FOR_RITA, prompt: ' ' }, new InvalidTaskFailure('A task needs a prompt.')],
    ] as const)('refuses to create a task with an invalid %s', async (_, input, expected) => {
      // Arrange
      const office = await loaded();

      // Act
      const [, failure] = await office.tasksService.create(input);

      // Assert
      expect(failure).toEqual(expected);
    });

    it('reports a storage failure when reading the floor', async () => {
      // Arrange
      const office = await loaded();
      office.floors.failOn('get', STORAGE);

      // Act
      const [, failure] = await office.tasksService.create(FOR_RITA);

      // Assert
      expect(failure).toEqual(STORAGE);
    });

    it('reports a storage failure when loading tasks', async () => {
      const office = testOffice();
      office.tasks.failOn('list', STORAGE);

      const [, failure] = await office.tasksService.recover();

      expect(failure).toEqual(STORAGE);
    });

    it('refuses empty messages and messages to closed tasks', async () => {
      const office = await loaded({ tasks: [aTask({ status: 'closed' })] });

      const [, empty] = await office.tasksService.send('task-1', '  ');
      const [, closed] = await office.tasksService.send('task-1', 'hello');

      expect(empty).toEqual(new InvalidTaskFailure('A message needs some text.'));
      expect(closed).toEqual(new InvalidTaskTransitionFailure('task-1', 'closed', 'send'));
    });

    it('refuses to restart a task that is not stopped or failed', async () => {
      const office = await loaded({ tasks: [aTask({ status: 'idle' })] });

      const [, failure] = await office.tasksService.restart('task-1');

      expect(failure).toEqual(new InvalidTaskTransitionFailure('task-1', 'idle', 'restart'));
    });

    it('refuses to answer when no hand is raised', async () => {
      const office = await loaded({ tasks: [aTask({ status: 'idle' })] });

      const [, failure] = office.tasksService.answer('task-1', 'card-gone', 'ok');

      expect(failure).toEqual(new NoPendingPermissionFailure('task-1'));
    });

    it.each([
      ['transcript', (s: ReturnType<typeof testOffice>['tasksService']) => s.transcript('nope')],
      ['send', (s: ReturnType<typeof testOffice>['tasksService']) => s.send('nope', 'hi')],
      ['stop', (s: ReturnType<typeof testOffice>['tasksService']) => s.stop('nope')],
      ['restart', (s: ReturnType<typeof testOffice>['tasksService']) => s.restart('nope')],
      ['close', (s: ReturnType<typeof testOffice>['tasksService']) => s.close('nope')],
      [
        'setRunMode',
        (s: ReturnType<typeof testOffice>['tasksService']) => s.setRunMode('nope', 'plan'),
      ],
      [
        'setModel',
        (s: ReturnType<typeof testOffice>['tasksService']) => s.setModel('nope', 'opus'),
      ],
      [
        'setEffort',
        (s: ReturnType<typeof testOffice>['tasksService']) => s.setEffort('nope', 'high'),
      ],
      [
        'setFinishOnItsOwn',
        (s: ReturnType<typeof testOffice>['tasksService']) => s.setFinishOnItsOwn('nope', true),
      ],
    ])('refuses to %s an unknown task', async (_, act) => {
      const office = await loaded();

      const [, failure] = await act(office.tasksService);

      expect(failure).toEqual(new TaskNotFoundFailure('nope'));
    });
  });

  describe('the floor director’s desk', () => {
    const DORA = aStaffMember({ id: 'staff-9', name: 'Dora', agentTypeId: 'floor-director' });
    const DESK = aTask({
      id: 'desk',
      staffId: 'staff-9',
      agentTypeId: 'floor-director',
      status: 'stopped',
      desk: true,
    });
    const FOR_DORA: NewTaskInput = {
      floorId: 'floor-1',
      prompt: 'Look at the login bug',
      target: { kind: 'person', staffId: 'staff-9' },
    };

    function directed(tasks: Task[], lead: string | null = 'staff-9') {
      return loaded({
        floors: [aFloor(lead ? { lead: { staffId: lead, since: TEST_NOW } } : {})],
        staff: [aStaffMember(), DORA],
        agentTypes: [anAgentType(), anAgentType({ id: 'floor-director', hidden: true })],
        tasks,
      });
    }

    describe('happy path', () => {
      it('restarts the desk', async () => {
        // Arrange
        const office = await directed([DESK]);

        // Act
        const [, failure] = await office.tasksService.restart('desk');
        await flush();

        // Assert
        expect({ failure, status: office.journal.get('desk')?.status }).toEqual({
          failure: undefined,
          status: 'working',
        });
      });

      it('sends a task given to the director to their desk instead', async () => {
        // Arrange
        const office = await directed([DESK]);
        const send = vi.spyOn(office.tasksService, 'send');

        // Act
        const [start, failure] = await office.tasksService.create(FOR_DORA);

        // Assert
        expect({
          failure,
          task: start?.task.id,
          staffName: start?.staffName,
          sent: send.mock.calls,
          tasks: office.journal.all().map((task) => task.id),
        }).toEqual({
          failure: undefined,
          task: 'desk',
          staffName: 'Dora',
          sent: [['desk', 'Look at the login bug', []]],
          tasks: ['desk'],
        });
      });

      it('opens the desk with the task given to a director who has none open', async () => {
        // Arrange
        const office = await directed([{ ...DESK, status: 'closed' }]);

        // Act
        const [start] = await office.tasksService.create(FOR_DORA);

        // Assert
        expect({ desk: start?.task.desk, prompt: start?.task.prompt }).toEqual({
          desk: true,
          prompt: 'Look at the login bug',
        });
      });

      it('gives a task to a person who does not direct the floor as any task', async () => {
        // Arrange
        const office = await directed([DESK], null);

        // Act
        const [start] = await office.tasksService.create(FOR_DORA);

        // Assert
        expect({ id: start?.task.id, desk: start?.task.desk }).toEqual({
          id: 'task-1',
          desk: undefined,
        });
      });

      it('closes and stops a desk whose person no longer directs the floor', async () => {
        // Arrange
        const office = await directed([{ ...DESK, status: 'idle' }], null);

        // Act
        const results = [
          await office.tasksService.stop('desk'),
          await office.tasksService.close('desk'),
        ];

        // Assert
        expect({
          failures: results.map(([, failure]) => failure),
          status: office.journal.get('desk')?.status,
        }).toEqual({ failures: [undefined, undefined], status: 'closed' });
      });

      it('opens one desk for messages and openings at once, and sends the others to it', async () => {
        // Arrange
        const office = await directed([{ ...DESK, status: 'closed' }]);
        const send = vi.spyOn(office.tasksService, 'send');

        // Act
        const results = await Promise.all([
          office.tasksService.create(FOR_DORA),
          office.tasksService.create({ ...FOR_DORA, prompt: 'And the invoices' }),
          office.tasksService.deskOf(DORA, { prompt: 'Watch over the floor' }),
        ]);

        // Assert
        const desks = office.journal.all().filter((task) => task.desk && task.status !== 'closed');
        expect({
          desks: desks.map(({ prompt, staffId }) => ({ prompt, staffId })),
          tasks: results.map(([value]) => value?.task.id),
          sent: send.mock.calls.map(([taskId, text]) => [taskId, text]),
        }).toEqual({
          // The opening asked straight for the desk wins; both messages go to the desk it opened.
          desks: [{ prompt: 'Watch over the floor', staffId: 'staff-9' }],
          tasks: [desks[0]!.id, desks[0]!.id, desks[0]!.id],
          sent: [
            [desks[0]!.id, 'Look at the login bug'],
            [desks[0]!.id, 'And the invoices'],
          ],
        });
      });

      it('opens the desk with the message alone: no playbook, race or run mode of a task', async () => {
        // Arrange
        const office = await directed([]);
        await office.playbookLibrary.add(`---
name: check-and-fix
title: Check and fix
description: A tester checks, a developer fixes.
floors: folder
---
## Check
Who: software-engineer

Find what is broken.
`);

        // Act
        const [start, failure] = await office.tasksService.create({
          ...FOR_DORA,
          playbookId: 'auto',
          attempts: 2,
          runMode: 'yolo',
        });

        // Assert
        expect({
          failure,
          also: start?.also,
          tasks: office.journal.all().map(({ staffId, desk, playbook, race }) => ({
            staffId,
            desk,
            playbook,
            race,
          })),
        }).toEqual({
          failure: undefined,
          also: [],
          tasks: [{ staffId: 'staff-9', desk: true, playbook: undefined, race: undefined }],
        });
      });

      it('takes the director’s newest open watch task from before desks as the desk, its packet cleared, and opens no second one', async () => {
        // Arrange
        const watch = (id: string, createdAt: string) =>
          aTask({
            id,
            staffId: 'staff-9',
            agentTypeId: 'floor-director',
            status: 'idle',
            prompt: 'Watch over the floor\nTell me what you see.',
            createdAt,
          });
        const office = await directed([
          watch('older-watch', '2026-12-01T00:00:00.000Z'),
          {
            ...watch('old-watch', '2026-12-02T00:00:00.000Z'),
            review: { since: TEST_NOW, summary: 'Watched.', checks: [] },
            following: { since: TEST_NOW },
          },
          { ...watch('sub-watch', '2026-12-03T00:00:00.000Z'), parentTaskId: 'older-watch' },
          aTask({ id: 'their-other', staffId: 'staff-9', status: 'idle', prompt: 'Fix the bug' }),
        ]);

        // Act
        const [desk, failure] = await office.tasksService.deskOf(DORA, {
          prompt: 'Watch over the floor',
        });
        const [again] = await office.tasksService.deskOf(DORA, { prompt: 'Watch over the floor' });

        // Assert
        const adopted = office.journal.get('old-watch');
        expect({
          failure,
          desk: desk?.task.id,
          opened: desk?.opened,
          again: again?.task.id,
          adopted: { desk: adopted?.desk, review: adopted?.review, following: adopted?.following },
          desks: office.journal
            .all()
            .filter((task) => task.desk)
            .map((task) => task.id),
        }).toEqual({
          failure: undefined,
          desk: 'old-watch',
          opened: undefined,
          again: 'old-watch',
          adopted: { desk: true, review: undefined, following: undefined },
          desks: ['old-watch'],
        });
      });

      it('opens the desk in a run mode that never plans first, whatever the floor’s dial', async () => {
        // Arrange
        const office = await loaded({
          floors: [
            aFloor({
              lead: { staffId: 'staff-9', since: TEST_NOW },
              autonomy: { preset: 'autopilot', levels: PRESET_LEVELS.autopilot, planFirst: true },
            }),
          ],
          staff: [aStaffMember(), DORA],
          agentTypes: [
            anAgentType(),
            anAgentType({ id: 'floor-director', hidden: true, defaultRunMode: 'plan' }),
          ],
          tasks: [],
        });

        // Act
        const [desk] = await office.tasksService.deskOf(DORA, { prompt: 'Watch over the floor' });

        // Assert
        const { runMode, planFirst, levels } = desk!.task;
        expect({ runMode, planFirst, levels }).toEqual({
          runMode: 'manual',
          planFirst: undefined,
          levels: undefined,
        });
      });

      it('opens no desk for a director being fired, even when the watch looks meanwhile', async () => {
        // Arrange
        const office = await directed([{ ...DESK, status: 'idle' }]);
        const dismiss = office.runner.dismiss.bind(office.runner);
        vi.spyOn(office.runner, 'dismiss').mockImplementation(async (taskId) => {
          await dismiss(taskId);
          await office.director.openDesks();
        });

        // Act
        const [, failure] = await office.staffService.fire('staff-9');

        // Assert
        expect({
          failure,
          tasks: office.journal.all().map(({ id, status }) => `${id} ${status}`),
        }).toEqual({ failure: undefined, tasks: ['desk closed'] });
      });

      it('closes the desk when the director is fired while it works, past the guard', async () => {
        // Arrange
        const office = await directed([{ ...DESK, status: 'queued' }]);
        void office.runner.start('desk', { kind: 'first' });
        await flush();
        const working = office.journal.get('desk')?.status;
        const close = vi.spyOn(office.tasksService, 'close');
        const stop = vi.spyOn(office.tasksService, 'stop');

        // Act
        const [, failure] = await office.staffService.fire('staff-9');
        await flush();

        // Assert
        expect({
          working,
          failure,
          desk: office.journal.get('desk')?.status,
          cancelled: office.runtime.lastSession.cancelled,
          lead: office.floors.find('floor-1')?.lead,
          guarded: [close.mock.calls, stop.mock.calls],
        }).toEqual({
          working: 'working',
          failure: undefined,
          desk: 'closed',
          cancelled: 1,
          lead: undefined,
          guarded: [[], []],
        });
      });
    });

    describe('error handling', () => {
      it('refuses to close or stop the desk while its director is seated', async () => {
        // Arrange
        const office = await directed([{ ...DESK, status: 'idle' }]);

        // Act
        const results = [
          await office.tasksService.stop('desk'),
          await office.tasksService.close('desk'),
        ];

        // Assert
        expect({
          failures: results.map(([, failure]) => failure),
          status: office.journal.get('desk')?.status,
        }).toEqual({
          failures: [new DeskTaskFailure('desk'), new DeskTaskFailure('desk')],
          status: 'idle',
        });
      });

      it('says why a desk could not open', async () => {
        // Arrange
        const office = await directed([]);
        office.floors.failOn('get', STORAGE);

        // Act
        const [, failure] = await office.tasksService.deskOf(DORA, { prompt: 'Hi' });

        // Assert
        expect(failure).toEqual(STORAGE);
      });

      it('opens the desk with the attachments of the message that opened it', async () => {
        // Arrange
        const office = await directed([]);
        const shot = { name: 'shot.png', mediaType: 'image/png', data: 'aGk=' };

        // Act
        const [, failure] = await office.tasksService.create({ ...FOR_DORA, attachments: [shot] });
        await flush();

        // Assert
        expect({ failure, contents: office.runtime.lastSession.contents[0] }).toEqual({
          failure: undefined,
          contents: expect.arrayContaining([
            { type: 'image', mimeType: 'image/png', data: 'aGk=' },
          ]),
        });
      });

      it('says why a message to the director could not open their desk', async () => {
        // Arrange
        const office = await directed([]);
        vi.spyOn(office.tasksService, 'deskOf').mockResolvedValue(Fail(STORAGE));

        // Act
        const [, failure] = await office.tasksService.create(FOR_DORA);

        // Assert
        expect(failure).toEqual(STORAGE);
      });

      it('says why a task given to the director could not reach their desk', async () => {
        // Arrange
        const office = await directed([DESK]);

        // Act
        const [, failure] = await office.tasksService.create({ ...FOR_DORA, prompt: ' ' });

        // Assert
        expect(failure).toEqual(new InvalidTaskFailure('A message needs some text.'));
      });
    });
  });
});
