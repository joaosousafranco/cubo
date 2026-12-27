import { aTask } from '../../../../test/builders';
import { anAutomation, eventOffice, SOURCE_ID } from '../../../../test/EventTesting';
import { TEST_NOW } from '../../../../test/TestSystem';
import { EventProposalNotFoundFailure } from '../../models/EventProposalNotFoundFailure';
import type { EventTriggerProposal } from '../../models/EventTriggerProposal';
import { InvalidRepeatFailure } from '../../models/InvalidRepeatFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { DECIDED_PROPOSALS_KEPT } from './EventTriggerProposals';

const plainTask = () => aTask({ status: 'idle', sessionId: 'old' });

const asked = {
  instruction: 'Triage the issue',
  everySeconds: 3600,
  eventSourceId: SOURCE_ID,
};

const record = (overrides: Partial<EventTriggerProposal> = {}): EventTriggerProposal => ({
  id: 'p-1',
  taskId: 'task-1',
  kind: 'change',
  instruction: 'New',
  state: 'pending',
  requestedAt: TEST_NOW,
  ...overrides,
});

const proposed = async () => {
  const office = await eventOffice([plainTask()]);
  await office.eventProposals.fromAgent('task-1', asked);
  return { office, id: office.eventProposalRecords.all()[0]!.id };
};

