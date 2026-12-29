import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import { anAgentType, aTask } from '../../../../test/builders';
import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
  SERVICE_VALUE,
} from '../../../../test/CommunicationTesting';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { InvalidRepeatFailure } from '../../../domain/models/InvalidRepeatFailure';
import { SkillNotFoundFailure } from '../../../domain/models/SkillNotFoundFailure';
import { TaskNotFoundFailure } from '../../../domain/models/TaskNotFoundFailure';
import { PlaybookRunner } from '../../../domain/services/playbook-runner/PlaybookRunner';
import { ReviewDesk } from '../../../domain/services/review-desk/ReviewDesk';
import { TaskFresh } from '../../../domain/services/task-fresh/TaskFresh';
import { TaskRepeats } from '../../../domain/services/task-repeats/TaskRepeats';
import { TaskRewind } from '../../../domain/services/task-rewind/TaskRewind';
import { TasksService } from '../../../domain/services/tasks-service/TasksService';
import { TemporaryStaff } from '../../../domain/services/temporary-staff/TemporaryStaff';
import { TasksController } from './tasks.controller';

describe('TasksController', () => {
  let app: INestApplication;
  let build: (fromConsole: boolean) => Promise<INestApplication>;
  let tasks: TasksService;
  let temporaryStaff: TemporaryStaff;
  let repeats: TaskRepeats;
  let review: ReviewDesk;
  let playbookRuns: PlaybookRunner;
  let rewind: TaskRewind;
  let fresh: TaskFresh;

  const start = { task: aTask(), outcome: 'assigned' as const, also: [], notStarted: [] };

  beforeEach(async () => {
    tasks = mock<TasksService>({
      markNotFromConsole: vi.fn(),
      create: vi.fn().mockResolvedValue(Ok(start)),
      check: vi.fn().mockResolvedValue(
        Ok({
          check: {
            decision: { kind: 'queue' },
            ofType: 1,
            ofTypeWorking: 0,
            peopleWorking: 1,
            limit: 4,
          },
          agentType: anAgentType(),
        }),
      ),
      cancelStart: vi.fn().mockReturnValue(true),
      send: answering(),
      unqueue: answering(),
      answer: answering(),
      stop: answering(),
      interrupt: answering(),
      steer: answering(),
      restart: answering(),
      prioritise: answering(),
      close: answering(),
      setRunMode: answering(),
      setFinishOnItsOwn: answering(),
      setModel: answering(),
      setEffort: answering(),
      byYou: vi.fn((_taskId: string, act: () => unknown) => act()),
    });
    temporaryStaff = mock<TemporaryStaff>({
      typeFor: vi.fn().mockResolvedValue(Ok(anAgentType({ id: 'temporary-1' }))),
      sweep: vi.fn().mockResolvedValue(undefined),
      release: vi.fn(),
    });
    repeats = mock<TaskRepeats>({
      pause: answering(),
      stop: answering(),
      runNow: answering(),
      mayEnd: vi.fn().mockReturnValue(Ok(undefined)),
    });
    fresh = mock<TaskFresh>({ startFresh: answering() });
    review = mock<ReviewDesk>({
      ship: answering(),
      keep: answering(),
      drop: answering(),
      keepAttempt: answering(),
    });
    playbookRuns = mock<PlaybookRunner>({ moveOn: answering(), sendBack: answering() });
    rewind = mock<TaskRewind>({ preview: answering(), rewind: answering() });
    build = (fromConsole) =>
      communicationTestingApp({
        fromConsole,
        controllers: [TasksController],
        providers: [
          { provide: TasksService, useValue: tasks },
          { provide: TemporaryStaff, useValue: temporaryStaff },
          { provide: TaskRepeats, useValue: repeats },
          { provide: ReviewDesk, useValue: review },
          { provide: PlaybookRunner, useValue: playbookRuns },
          { provide: TaskRewind, useValue: rewind },
          { provide: TaskFresh, useValue: fresh },
        ],
      });
    app = await build(true);
  });

  afterEach(async () => {
    await app.close();
  });

  const attachments = [{ name: 'a.txt', mediaType: 'text/plain', data: 'aGk=' }];

  describePassThroughCommands(
    () => app,
    [
      ['tasks.cancelStart', { startId: 'start-1' }, () => tasks.cancelStart, ['start-1'], true],
      [
        'tasks.send',
        { taskId: 'task-1', text: 'Go on', attachments },
        () => tasks.send,
        ['task-1', 'Go on', attachments],
      ],
      [
        'tasks.unqueue',
        { taskId: 'task-1', index: 1, text: 'Go on' },
        () => tasks.unqueue,
        ['task-1', 1, 'Go on'],
      ],
      [
        'tasks.answer',
        { taskId: 'task-1', cardId: 'card-1', optionId: 'yes', note: 'Sure' },
        () => tasks.answer,
        ['task-1', 'card-1', 'yes', 'Sure'],
      ],
      ['tasks.stop', { taskId: 'task-1' }, () => tasks.stop, ['task-1']],
      [
        'tasks.repeatPause',
        { taskId: 'task-1', paused: true },
        () => repeats.pause,
        ['task-1', true, 'user'],
        null,
      ],
      ['tasks.repeatStop', { taskId: 'task-1' }, () => repeats.stop, ['task-1', 'user'], null],
      ['tasks.repeatRunNow', { taskId: 'task-1' }, () => repeats.runNow, ['task-1']],
      ['tasks.interrupt', { taskId: 'task-1' }, () => tasks.interrupt, ['task-1']],
      [
        'tasks.steer',
        { taskId: 'task-1', text: 'Stop that' },
        () => tasks.steer,
        ['task-1', 'Stop that', undefined],
      ],
      ['tasks.startFresh', { taskId: 'task-1' }, () => fresh.startFresh, ['task-1']],
      ['tasks.restart', { taskId: 'task-1' }, () => tasks.restart, ['task-1']],
      ['tasks.prioritise', { taskId: 'task-1' }, () => tasks.prioritise, ['task-1']],
      ['tasks.playbookMoveOn', { taskId: 'task-1' }, () => playbookRuns.moveOn, ['task-1']],
      ['tasks.playbookSendBack', { taskId: 'task-1' }, () => playbookRuns.sendBack, ['task-1']],
      [
        'tasks.rewindPreview',
        { taskId: 'task-1', entryId: 'turn-1' },
        () => rewind.preview,
        ['task-1', 'turn-1'],
      ],
      [
        'tasks.rewind',
        { taskId: 'task-1', entryId: 'turn-1' },
        () => rewind.rewind,
        ['task-1', 'turn-1'],
      ],
      [
        'tasks.setRunMode',
        { taskId: 'task-1', runMode: 'plan' },
        () => tasks.setRunMode,
        ['task-1', 'plan'],
      ],
      [
        'tasks.setFinishOnItsOwn',
        { taskId: 'task-1', on: true },
        () => tasks.setFinishOnItsOwn,
        ['task-1', true],
      ],
      [
        'tasks.setModel',
        { taskId: 'task-1', modelId: 'pro' },
        () => tasks.setModel,
        ['task-1', 'pro'],
      ],
      [
        'tasks.setEffort',
        { taskId: 'task-1', effortId: 'high' },
        () => tasks.setEffort,
        ['task-1', 'high'],
      ],
    ],
  );

  describe('an automation that starts on events', () => {
    it('is ended, paused or closed by the user from the console, and by no agent', async () => {
      // Arrange
      const held = new InvalidRepeatFailure('Only the user.');
      vi.mocked(repeats.mayEnd).mockReturnValue(Fail(held));
      vi.mocked(repeats.stop).mockReturnValue(Fail(held));
      vi.mocked(repeats.pause).mockReturnValue(Fail(held));
      const agent = await build(false);

      // Act
      await runCommand(agent, 'tasks.repeatStop', { taskId: 'task-1' });
      await runCommand(agent, 'tasks.repeatPause', { taskId: 'task-1', paused: true });
      const closed = await runCommand(agent, 'tasks.close', { taskId: 'task-1' });
      const dropped = await runCommand(agent, 'tasks.drop', { taskId: 'task-1' });
      await agent.close();

      // Assert
      expect({
        stop: vi.mocked(repeats.stop).mock.calls,
        pause: vi.mocked(repeats.pause).mock.calls,
        mayEnd: vi.mocked(repeats.mayEnd).mock.calls,
        closes: vi.mocked(tasks.close).mock.calls,
        closed,
        drops: vi.mocked(review.drop).mock.calls,
        dropped,
      }).toEqual({
        stop: [['task-1', 'agent']],
        pause: [['task-1', true, 'agent']],
        mayEnd: [
          ['task-1', 'agent'],
          ['task-1', 'agent'],
        ],
        closes: [],
        closed: expect.objectContaining({ ok: false }),
        drops: [],
        dropped: expect.objectContaining({ ok: false }),
      });
    });
  });

  describe('#tasks.send', () => {
    describe('happy path', () => {
      it('sends as the person, so the task knows who spoke', async () => {
        // Act
        await runCommand(app, 'tasks.send', { taskId: 'task-1', text: 'Go on' });

        // Assert
        expect(vi.mocked(tasks.byYou).mock.calls.map(([taskId]) => taskId)).toEqual(['task-1']);
      });
    });
  });

  describe('#tasks.playbookSendBack', () => {
    describe('happy path', () => {
      it('sends the step back as the person, starting the step again', async () => {
        // Act
        await runCommand(app, 'tasks.playbookSendBack', { taskId: 'task-1' });

        // Assert
        expect(
          vi.mocked(tasks.byYou).mock.calls.map(([taskId, , again]) => [taskId, again]),
        ).toEqual([['task-1', true]]);
      });
    });
  });

  describe('#tasks.create', () => {
    const view = { task: aTask(), outcome: 'assigned', also: [], notStarted: [] };

    describe('happy path', () => {
      it('starts the task and answers with its start', async () => {
        // Act
        const result = await runCommand(app, 'tasks.create', {
          floorId: 'floor-1',
          prompt: 'Fix it',
          target: { kind: 'auto' },
        });

        // Assert
        expect({ result, calls: vi.mocked(tasks.create).mock.calls }).toEqual({
          result: { ok: true, value: view },
          calls: [[{ floorId: 'floor-1', prompt: 'Fix it', target: { kind: 'auto' } }]],
        });
      });

      it('writes a type for a task of skills only, and starts the task with it', async () => {
        // Act
        const result = await runCommand(app, 'tasks.create', {
          floorId: 'floor-1',
          prompt: 'Fix it',
          target: { kind: 'skills', skillIds: ['tdd'] },
        });

        // Assert
        expect({
          result,
          typeFor: vi.mocked(temporaryStaff.typeFor).mock.calls,
          calls: vi.mocked(tasks.create).mock.calls,
          swept: vi.mocked(temporaryStaff.sweep).mock.calls.length,
          released: vi.mocked(temporaryStaff.release).mock.calls,
        }).toEqual({
          result: { ok: true, value: view },
          typeFor: [[['tdd']]],
          released: [['temporary-1']],
          calls: [
            [
              {
                floorId: 'floor-1',
                prompt: 'Fix it',
                target: { kind: 'agentType', agentTypeId: 'temporary-1' },
              },
            ],
          ],
          swept: 0,
        });
      });
    });

    describe('error handling', () => {
      it('answers why the task could not start', async () => {
        // Arrange
        vi.mocked(tasks.create).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'tasks.create', {
          floorId: 'nope',
          prompt: 'Fix it',
          target: { kind: 'auto' },
        });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'nope' },
        });
      });

      it('answers why no type could be written for the skills', async () => {
        // Arrange
        vi.mocked(temporaryStaff.typeFor).mockResolvedValue(Fail(new SkillNotFoundFailure('tdd')));

        // Act
        const result = await runCommand(app, 'tasks.create', {
          floorId: 'floor-1',
          prompt: 'Fix it',
          target: { kind: 'skills', skillIds: ['tdd'] },
        });

        // Assert
        expect({ result, created: vi.mocked(tasks.create).mock.calls.length }).toEqual({
          result: { ok: false, failure: { name: 'SkillNotFoundFailure', skillId: 'tdd' } },
          created: 0,
        });
      });

      it('lets the written type go when the task of skills cannot start', async () => {
        // Arrange
        const order: string[] = [];
        vi.mocked(tasks.create).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));
        vi.mocked(temporaryStaff.release).mockImplementation(() => order.push('release'));
        vi.mocked(temporaryStaff.sweep).mockImplementation(async () => {
          order.push('sweep');
          return Ok(undefined);
        });

        // Act
        const result = await runCommand(app, 'tasks.create', {
          floorId: 'nope',
          prompt: 'Fix it',
          target: { kind: 'skills', skillIds: ['tdd'] },
        });

        // Assert
        expect({ result, order }).toEqual({
          result: { ok: false, failure: { name: 'FloorNotFoundFailure', floorId: 'nope' } },
          order: ['release', 'sweep'],
        });
      });
    });
  });

  describe('#tasks.check', () => {
    describe('happy path', () => {
      it('answers with who would take the work', async () => {
        // Act
        const result = await runCommand(app, 'tasks.check', {
          floorId: 'floor-1',
          target: { kind: 'agentType', agentTypeId: 'software-engineer' },
          hireName: 'Zeno',
        });

        // Assert
        expect({ result, calls: vi.mocked(tasks.check).mock.calls }).toEqual({
          result: {
            ok: true,
            value: {
              agentTypeId: 'software-engineer',
              decision: { kind: 'queue' },
              ofType: 1,
              ofTypeWorking: 0,
              peopleWorking: 1,
              limit: 4,
            },
          },
          calls: [['floor-1', { kind: 'agentType', agentTypeId: 'software-engineer' }, 'Zeno']],
        });
      });
    });

    describe('error handling', () => {
      it('answers why the work could not be checked', async () => {
        // Arrange
        vi.mocked(tasks.check).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'tasks.check', {
          floorId: 'nope',
          target: { kind: 'person', staffId: 's' },
        });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'nope' },
        });
      });
    });
  });

  describe.each([
    [
      'tasks.ship',
      {
        taskId: 'task-1',
        way: 'merge',
        picks: { 'a.ts': 'task' },
        specPicks: { 'dlt-1': 'apply', 'dlt-2': 'skip' },
        commit: true,
      },
      () => review.ship,
      ['task-1', 'merge', { 'a.ts': 'task' }, { 'dlt-1': 'apply', 'dlt-2': 'skip' }, true],
    ],
    ['tasks.keep', { taskId: 'task-1' }, () => review.keep, ['task-1', false]],
    ['tasks.keep', { taskId: 'task-1', commit: true }, () => review.keep, ['task-1', true]],
    ['tasks.drop', { taskId: 'task-1' }, () => review.drop, ['task-1']],
    ['tasks.keepAttempt', { taskId: 'task-1' }, () => review.keepAttempt, ['task-1']],
    ['tasks.close', { taskId: 'task-1' }, () => tasks.close, ['task-1']],
  ] as const)('#%s', (name, body, method, args) => {
    describe('happy path', () => {
      it('ends the task and lets the temporary people it no longer needs go', async () => {
        // Act
        const result = await runCommand(app, name, body);

        // Assert
        expect({
          result,
          calls: vi.mocked(method()).mock.calls,
          swept: vi.mocked(temporaryStaff.sweep).mock.calls.length,
        }).toEqual({ result: { ok: true, value: SERVICE_VALUE }, calls: [args], swept: 1 });
      });
    });

    describe('error handling', () => {
      it('answers why the task could not end, and still sweeps', async () => {
        // Arrange
        vi.mocked(method()).mockResolvedValue(Fail(new TaskNotFoundFailure('task-1')));

        // Act
        const result = await runCommand(app, name, body);

        // Assert
        expect({ result, swept: vi.mocked(temporaryStaff.sweep).mock.calls.length }).toEqual({
          result: { ok: false, failure: { name: 'TaskNotFoundFailure', taskId: 'task-1' } },
          swept: 1,
        });
      });
    });
  });
  describe('a message that does not come from the console', () => {
    it('marks the started task when tasks.create does not come from a paired console', async () => {
      // Arrange
      await app.close();
      app = await build(false);

      // Act
      await runCommand(app, 'tasks.create', {
        floorId: 'floor-1',
        prompt: 'Fix it',
        target: { kind: 'auto' },
      });

      // Assert
      expect(vi.mocked(tasks.markNotFromConsole).mock.calls).toEqual([[aTask().id]]);
    });

    it('marks a task of skills only when tasks.create does not come from a paired console', async () => {
      // Arrange
      await app.close();
      app = await build(false);

      // Act
      await runCommand(app, 'tasks.create', {
        floorId: 'floor-1',
        prompt: 'Fix it',
        target: { kind: 'skills', skillIds: ['tdd'] },
      });

      // Assert
      expect(vi.mocked(tasks.markNotFromConsole).mock.calls).toEqual([[aTask().id]]);
    });

    it('leaves the started task unmarked when tasks.create comes from a paired console', async () => {
      // Act
      await runCommand(app, 'tasks.create', {
        floorId: 'floor-1',
        prompt: 'Fix it',
        target: { kind: 'auto' },
      });

      // Assert
      expect(vi.mocked(tasks.markNotFromConsole).mock.calls).toEqual([]);
    });

    it('marks the conversation when tasks.send does not come from a paired console, before the message', async () => {
      // Arrange
      await app.close();
      app = await build(false);

      // Act
      await runCommand(app, 'tasks.send', { taskId: 'task-1', text: 'Go on' });

      // Assert
      expect({
        marked: vi.mocked(tasks.markNotFromConsole).mock.calls,
        sent: vi.mocked(tasks.send).mock.calls.length,
      }).toEqual({ marked: [['task-1']], sent: 1 });
    });

    it('leaves the conversation unmarked when tasks.send comes from a paired console', async () => {
      // Act
      await runCommand(app, 'tasks.send', { taskId: 'task-1', text: 'Go on' });

      // Assert
      expect(vi.mocked(tasks.markNotFromConsole).mock.calls).toEqual([]);
    });

    it('marks the conversation when tasks.steer does not come from a paired console, before the message', async () => {
      // Arrange
      await app.close();
      app = await build(false);

      // Act
      await runCommand(app, 'tasks.steer', { taskId: 'task-1', text: 'Go on' });

      // Assert
      expect({
        marked: vi.mocked(tasks.markNotFromConsole).mock.calls,
        sent: vi.mocked(tasks.steer).mock.calls.length,
      }).toEqual({ marked: [['task-1']], sent: 1 });
    });

    it('leaves the conversation unmarked when tasks.steer comes from a paired console', async () => {
      // Act
      await runCommand(app, 'tasks.steer', { taskId: 'task-1', text: 'Go on' });

      // Assert
      expect(vi.mocked(tasks.markNotFromConsole).mock.calls).toEqual([]);
    });
  });
});
