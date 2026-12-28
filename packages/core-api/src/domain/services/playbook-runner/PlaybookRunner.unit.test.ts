import type { PlaybookStep, TaskPlaybook } from '@cubo/contract/kernel/Playbooks';
import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { flush, testOffice } from '../../../../test/TestOffice';
import { InvalidTaskTransitionFailure } from '../../models/InvalidTaskTransitionFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { CHECK_TIMEOUT_MS, type ReviewDesk } from '../review-desk/ReviewDesk';
import type { TasksService } from '../tasks-service/TasksService';
import { PlaybookRunner } from './PlaybookRunner';

const models = new TestModels();

const NOW = '2026-12-11T10:00:00.000Z';
const WORKTREE = {
  repository: '/work/orders-api',
  path: '/work/orders-api.worktrees/ada',
  branch: 'office/ada',
};

const by = (agentTypeId: string) => ({ kind: 'agentType', agentTypeId }) as const;
const step = (title: string, who: PlaybookStep['who'], gate?: string): PlaybookStep => ({
  title,
  who,
  ...(gate ? { gate } : {}),
  instructions: `Do ${title}.`,
});

function playbookOf(steps: readonly PlaybookStep[], sendBack = 1): TaskPlaybook {
  return models.playbookRules.startPlaybook({ id: 'flow', title: 'Flow', sendBack, steps });
}

async function office(
  tasks: Task[],
  options: { floor?: ReturnType<typeof aFloor>; reviews?: boolean; ritaHiredByHand?: boolean } = {},
) {
  const built = testOffice({
    floors: [options.floor ?? aFloor()],
    agentTypes: [anAgentType(), anAgentType({ id: 'tester', title: 'Tester' })],
    staff: [
      aStaffMember({ autoHired: !options.ritaHiredByHand }),
      aStaffMember({ id: 'staff-2', name: 'Tess', agentTypeId: 'tester' }),
    ],
    tasks,
    reviews: options.reviews,
  });
  await built.journal.load();
  await built.rules.load();
  return built;
}

type Built = Awaited<ReturnType<typeof office>>;

/** What the user and the office said to a task, in order. */
async function said(built: Built, taskId = 'task-1') {
  await flush();
  const [entries] = await built.journal.transcript(taskId);
  return (entries ?? []).flatMap((entry) => (entry.kind === 'user' ? [entry.text] : []));
}

function replied(built: Built, reply: string, taskId = 'task-1') {
  built.journal.addEntry(taskId, { kind: 'user', text: 'Fix it' });
  built.journal.addEntry(taskId, { kind: 'agent', text: reply });
}

const playbookNotices = (built: Built) =>
  built.notices
    .list()
    .flatMap((notice) => (notice.kind === 'playbook' ? [[notice.event, notice.step]] : []));

function idleWith(playbook: TaskPlaybook, overrides: Partial<Task> = {}): Task {
  return aTask({ status: 'idle', turns: 1, playbook, ...overrides });
}