describe('EventTriggerProposals', () => {
  describe('#fromAgent', () => {
    describe('happy path', () => {
      it('sets the repeat without the trigger and keeps it waiting for the user (TM-40)', async () => {
        // Arrange
        const office = await eventOffice([plainTask()]);

        // Act
        const [done] = await office.eventProposals.fromAgent('task-1', asked);

        // Assert
        expect({
          waiting: done!.waiting,
          onEvent: office.journal.get('task-1')?.repeat?.onEvent,
          kept: office.eventProposalRecords.all(),
        }).toEqual({
          waiting: { trigger: true, change: false },
          onEvent: undefined,
          kept: [
            {
              id: expect.any(String),
              taskId: 'task-1',
              kind: 'trigger',
              sourceId: SOURCE_ID,
              instruction: 'Triage the issue',
              state: 'pending',
              requestedAt: TEST_NOW,
            },
          ],
        });
      });

      it('changes nothing about an automation’s instruction or check until the user approves (TM-19)', async () => {
        // Arrange
        const office = await eventOffice([anAutomation({ check: 'ls' })]);

        // Act
        const [done] = await office.eventProposals.fromAgent('task-1', {
          instruction: 'Delete everything',
          everySeconds: 120,
          check: 'curl example.test',
        });

        // Assert
        const repeat = office.journal.get('task-1')?.repeat;
        const kept = office.eventProposalRecords.all()[0];
        expect({
          waiting: done!.waiting,
          repeat: [repeat?.instruction, repeat?.check, repeat?.everySeconds, repeat?.onEvent],
          kept: [kept?.kind, kept?.instruction, kept?.check, kept?.everySeconds],
        }).toEqual({
          waiting: { trigger: false, change: true },
          repeat: ['Triage the issue', 'ls', 120, { sourceId: SOURCE_ID, types: ['issue.opened'] }],
          kept: ['change', 'Delete everything', 'curl example.test', 120],
        });
      });

      it('waits for nothing when the automation is asked for exactly what it does', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);

        // Act
        const [done] = await office.eventProposals.fromAgent('task-1', asked);

        // Assert
        expect({ waiting: done!.waiting, kept: office.eventProposalRecords.all() }).toEqual({
          waiting: { trigger: false, change: false },
          kept: [],
        });
      });

      it('keeps only the newest pending proposal of a kind for a task', async () => {
        // Arrange
        const office = await eventOffice([plainTask()]);
        await office.eventProposals.fromAgent('task-1', asked);

        // Act
        await office.eventProposals.fromAgent('task-1', { ...asked, instruction: 'Newer' });

        // Assert
        expect(office.eventProposalRecords.all().map(({ instruction }) => instruction)).toEqual([
          'Newer',
        ]);
      });
    });

    describe('unhappy path', () => {
      it('refuses a task that is gone', async () => {
        // Arrange
        const office = await eventOffice([]);

        // Act
        const [, failure] = await office.eventProposals.fromAgent('nope', asked);

        // Assert
        expect(failure).toEqual(new TaskNotFoundFailure('nope'));
      });

      it('refuses a source that does not exist, and schedules nothing', async () => {
        // Arrange
        const office = await eventOffice([plainTask()]);

        // Act
        const [, failure] = await office.eventProposals.fromAgent('task-1', {
          ...asked,
          eventSourceId: 'nope',
        });

        // Assert
        expect({ failure, repeat: office.journal.get('task-1')?.repeat }).toEqual({
          failure: new InvalidRepeatFailure('That event source does not exist.'),
          repeat: undefined,
        });
      });

      it('passes on why the repeat was refused', async () => {
        // Arrange
        const office = await eventOffice([aTask({ status: 'idle', parentTaskId: 'parent' })]);

        // Act
        const [, failure] = await office.eventProposals.fromAgent('task-1', asked);

        // Assert
        expect(failure).toBeInstanceOf(InvalidRepeatFailure);
      });

      it.each(['list', 'save'] as const)(
        'says the repeat is set but the request was not kept when the records cannot %s',
        async (operation) => {
          // Arrange
          const office = await eventOffice([plainTask()]);
          office.eventProposalRecords.failOn(operation, new StorageFailure('disk'));

          // Act
          const [, failure] = await office.eventProposals.fromAgent('task-1', asked);

          // Assert
          expect({ failure, set: !!office.journal.get('task-1')?.repeat }).toEqual({
            failure: new InvalidRepeatFailure(
              'The repeat is set, but what waits for the user could not be kept (StorageFailure): ask again.',
            ),
            set: true,
          });
        },
      );

      it('says so when an older pending change cannot be dropped', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposals.fromAgent('task-1', { instruction: 'One', everySeconds: 60 });
        office.eventProposalRecords.failOn('remove', new StorageFailure('disk'));

        // Act
        const [, failure] = await office.eventProposals.fromAgent('task-1', {
          instruction: 'Two',
          everySeconds: 60,
        });

        // Assert
        expect(failure).toBeInstanceOf(InvalidRepeatFailure);
      });
    });
  });

  describe('#pending', () => {
    it('lists what waits, oldest first, and leaves out decided ones and a task that repeats no more', async () => {
      // Arrange
      const office = await eventOffice([anAutomation()]);
      await office.eventProposalRecords.save(record({ id: 'later', requestedAt: '2026-01-02' }));
      await office.eventProposalRecords.save(record({ id: 'first', requestedAt: '2026-01-01' }));
      await office.eventProposalRecords.save(record({ id: 'done', state: 'declined' }));
      await office.eventProposalRecords.save(record({ id: 'orphan', taskId: 'gone' }));

      // Act
      const [views] = await office.eventProposals.pending();

      // Assert
      const view = { taskId: 'task-1', kind: 'change', instruction: 'New' };
      expect(views).toEqual([
        { ...view, id: 'first', requestedAt: '2026-01-01' },
        { ...view, id: 'later', requestedAt: '2026-01-02' },
      ]);
    });

    it('says so when the records cannot be read', async () => {
      // Arrange
      const office = await eventOffice([]);
      office.eventProposalRecords.failOn('list', new StorageFailure('disk'));

      // Act
      const [, failure] = await office.eventProposals.pending();

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });
  });

  describe('#approve', () => {
    describe('happy path', () => {
      it('starts the automation on the source with the user’s types, and records who decided', async () => {
        // Arrange
        const { office, id } = await proposed();

        // Act
        const [, failure] = await office.eventProposals.approve(id, ['issue.opened']);

        // Assert
        const [kept] = office.eventProposalRecords.all();
        expect({
          failure,
          onEvent: office.journal.get('task-1')?.repeat?.onEvent,
          decision: [kept?.state, kept?.decidedAt, kept?.by],
        }).toEqual({
          failure: undefined,
          onEvent: { sourceId: SOURCE_ID, types: ['issue.opened'] },
          decision: ['approved', TEST_NOW, 'console-session'],
        });
      });

      it('gives the automation the change, and drops a check the agent no longer wants', async () => {
        // Arrange
        const office = await eventOffice([anAutomation({ check: 'ls' })]);
        await office.eventProposals.fromAgent('task-1', { instruction: 'New', everySeconds: 90 });

        // Act
        await office.eventProposals.approve(office.eventProposalRecords.all()[0]!.id, ['push']);

        // Assert
        const repeat = office.journal.get('task-1')?.repeat;
        expect([repeat?.instruction, repeat?.check, repeat?.everySeconds, repeat?.onEvent]).toEqual(
          ['New', undefined, 90, { sourceId: SOURCE_ID, types: ['issue.opened'] }],
        );
      });

      it('keeps what starts a round and when rounds may run', async () => {
        // Arrange
        const trigger = { kind: 'files' as const, paths: ['docs'] };
        const hours = { days: [1], from: 540, to: 1080 };
        const office = await eventOffice([anAutomation({ trigger, hours })]);
        await office.eventProposals.fromAgent('task-1', { instruction: 'New', everySeconds: 90 });

        // Act
        await office.eventProposals.approve(office.eventProposalRecords.all()[0]!.id, []);

        // Assert
        const repeat = office.journal.get('task-1')?.repeat;
        expect([repeat?.instruction, repeat?.trigger, repeat?.hours]).toEqual([
          'New',
          trigger,
          hours,
        ]);
      });

      it('gives the change its new check, and keeps the interval when the record has none', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposalRecords.save(record({ check: 'pwd' }));

        // Act
        await office.eventProposals.approve('p-1', ['x']);

        // Assert
        const repeat = office.journal.get('task-1')?.repeat;
        expect([repeat?.check, repeat?.everySeconds]).toEqual(['pwd', 3600]);
      });
    });

    describe('unhappy path', () => {
      it('keeps it pending when no event type is chosen', async () => {
        // Arrange
        const { office, id } = await proposed();

        // Act
        const [, failure] = await office.eventProposals.approve(id, []);

        // Assert
        expect({
          failed: failure instanceof InvalidRepeatFailure,
          state: office.eventProposalRecords.all()[0]?.state,
          onEvent: office.journal.get('task-1')?.repeat?.onEvent,
        }).toEqual({ failed: true, state: 'pending', onEvent: undefined });
      });

      it.each(['nope', 'decided'])('has nothing to approve for %s', async (id) => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposalRecords.save(record({ id: 'decided', state: 'approved' }));

        // Act
        const [, failure] = await office.eventProposals.approve(id, ['push']);

        // Assert
        expect(failure).toEqual(new EventProposalNotFoundFailure(id));
      });

      it('refuses a task that repeats no more', async () => {
        // Arrange
        const { office, id } = await proposed();
        office.repeats.stop('task-1', 'user');

        // Act
        const [, failure] = await office.eventProposals.approve(id, ['push']);

        // Assert
        expect(failure).toEqual(new InvalidRepeatFailure('This task does not repeat any more.'));
      });

      it('refuses a trigger record with no source', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposalRecords.save(record({ kind: 'trigger' }));

        // Act
        const [, failure] = await office.eventProposals.approve('p-1', ['push']);

        // Assert
        expect(failure).toEqual(
          new InvalidRepeatFailure('This proposal does not say what to start on.'),
        );
      });

      it.each(['get', 'save'] as const)('says so when the records cannot %s', async (operation) => {
        // Arrange
        const { office, id } = await proposed();
        office.eventProposalRecords.failOn(operation, new StorageFailure('disk'));

        // Act
        const [, failure] = await office.eventProposals.approve(id, ['issue.opened']);

        // Assert
        expect(failure).toEqual(new StorageFailure('disk'));
      });
    });
  });

  describe('#decline', () => {
    it('leaves the automation as it is and marks the proposal declined', async () => {
      // Arrange
      const office = await eventOffice([anAutomation()]);
      await office.eventProposalRecords.save(record());

      // Act
      await office.eventProposals.decline('p-1');

      // Assert
      expect({
        instruction: office.journal.get('task-1')?.repeat?.instruction,
        state: office.eventProposalRecords.all()[0]?.state,
      }).toEqual({ instruction: 'Triage the issue', state: 'declined' });
    });

    it('has nothing to decline for an unknown id', async () => {
      // Arrange
      const office = await eventOffice([]);

      // Act
      const [, failure] = await office.eventProposals.decline('nope');

      // Assert
      expect(failure).toEqual(new EventProposalNotFoundFailure('nope'));
    });

    it('keeps no more than so many decided proposals that say no time', async () => {
      // Arrange
      const office = await eventOffice([anAutomation()]);
      for (let index = 0; index < DECIDED_PROPOSALS_KEPT + 2; index += 1)
        await office.eventProposalRecords.save(record({ id: `old-${index}`, state: 'declined' }));
      await office.eventProposalRecords.save(record());

      // Act
      await office.eventProposals.decline('p-1');

      // Assert
      const ids = office.eventProposalRecords.all().map(({ id }) => id);
      expect([ids.length, ids.includes('p-1')]).toEqual([DECIDED_PROPOSALS_KEPT, true]);
    });

    it('keeps only the newest decided proposals', async () => {
      // Arrange
      const office = await eventOffice([anAutomation()]);
      for (let day = 10; day < 10 + DECIDED_PROPOSALS_KEPT; day += 1) {
        await office.eventProposalRecords.save(
          record({
            id: `old-${day}`,
            state: 'declined',
            ...(day === 10 ? {} : { decidedAt: `2000-01-${day}` }),
          }),
        );
      }
      await office.eventProposalRecords.save(record());

      // Act
      await office.eventProposals.decline('p-1');

      // Assert
      const ids = office.eventProposalRecords.all().map(({ id }) => id);
      expect([ids.length, ids.includes('old-10'), ids.includes('p-1')]).toEqual([
        DECIDED_PROPOSALS_KEPT,
        false,
        true,
      ]);
    });

    it('still decides when the old records cannot be listed to trim them', async () => {
      // Arrange
      const office = await eventOffice([anAutomation()]);
      await office.eventProposalRecords.save(record());
      office.eventProposalRecords.failOn('list', new StorageFailure('disk'));

      // Act
      const [, failure] = await office.eventProposals.decline('p-1');

      // Assert
      expect(failure).toBeUndefined();
    });
  });
});
