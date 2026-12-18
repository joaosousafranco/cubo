import { PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { anAgentType, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { TestModels } from '../../../../test/TestModels';
import { flush } from '../../../../test/TestOffice';
import { FixedClock, RecordingEvents, SequentialIds } from '../../../../test/TestSystem';
import type { AgentType } from '../../models/AgentType';
import { NoPendingPermissionFailure } from '../../models/NoPendingPermissionFailure';
import type { PermissionRequest, Task } from '../../models/Task';
import { UnknownPermissionOptionFailure } from '../../models/UnknownPermissionOptionFailure';
import type { ActingLog } from '../acting-log/ActingLog';
import type { RulesService } from '../rules-service/RulesService';
import { TaskJournal } from '../task-journal/TaskJournal';
import { type LimitKeeper, PermissionDesk } from './PermissionDesk';

const models = new TestModels();

const REQUEST = {
  id: 'p1',
  title: 'Run tests',
  toolKind: 'execute' as const,
  options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' as const }],
};

/** A desk whose agent types, acting log and limits are the ones given, or none that refuse or hear anything. */
function deskOf(
  journal: TaskJournal,
  clock: FixedClock,
  given: {
    readonly agentTypes?: InMemoryRepository<AgentType>;
    readonly goneAhead?: ActingLog['goneAhead'];
    readonly limits?: LimitKeeper;
  } = {},
): PermissionDesk {
  return new PermissionDesk(
    journal,
    clock,
    given.agentTypes ?? new InMemoryRepository<AgentType>(),
    mock<ActingLog>({ goneAhead: given.goneAhead ?? (() => undefined) }),
    mock<RulesService>(
      given.limits ?? { broken: async () => undefined, allowed: async () => undefined },
    ),
    models.permissionPolicy,
    models.taskLifecycle,
  );
}

async function desk(tasks: Task[]) {
  const clock = new FixedClock();
  const journal = new TaskJournal(
    new InMemoryRepository(tasks),
    new InMemoryTranscriptStore(),
    new RecordingEvents(),
    clock,
    new SequentialIds(),
    models.taskLifecycle,
    models.agentActivities,
    models.transcript,
  );
  await journal.load();
  return { journal, permissions: deskOf(journal, clock) };
}

describe('PermissionDesk', () => {
  describe('error handling', () => {
    it('cancels a request for an unknown task', async () => {
      const { permissions } = await desk([]);

      expect(await permissions.ask('nope', REQUEST)).toEqual({ outcome: 'cancelled' });
    });

    it('cancels a request that arrives when the task is not working', async () => {
      const { permissions } = await desk([aTask({ status: 'idle' })]);

      expect(await permissions.ask('task-1', REQUEST)).toEqual({ outcome: 'cancelled' });
    });

    it('refuses an option the request does not offer', async () => {
      const { permissions } = await desk([aTask({ status: 'working' })]);
      void permissions.ask('task-1', REQUEST);
      await flush();

      const [, failure] = permissions.answer('task-1', 'maybe');

      expect(failure).toEqual(new UnknownPermissionOptionFailure('maybe'));
    });

    it('refuses an answer when nothing is waiting and ignores a cancel', async () => {
      const { permissions, journal } = await desk([aTask({ status: 'working' })]);

      permissions.cancel('task-1');
      const [, failure] = permissions.answer('task-1', 'ok');

      expect(failure).toEqual(new NoPendingPermissionFailure('task-1'));
      expect(journal.get('task-1')!.status).toBe('working');
    });
  });

  describe('what an agent type may do', () => {
    it('refuses, before the run mode, what the task’s agent type may not do, and lets the rest through', async () => {
      // Arrange
      const clock = new FixedClock();
      const journal = new TaskJournal(
        new InMemoryRepository([
          aTask({ status: 'working', runMode: 'yolo' }),
          aTask({ id: 'other', agentTypeId: 'gone', status: 'working', runMode: 'yolo' }),
        ]),
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const agentTypes = new InMemoryRepository<AgentType>([anAgentType({ mayRun: false })]);
      const permissions = deskOf(journal, clock, { agentTypes });
      const run = {
        id: 'p-1',
        title: 'Run the tests',
        toolKind: 'execute' as const,
        options: [
          { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
          { id: 'no', name: 'No', kind: 'reject_once' as const },
        ],
      };

      // Act
      const refused = await permissions.ask('task-1', run);
      const read = await permissions.ask('task-1', { ...run, toolKind: 'read' });
      const unknownType = await permissions.ask('other', run);

      // Assert
      expect({
        refused,
        read,
        unknownType,
        entries: ((await journal.transcript('task-1'))[0] ?? []).map((entry) =>
          entry.kind === 'permission' ? entry.outcome : entry.kind,
        ),
      }).toEqual({
        refused: { outcome: 'selected', optionId: 'no' },
        read: { outcome: 'selected', optionId: 'ok' },
        unknownType: { outcome: 'selected', optionId: 'ok' },
        entries: ['auto-denied', 'auto-allowed'],
      });
    });
  });

  describe('limits and the dial', () => {
    async function dialed(levels = PRESET_LEVELS.balanced) {
      const clock = new FixedClock();
      const journal = new TaskJournal(
        new InMemoryRepository([aTask({ status: 'working', levels })]),
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const goneAhead = vi.fn();
      const limits = {
        broken: async (_task: Task, request: PermissionRequest) =>
          request.title.includes('--force') ? { title: 'Never force-push' } : undefined,
        allowed: async (_task: Task, request: PermissionRequest) =>
          request.title === 'npm test' ? { title: 'Always allow “npm test”' } : undefined,
      };
      const permissions = deskOf(journal, clock, { goneAhead, limits });
      return { journal, goneAhead, permissions };
    }
    const options = [
      { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
      { id: 'never', name: 'Never', kind: 'reject_always' as const },
    ];
    const run = (title: string, detail?: string) => ({
      id: 'p-1',
      title,
      toolKind: 'execute' as const,
      options,
      ...(detail ? { detail } : {}),
    });

    it('denies what breaks a limit before anything else, naming the rule', async () => {
      // Arrange
      const { journal, permissions } = await dialed(PRESET_LEVELS.autopilot);

      // Act
      const refused = await permissions.ask('task-1', run('git push --force'));
      const cancelled = await permissions.ask('task-1', {
        ...run('git push --force'),
        options: [options[0]!],
      });

      // Assert
      expect({
        refused,
        cancelled,
        entries: ((await journal.transcript('task-1'))[0] ?? []).map((entry) =>
          entry.kind === 'permission' ? [entry.outcome, entry.rule] : entry.kind,
        ),
      }).toEqual({
        refused: { outcome: 'selected', optionId: 'never' },
        cancelled: { outcome: 'cancelled' },
        entries: [
          ['auto-denied', 'Never force-push'],
          ['auto-denied', 'Never force-push'],
        ],
      });
    });

    it('always leaves an agent’s question to you, whatever the dial or the limits, and tells nobody it went ahead', async () => {
      // Arrange
      const { journal, goneAhead, permissions } = await dialed(PRESET_LEVELS.autopilot);

      // Act
      const asking = permissions.ask('task-1', { ...run('git push --force'), question: true });
      const waiting = journal.get('task-1')!.status;
      permissions.answer('task-1', 'ok');

      // Assert
      expect({ waiting, decision: await asking, told: goneAhead.mock.calls.length }).toEqual({
        waiting: 'waiting',
        decision: { outcome: 'selected', optionId: 'ok' },
        told: 0,
      });
    });

    it('goes ahead with a request a standing rule allows, even when the dial asks, naming the rule', async () => {
      // Arrange
      const { journal, goneAhead, permissions } = await dialed(PRESET_LEVELS.careful);

      // Act
      const decision = await permissions.ask('task-1', run('npm test'));

      // Assert
      expect({
        decision,
        told: goneAhead.mock.calls.length,
        entries: ((await journal.transcript('task-1'))[0] ?? []).map((entry) =>
          entry.kind === 'permission' ? [entry.outcome, entry.rule] : entry.kind,
        ),
      }).toEqual({
        decision: { outcome: 'selected', optionId: 'ok' },
        told: 1,
        entries: [['auto-allowed', 'Always allow “npm test”']],
      });
    });

    it('goes ahead with what the dial says to tell, and with what you allowed, and says so', async () => {
      // Arrange
      const { goneAhead, permissions } = await dialed();

      // Act
      const told = await permissions.ask('task-1', run('git commit -m fix', 'in the worktree'));
      const asked = permissions.ask('task-1', run('npm install zod'));
      await flush();
      permissions.answer('task-1', 'ok');
      const allowed = await asked;

      // Assert
      expect({
        told,
        allowed,
        gone: goneAhead.mock.calls.map(([action]) => [
          action.kind,
          action.level,
          action.title,
          action.detail,
        ]),
      }).toEqual({
        told: { outcome: 'selected', optionId: 'ok' },
        allowed: { outcome: 'selected', optionId: 'ok' },
        gone: [
          ['commit', 'tell', 'git commit -m fix', 'in the worktree'],
          ['network', 'ask', 'npm install zod', undefined],
        ],
      });
    });

    it('says nothing when you refuse', async () => {
      // Arrange
      const { goneAhead, permissions } = await dialed();

      // Act
      const asked = permissions.ask('task-1', run('npm install zod'));
      await flush();
      permissions.answer('task-1', 'never');
      await asked;

      // Assert
      expect(goneAhead).not.toHaveBeenCalled();
    });
  });
});