describe('PlaybookRunner', () => {
  describe('turnEnded', () => {
    it('goes on with the same person when the next step is for their type, briefing them', async () => {
      // Arrange
      const built = await office([
        idleWith(
          playbookOf([
            step('Plan', by('software-engineer')),
            step('Build', by('software-engineer')),
          ]),
        ),
      ]);
      replied(built, 'Planned.');

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert
      const playbook = built.journal.get('task-1')!.playbook!;
      expect({
        playbook: [playbook.step, playbook.state, playbook.done],
        said: await said(built),
      }).toEqual({
        playbook: [1, 'running', [{ step: 0, at: NOW, sentBack: 0, staffId: 'staff-1' }]],
        said: ['Fix it', `Fix the bug\n\n${models.playbookRules.stepBrief(playbook)}`],
      });
    });

    it('hands the task to a person of the next type once the gate passes, with what was said', async () => {
      // Arrange
      const built = await office([
        idleWith(
          playbookOf([
            step('Build', by('software-engineer'), 'checks'),
            step('Test', by('tester')),
          ]),
          {
            worktree: WORKTREE,
          },
        ),
      ]);
      await built.rules.add({ kind: 'check', title: 'Tests', text: 'npm test' });
      await built.rules.add({ kind: 'instruction', title: 'Small', text: 'Keep it small.' });
      built.checks.prints('ok');
      replied(built, 'Built it.');

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);
      await flush();

      // Assert
      const task = built.journal.get('task-1')!;
      expect({
        type: task.agentTypeId,
        playbook: [task.playbook!.step, task.playbook!.handover, task.playbook!.done[0]?.gate],
        calls: built.checks.calls,
      }).toEqual({
        type: 'tester',
        playbook: [1, 'Built it.', { passed: true, output: '✓ Tests' }],
        calls: [{ command: 'npm test', cwd: WORKTREE.path, timeoutMs: CHECK_TIMEOUT_MS }],
      });
    });

    it('lets the person whose step ended leave when nothing else holds them, and keeps one with other work or hired by hand', async () => {
      // Arrange
      const handedOver = async (other: Task[], ritaHiredByHand = false) => {
        const built = await office(
          [
            idleWith(
              playbookOf([step('Build', by('software-engineer')), step('Test', by('tester'))]),
            ),
            ...other,
          ],
          { ritaHiredByHand },
        );
        replied(built, 'Built it.');
        await built.playbooks.turnEnded(built.journal.get('task-1')!);
        await flush();
        return {
          staff: built.staff.all().map((member) => member.name),
          left: built.notices.list().flatMap((n) => (n.kind === 'left' ? [n.names] : [])),
        };
      };

      // Act
      const alone = await handedOver([]);
      const busy = await handedOver([aTask({ id: 'task-2', status: 'idle' })]);
      const byHand = await handedOver([], true);

      // Assert: Tess stays for the step queued for her type.
      expect({ alone, busy, byHand }).toEqual({
        alone: { staff: ['Tess'], left: [['Rita']] },
        busy: { staff: ['Rita', 'Tess'], left: [] },
        byHand: { staff: ['Rita', 'Tess'], left: [] },
      });
    });

    it('sends the work back to the same person while the gate fails and it may', async () => {
      // Arrange
      const built = await office([
        idleWith(playbookOf([step('Build', by('software-engineer'), 'checks')])),
      ]);
      await built.rules.add({ kind: 'check', title: 'Tests', text: 'npm test' });
      built.checks.prints(undefined);

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert
      expect({
        sentBack: built.journal.get('task-1')!.playbook!.sentBack,
        said: await said(built),
      }).toEqual({
        sentBack: 1,
        said: [
          expect.stringContaining(
            '\n\nThe gate of “Build” did not pass, so the work comes back to you (1 of 1):\n✗ Tests\nThe check did not succeed.\n\nFix it, then end your turn again.',
          ),
        ],
      });
    });

    it('comes to you once the gate failed as often as it may', async () => {
      // Arrange
      const built = await office([
        idleWith(playbookOf([step('Build', by('software-engineer'), 'checks')], 0)),
      ]);
      await built.rules.add({ kind: 'check', title: 'Tests', text: 'npm test' });
      built.checks.prints(undefined);

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert
      const playbook = built.journal.get('task-1')!.playbook!;
      expect({
        state: playbook.state,
        touches: playbook.touches,
        notices: playbookNotices(built),
      }).toEqual({
        state: 'blocked',
        touches: 1,
        notices: [['blocked', 'Build']],
      });
    });

    async function refusedGate(extra: { readonly title: string; readonly text: string }[] = []) {
      const built = await office([
        idleWith(playbookOf([step('Build', by('software-engineer'), 'checks')]), {
          worktree: WORKTREE,
        }),
      ]);
      await built.rules.add({ kind: 'check', title: 'Release', text: 'npm run publish' });
      for (const check of extra) await built.rules.add({ kind: 'check', ...check });
      await built.rules.add({
        kind: 'limit',
        limitOn: 'command',
        title: 'No publishing',
        text: 'run publish',
      });
      replied(built, 'Built it.');
      return built;
    }
    const EXPLANATION =
      'The office refused this, not the user: the limit “No publishing” stops it.';

    it('comes to you when a limit refuses its only check: nothing started, sent back or spent', async () => {
      // Arrange
      const built = await refusedGate();
      const before = await said(built);

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert: what the person reads names the check, with none of the words written for an agent.
      const playbook = built.journal.get('task-1')!.playbook!;
      expect({
        state: playbook.state,
        sentBack: playbook.sentBack,
        blockedBy: playbook.blockedBy,
        refused: playbook.refusedChecks,
        said: await said(built),
        started: built.checks.calls,
      }).toEqual({
        state: 'blocked',
        sentBack: 0,
        blockedBy: '✗ Release',
        refused: [{ check: 'Release', why: { kind: 'limit', limit: 'No publishing' } }],
        said: before,
        started: [],
      });
    });

    it('sends the work back when a check that did run failed beside a refused one', async () => {
      // Arrange
      const built = await refusedGate([{ title: 'Tests', text: 'npm test' }]);
      built.checks.prints(undefined);

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert
      const playbook = built.journal.get('task-1')!.playbook!;
      expect({ sentBack: playbook.sentBack, said: (await said(built)).at(-1) }).toEqual({
        sentBack: 1,
        said: expect.stringContaining(`✗ Release\n${EXPLANATION}`),
      });
    });

    it('tells the agent why when you send a refused step back, and forgets the refusal', async () => {
      // Arrange
      const built = await refusedGate();
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Act
      await built.playbooks.sendBack('task-1');

      // Assert
      expect({
        said: (await said(built)).at(-1),
        refused: built.journal.get('task-1')!.playbook!.refusedChecks,
      }).toEqual({
        said: expect.stringContaining(`✗ Release\n“Release”: ${EXPLANATION}`),
        refused: undefined,
      });
    });

    it('names every refused check once the send-backs run out, in the state and the notice', async () => {
      // Arrange
      const built = await refusedGate([
        { title: 'Ship', text: 'yarn run publish' },
        { title: 'Tests', text: 'npm test' },
      ]);
      const playbook = built.journal.get('task-1')!.playbook!;
      built.journal.save({
        ...built.journal.get('task-1')!,
        playbook: { ...playbook, sentBack: playbook.maxSendBacks },
      });
      built.checks.prints(undefined);

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert
      const stuck = built.journal.get('task-1')!.playbook!;
      expect({
        state: stuck.state,
        refused: stuck.refusedChecks?.map((each) => each.check),
        noticed: built.notices
          .list()
          .flatMap((notice) => (notice.kind === 'playbook' ? [notice.refusedChecks] : [])),
      }).toEqual({
        state: 'blocked',
        refused: ['Release', 'Ship'],
        noticed: [['Release', 'Ship']],
      });
    });

    it('forgets the refusal when you move the step on anyway', async () => {
      // Arrange
      const built = await refusedGate();
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Act
      await built.playbooks.moveOn('task-1');

      // Assert
      const playbook = built.journal.get('task-1')!.playbook!;
      expect([playbook.state, playbook.refusedChecks, playbook.blockedBy]).toEqual([
        'done',
        undefined,
        undefined,
      ]);
    });

    it('runs only the check a gate names, whatever its case, in the floor’s folder', async () => {
      // Arrange
      const built = await office([
        idleWith(playbookOf([step('Build', by('software-engineer'), 'unit tests')])),
      ]);
      await built.rules.add({ kind: 'check', title: 'Lint', text: 'npm run lint' });
      await built.rules.add({ kind: 'check', title: 'Unit Tests', text: 'npm test' });
      built.checks.prints('ok');

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert
      expect({
        calls: built.checks.calls,
        state: built.journal.get('task-1')!.playbook!.state,
      }).toEqual({
        calls: [{ command: 'npm test', cwd: '/work/orders-api', timeoutMs: CHECK_TIMEOUT_MS }],
        state: 'done',
      });
    });

    it('passes a gate of every check on a floor that has none', async () => {
      // Arrange
      const built = await office([
        idleWith(playbookOf([step('Build', by('software-engineer'), 'checks')])),
      ]);

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert
      expect(built.journal.get('task-1')!.playbook!.done[0]?.gate).toEqual({
        passed: true,
        output: 'The floor has no checks.',
      });
    });

    it.each([
      [
        'names a check the floor does not have',
        'Deploy',
        'floor-1',
        'No check of the floor’s rules is called “Deploy”.',
      ],
      ['belongs to a floor that is gone', 'checks', 'gone', 'The floor of this task was removed.'],
    ])('comes to you when its gate %s', async (_, gate, floorId, reason) => {
      // Arrange
      const built = await office([
        idleWith(playbookOf([step('Build', by('software-engineer'), gate)]), { floorId }),
      ]);

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert
      const playbook = built.journal.get('task-1')!.playbook!;
      expect([playbook.state, playbook.blockedBy, built.checks.calls]).toEqual([
        'blocked',
        reason,
        [],
      ]);
    });

    it('comes to you at your step, and tells you when the playbook is done', async () => {
      // Arrange
      const built = await office([
        idleWith(
          playbookOf([step('Build', by('software-engineer')), step('Approve', { kind: 'you' })]),
        ),
        idleWith(playbookOf([step('Build', by('software-engineer'))]), {
          id: 'task-2',
          staffId: undefined,
        }),
      ]);

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);
      await built.playbooks.turnEnded(built.journal.get('task-2')!);

      // Assert
      expect({
        states: built.journal.all().map((task) => task.playbook?.state),
        notices: playbookNotices(built),
      }).toEqual({
        states: ['yourStep', 'done'],
        notices: [
          ['done', 'Build'],
          ['yourStep', 'Approve'],
        ],
      });
    });

    it('comes to you when the next step’s type is no longer in the office', async () => {
      // Arrange
      const built = await office([
        idleWith(playbookOf([step('Build', by('software-engineer')), step('Ship', by('pilot'))])),
      ]);

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert
      const playbook = built.journal.get('task-1')!.playbook!;
      expect([playbook.step, playbook.state, playbook.blockedBy]).toEqual([
        1,
        'blocked',
        '“pilot” is no longer an agent type of the office.',
      ]);
    });

    it('hands over without what was said when the conversation cannot be read', async () => {
      // Arrange
      const built = await office([
        idleWith(playbookOf([step('Build', by('software-engineer')), step('Test', by('tester'))])),
      ]);
      vi.spyOn(built.journal, 'transcript').mockResolvedValue(
        Fail(new StorageFailure('unreadable')),
      );

      // Act
      await built.playbooks.turnEnded(built.journal.get('task-1')!);

      // Assert
      expect(built.journal.get('task-1')).toMatchObject({
        agentTypeId: 'tester',
        playbook: { step: 1 },
      });
      expect(built.journal.get('task-1')!.playbook!.handover).toBeUndefined();
    });

    it('leaves a task without a playbook under way, one not idle, one with colleagues at work, or one gone', async () => {
      // Arrange
      const running = playbookOf([step('Build', by('software-engineer'))]);
      const built = await office([
        aTask({ id: 'plain', status: 'idle' }),
        idleWith({ ...running, state: 'yourStep' }, { id: 'yours' }),
        idleWith(running, { id: 'working', status: 'working' }),
        idleWith(running, { id: 'lead' }),
        aTask({ id: 'sub', parentTaskId: 'lead', status: 'working' }),
      ]);
      const before = built.journal.all();

      // Act
      for (const task of before) await built.playbooks.turnEnded(task);
      await built.playbooks.turnEnded(aTask({ id: 'gone' }));

      // Assert
      expect(built.journal.all()).toEqual(before);
    });

    it('leaves a task that moved on while its gate ran', async () => {
      // Arrange
      const built = await office([
        idleWith(playbookOf([step('Build', by('software-engineer'), 'checks')])),
      ]);
      await built.rules.add({ kind: 'check', title: 'Tests', text: 'npm test' });
      built.checks.hold();
      built.checks.prints('ok');

      // Act
      const ending = built.playbooks.turnEnded(built.journal.get('task-1')!);
      await flush();
      built.journal.save({ ...built.journal.get('task-1')!, turns: 2 });
      built.checks.release();
      await ending;

      // Assert
      expect(built.journal.get('task-1')!.playbook!.state).toBe('running');
    });
  });

  describe('you', () => {
    it('move your step on: the playbook is done and the work becomes a packet to review', async () => {
      // Arrange
      const playbook = {
        ...playbookOf([step('Build', by('software-engineer')), step('Approve', { kind: 'you' })]),
        step: 1,
      };
      const built = await office([idleWith({ ...playbook, state: 'yourStep' })]);
      replied(built, 'All done.');

      // Act
      const result = await built.playbooks.moveOn('task-1');

      // Assert
      const task = built.journal.get('task-1')!;
      expect({
        result,
        state: task.playbook!.state,
        done: task.playbook!.done,
        review: task.review,
      }).toEqual({
        result: [undefined, undefined],
        state: 'done',
        done: [{ step: 1, at: NOW, sentBack: 0, staffId: 'staff-1', byYou: true }],
        review: { since: NOW, summary: 'All done.', checks: [] },
      });
    });

    it('move on a step whose gate kept failing, and the next type takes it', async () => {
      // Arrange
      const playbook = playbookOf([
        step('Build', by('software-engineer'), 'checks'),
        step('Test', by('tester')),
      ]);
      const built = await office([
        idleWith(
          { ...playbook, state: 'blocked', blockedBy: 'red', touches: 1 },
          { staffId: undefined },
        ),
      ]);

      // Act
      await built.playbooks.moveOn('task-1');

      // Assert
      expect(built.journal.get('task-1')).toMatchObject({
        agentTypeId: 'tester',
        playbook: { step: 1, state: 'running', touches: 1 },
      });
    });

    it('send a step whose gate kept failing back to its person, with what stopped it', async () => {
      // Arrange
      const playbook = playbookOf([step('Build', by('software-engineer'), 'checks')]);
      const built = await office([
        idleWith({ ...playbook, sentBack: 1, state: 'blocked', blockedBy: 'red' }),
      ]);

      // Act
      const result = await built.playbooks.sendBack('task-1');

      // Assert
      const after = built.journal.get('task-1')!.playbook!;
      expect({
        result,
        playbook: [after.state, after.sentBack, after.blockedBy],
        said: await said(built),
      }).toEqual({
        result: [undefined, undefined],
        playbook: ['running', 0, undefined],
        said: [
          expect.stringContaining(
            '\n\nYou sent “Build” back, with 1 more tries at its gate. It stopped at:\nred\n\nFix it, then end your turn again.',
          ),
        ],
      });
    });

    it('cannot move on or send back a task that is gone, at work, or not waiting for you', async () => {
      // Arrange
      const playbook = playbookOf([step('Build', by('software-engineer'))]);
      const built = await office([
        idleWith({ ...playbook, state: 'yourStep' }, { id: 'working', status: 'working' }),
        idleWith(playbook, { id: 'running' }),
        aTask({ id: 'plain', status: 'idle' }),
        idleWith({ ...playbook, state: 'yourStep' }, { id: 'yours' }),
      ]);

      // Act
      const failures = [
        (await built.playbooks.moveOn('gone'))[1],
        (await built.playbooks.moveOn('working'))[1],
        (await built.playbooks.moveOn('running'))[1],
        (await built.playbooks.moveOn('plain'))[1],
        (await built.playbooks.sendBack('yours'))[1],
      ];

      // Assert
      expect(failures).toEqual([
        new TaskNotFoundFailure('gone'),
        new InvalidTaskTransitionFailure('working', 'working', 'move on'),
        new InvalidTaskTransitionFailure('running', 'idle', 'move on'),
        new InvalidTaskTransitionFailure('plain', 'idle', 'move on'),
        new InvalidTaskTransitionFailure('yours', 'idle', 'send back'),
      ]);
    });

    it('says so when the next step’s message cannot reach its person', async () => {
      // Arrange
      const playbook = playbookOf([
        step('Build', by('software-engineer'), 'checks'),
        step('Polish', by('software-engineer')),
      ]);
      const built = await office([idleWith({ ...playbook, state: 'blocked', blockedBy: 'red' })]);
      const refused = new TaskNotFoundFailure('task-1');
      const runner = new PlaybookRunner(
        built.journal,
        built.rules,
        built.checks,
        built.floors,
        built.agentTypes,
        mock<TasksService>({ send: async () => Fail(refused) }),
        built.runner,
        built.notices,
        built.clock,
        mock<ReviewDesk>({ turnEnded: async () => undefined }),
        models.playbookRules,
        models.turnReading,
        models.taskLifecycle,
        models.review,
        built.peopleLeaving,
      );

      // Act
      const [, failure] = await runner.moveOn('task-1');

      // Assert
      expect(failure).toBe(refused);
    });
  });
});
