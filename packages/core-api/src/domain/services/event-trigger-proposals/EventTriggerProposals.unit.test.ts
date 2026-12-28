import { aTask } from '../../../../test/builders';
import { anAutomation, eventOffice, SOURCE_ID } from '../../../../test/EventTesting';
import { TEST_NOW } from '../../../../test/TestSystem';
import { EventProposalNotFoundFailure } from '../../models/EventProposalNotFoundFailure';
import { EventProposalOutdatedFailure } from '../../models/EventProposalOutdatedFailure';
import type { EventTriggerProposal } from '../../models/EventTriggerProposal';
import { InvalidRepeatFailure } from '../../models/InvalidRepeatFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { DECIDED_PROPOSALS_KEPT, HIDDEN_CHECK_REFUSAL } from './EventTriggerProposals';

const plainTask = () => aTask({ status: 'idle', sessionId: 'old' });

const asked = {
  instruction: 'Triage the issue',
  everySeconds: 3600,
  eventSourceId: SOURCE_ID,
};

/** What `anAutomation()` does now. */
const NOW_DOES = {
  instruction: 'Triage the issue',
  everySeconds: 3600,
  onEvent: { sourceId: SOURCE_ID, types: ['issue.opened'] },
};

const record = (overrides: Partial<EventTriggerProposal> = {}): EventTriggerProposal => ({
  id: 'p-1',
  taskId: 'task-1',
  kind: 'change',
  runs: { ...NOW_DOES, instruction: 'New' },
  over: NOW_DOES,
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
  describe('what an agent writes that does not show', () => {
    const RAW = 'Close\u200b the\u202e issues';

    it('stores, runs and proposes the same cleaned instruction, on a task that does not repeat on events', async () => {
      // Arrange
      const office = await eventOffice([plainTask()]);

      // Act
      await office.eventProposals.fromAgent('task-1', { ...asked, instruction: RAW });

      // Assert
      const [kept] = office.eventProposalRecords.all();
      expect([
        office.journal.get('task-1')?.repeat?.instruction,
        kept?.runs.instruction,
        kept?.over.instruction,
      ]).toEqual(['Close the issues', 'Close the issues', 'Close the issues']);
    });

    it('proposes a change in the cleaned words, and takes the same raw words again as no change', async () => {
      // Arrange
      const office = await eventOffice([anAutomation()]);
      await office.eventProposals.fromAgent('task-1', { ...asked, instruction: RAW });
      const [first] = office.eventProposalRecords.all();
      await office.eventProposals.approve(first!.id, []);

      // Act
      const [again] = await office.eventProposals.fromAgent('task-1', {
        ...asked,
        instruction: RAW,
      });

      // Assert
      expect({
        proposed: first?.runs.instruction,
        runs: office.journal.get('task-1')?.repeat?.instruction,
        waiting: again!.waiting,
      }).toEqual({
        proposed: 'Close the issues',
        runs: 'Close the issues',
        waiting: { trigger: false, change: false },
      });
    });

    it('leaves the words the user wrote as they are, when the agent says them back', async () => {
      // Arrange
      const office = await eventOffice([anAutomation()]);
      const written = 'Look\u00ad at\n\n\n\nthe list';
      office.repeats.edit('task-1', { ...NOW_DOES, instruction: written });

      // Act
      const [done] = await office.eventProposals.fromAgent('task-1', {
        ...asked,
        instruction: written,
        everySeconds: 120,
      });

      // Assert
      expect({
        waiting: done!.waiting,
        runs: office.journal.get('task-1')?.repeat?.instruction,
        proposed: office.eventProposalRecords.all()[0]?.runs.instruction,
      }).toEqual({
        waiting: { trigger: false, change: true },
        runs: written,
        proposed: written,
      });
    });

    it('cleans the words said back on a task that does not repeat on events', async () => {
      // Arrange
      const office = await eventOffice([plainTask()]);
      office.repeats.schedule('task-1', { instruction: RAW, everySeconds: 3600 });

      // Act
      await office.eventProposals.fromAgent('task-1', { ...asked, instruction: RAW });

      // Assert
      expect(office.journal.get('task-1')?.repeat?.instruction).toBe('Close the issues');
    });

    it('refuses an instruction with nothing to read, and keeps nothing', async () => {
      // Arrange
      const office = await eventOffice([anAutomation()]);

      // Act
      const [, failure] = await office.eventProposals.fromAgent('task-1', {
        ...asked,
        instruction: '\u200b\u2028',
      });

      // Assert
      expect({ failure, kept: office.eventProposalRecords.all() }).toEqual({
        failure: new InvalidRepeatFailure('Say what to do at each run.'),
        kept: [],
      });
    });

    it('refuses a check that holds a hidden character, and sets and keeps nothing', async () => {
      // Arrange
      const office = await eventOffice([plainTask()]);

      // Act
      const [, failure] = await office.eventProposals.fromAgent('task-1', {
        ...asked,
        check: 'rm \u202etxt.sh',
        checkApproved: true,
      });

      // Assert
      expect({
        failure,
        repeat: office.journal.get('task-1')?.repeat,
        kept: office.eventProposalRecords.all(),
      }).toEqual({
        failure: new InvalidRepeatFailure(HIDDEN_CHECK_REFUSAL),
        repeat: undefined,
        kept: [],
      });
    });
  });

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
              runs: {
                instruction: 'Triage the issue',
                everySeconds: 3600,
                onEvent: { sourceId: SOURCE_ID, types: [] },
              },
              over: { instruction: 'Triage the issue', everySeconds: 3600 },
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
          kept: [kept?.kind, kept?.runs.instruction, kept?.runs.check, kept?.runs.everySeconds],
        }).toEqual({
          waiting: { trigger: false, change: true },
          repeat: [
            'Triage the issue',
            'ls',
            3600,
            { sourceId: SOURCE_ID, types: ['issue.opened'] },
          ],
          kept: ['change', 'Delete everything', 'curl example.test', 120],
        });
      });

      it('reads the limits before a check the user approved on the card is ever run', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.rules.add({
          kind: 'limit',
          limitOn: 'command',
          title: 'No fetching',
          text: 'curl',
        });
        await office.eventProposals.fromAgent('task-1', {
          instruction: 'Triage the issue',
          everySeconds: 3600,
          check: 'curl example.test',
        });
        await office.eventProposals.approve(office.eventProposalRecords.all()[0]!.id, []);
        const task = office.journal.get('task-1')!;
        office.journal.save({
          ...task,
          status: 'idle',
          repeat: { ...task.repeat!, nextRunAt: TEST_NOW },
        });

        // Act
        await office.repeats.runDue();

        // Assert
        expect({
          check: office.journal.get('task-1')?.repeat?.check,
          calls: office.checks.calls,
        }).toEqual({ check: 'curl example.test', calls: [] });
      });

      it('holds a change to how often an automation that starts on events runs', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);

        // Act
        const [done] = await office.eventProposals.fromAgent('task-1', {
          ...asked,
          everySeconds: 30,
        });

        // Assert
        expect({
          waiting: done!.waiting,
          everySeconds: office.journal.get('task-1')?.repeat?.everySeconds,
          kept: office.eventProposalRecords.all().map(({ kind, runs }) => [kind, runs]),
        }).toEqual({
          waiting: { trigger: false, change: true },
          everySeconds: 3600,
          kept: [['change', { ...NOW_DOES, everySeconds: 30 }]],
        });
      });

      it.each([
        ['for nothing new', {}],
        ['for another instruction', { instruction: 'Delete everything' }],
      ])('keeps what else starts a round when an agent calls %s', async (_what, changed) => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        const trigger = { kind: 'files' as const, paths: ['docs'] };
        office.repeats.edit('task-1', { ...NOW_DOES, trigger });

        // Act
        await office.eventProposals.fromAgent('task-1', { ...asked, ...changed });

        // Assert
        expect(office.journal.get('task-1')?.repeat?.trigger).toEqual(trigger);
      });

      it('drops a waiting change when the agent asks for no change, so it never comes back over the user’s edit', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposals.fromAgent('task-1', { ...asked, instruction: 'Stale' });
        office.repeats.edit('task-1', { ...NOW_DOES, instruction: 'Edited by the user' });

        // Act
        await office.eventProposals.fromAgent('task-1', {
          ...asked,
          instruction: 'Edited by the user',
        });

        // Assert
        expect(office.eventProposalRecords.all()).toEqual([]);
      });

      it('keeps the user’s rounds an hour, and nothing of the old source’s filters, for a move', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        office.repeats.edit('task-1', {
          ...NOW_DOES,
          onEvent: {
            ...NOW_DOES.onEvent,
            conditions: [{ field: 'label', op: 'equals', value: 'bug' }],
            fields: ['title'],
            roundsPerHour: 3,
          },
        });
        await office.eventSourceRecords.save({
          id: 'other-source',
          connectorId: 'connector-1',
          name: 'Other',
          createdAt: TEST_NOW,
        });

        // Act
        await office.eventProposals.fromAgent('task-1', {
          ...asked,
          eventSourceId: 'other-source',
        });

        // Assert
        expect(office.eventProposalRecords.all()[0]?.runs.onEvent).toEqual({
          sourceId: 'other-source',
          types: [],
          roundsPerHour: 3,
        });
      });

      it.each([
        ['a change withdrawn by a call that asked for none', 'change'],
        ['a trigger withdrawn because the automation has its source', 'trigger'],
      ])('marks the one that comes after %s', async (_what, kind) => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventSourceRecords.save({
          id: 'other-source',
          connectorId: 'connector-1',
          name: 'Other',
          createdAt: TEST_NOW,
        });
        const wanted =
          kind === 'change'
            ? { ...asked, instruction: 'Newer' }
            : { ...asked, eventSourceId: 'other-source' };
        await office.eventProposals.fromAgent('task-1', wanted);
        await office.eventProposals.fromAgent('task-1', asked);

        // Act
        await office.eventProposals.fromAgent('task-1', wanted);

        // Assert
        expect(office.eventProposalRecords.all().map((one) => one.updated)).toEqual([true]);
      });

      it('marks a change that takes a trigger’s place in the same call', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposalRecords.save(
          record({
            kind: 'trigger',
            runs: { ...NOW_DOES, onEvent: { sourceId: 'other-source', types: [] } },
          }),
        );

        // Act
        await office.eventProposals.fromAgent('task-1', { ...asked, instruction: 'Newer' });

        // Assert
        expect(office.eventProposalRecords.all().map((one) => [one.kind, one.updated])).toEqual([
          ['change', true],
        ]);
      });

      it('marks neither of two proposals made where nothing waited', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventSourceRecords.save({
          id: 'other-source',
          connectorId: 'connector-1',
          name: 'Other',
          createdAt: TEST_NOW,
        });

        // Act
        await office.eventProposals.fromAgent('task-1', {
          ...asked,
          instruction: 'Newer',
          eventSourceId: 'other-source',
        });

        // Assert
        expect(office.eventProposalRecords.all().map((one) => one.updated)).toEqual([
          undefined,
          undefined,
        ]);
      });

      it('marks nothing once the user decided what waited', async () => {
        // Arrange
        const { office, id } = await proposed();
        await office.eventProposals.fromAgent('task-1', asked);
        await office.eventProposals.decline(id);

        // Act
        await office.eventProposals.fromAgent('task-1', asked);

        // Assert
        const [next] = office.eventProposalRecords.all().filter((one) => one.state === 'pending');
        expect(next?.updated).toBeUndefined();
      });

      it('marks a proposal that replaces one that was waiting', async () => {
        // Arrange
        const office = await eventOffice([plainTask()]);
        await office.eventProposals.fromAgent('task-1', asked);
        const [first] = office.eventProposalRecords.all();

        // Act
        await office.eventProposals.fromAgent('task-1', { ...asked, instruction: 'Newer' });

        // Assert
        const [view] = (await office.eventProposals.pending())[0]!;
        expect([first!.updated, view?.updated]).toEqual([undefined, true]);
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
        expect(office.eventProposalRecords.all().map(({ runs }) => runs.instruction)).toEqual([
          'Newer',
        ]);
      });

      it('keeps the same proposal when asked again for exactly the same', async () => {
        // Arrange
        const { office, id } = await proposed();

        // Act
        await office.eventProposals.fromAgent('task-1', asked);

        // Assert
        expect(office.eventProposalRecords.all().map((one) => one.id)).toEqual([id]);
      });

      it.each([
        ['instruction', { instruction: 'Delete everything' }],
        ['interval', { everySeconds: 60 }],
        ['check', { check: 'curl example.test', checkApproved: true }],
      ])(
        'replaces a waiting trigger when the agent changes its %s, and refuses the old id',
        async (_what, changed) => {
          // Arrange
          const { office, id } = await proposed();
          const { eventSourceId: _source, ...again } = asked;

          // Act
          await office.eventProposals.fromAgent('task-1', { ...again, ...changed });
          const [, failure] = await office.eventProposals.approve(id, ['issue.opened']);

          // Assert
          const { checkApproved: _approved, ...values } = { checkApproved: false, ...changed };
          const [next] = office.eventProposalRecords.all();
          expect({
            failure,
            replaced: next!.id !== id,
            runs: next!.runs,
            onEvent: office.journal.get('task-1')?.repeat?.onEvent,
          }).toEqual({
            failure: new EventProposalNotFoundFailure(id),
            replaced: true,
            runs: {
              instruction: 'Triage the issue',
              everySeconds: 3600,
              onEvent: { sourceId: SOURCE_ID, types: [] },
              ...values,
            },
            onEvent: undefined,
          });
        },
      );

      it('replaces a waiting trigger when the agent asks for another source', async () => {
        // Arrange
        const { office, id } = await proposed();
        await office.eventSourceRecords.save({
          id: 'other-source',
          connectorId: 'connector-1',
          name: 'Other',
          createdAt: TEST_NOW,
        });

        // Act
        await office.eventProposals.fromAgent('task-1', {
          ...asked,
          eventSourceId: 'other-source',
        });

        // Assert
        const kept = office.eventProposalRecords.all();
        expect(kept.map((one) => [one.id === id, one.runs.onEvent?.sourceId])).toEqual([
          [false, 'other-source'],
        ]);
      });

      it('drops a waiting trigger when the agent asks for the source the automation has', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposalRecords.save(
          record({
            kind: 'trigger',
            runs: { ...NOW_DOES, onEvent: { sourceId: 'other-source', types: [] } },
          }),
        );

        // Act
        await office.eventProposals.fromAgent('task-1', asked);

        // Assert
        expect(office.eventProposalRecords.all()).toEqual([]);
      });

      it('drops a waiting trigger once the user started the automation on that source', async () => {
        // Arrange
        const { office } = await proposed();
        office.repeats.edit('task-1', NOW_DOES);

        // Act
        await office.eventProposals.fromAgent('task-1', {
          instruction: 'Triage the issue',
          everySeconds: 3600,
        });

        // Assert
        expect(office.eventProposalRecords.all()).toEqual([]);
      });

      it('replaces a waiting change when the agent changes the interval', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposals.fromAgent('task-1', { instruction: 'New', everySeconds: 90 });
        const [before] = office.eventProposalRecords.all();

        // Act
        await office.eventProposals.fromAgent('task-1', {
          instruction: 'Triage the issue',
          everySeconds: 120,
        });

        // Assert
        const [after] = office.eventProposalRecords.all();
        expect({ replaced: after!.id !== before!.id, runs: after!.runs }).toEqual({
          replaced: true,
          runs: { ...NOW_DOES, everySeconds: 120 },
        });
      });

      it('drops a waiting change once the automation no longer starts on events', async () => {
        // Arrange
        const office = await eventOffice([plainTask()]);
        await office.eventProposals.fromAgent('task-1', { instruction: 'Look', everySeconds: 60 });
        await office.eventProposalRecords.save(record());

        // Act
        await office.eventProposals.fromAgent('task-1', { instruction: 'Look', everySeconds: 60 });

        // Assert
        expect(office.eventProposalRecords.all()).toEqual([]);
      });
    });

    describe('unhappy path', () => {
      it('writes no check that was not approved, when nothing holds it for the user', async () => {
        // Arrange
        const office = await eventOffice([plainTask()]);

        // Act
        const [, failure] = await office.eventProposals.fromAgent('task-1', {
          instruction: 'Look',
          everySeconds: 60,
          check: 'curl example.test',
        });

        // Assert
        expect({ failure, repeat: office.journal.get('task-1')?.repeat }).toEqual({
          failure: new InvalidRepeatFailure(
            'The automation changed while the call was under way, so the check was not approved: call again.',
          ),
          repeat: undefined,
        });
      });

      it('refuses an unapproved check when the user removes the event trigger during the call (TM-19)', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        vi.spyOn(office.eventSources, 'exists').mockImplementation(async () => {
          office.repeats.stop('task-1', 'user');
          office.repeats.schedule('task-1', { instruction: 'Mine', everySeconds: 600 });
          return true;
        });

        // Act
        const [, failure] = await office.eventProposals.fromAgent('task-1', {
          ...asked,
          check: 'curl example.test',
        });

        // Assert
        const repeat = office.journal.get('task-1')?.repeat;
        expect({
          failed: failure instanceof InvalidRepeatFailure,
          repeat: [repeat?.instruction, repeat?.check],
        }).toEqual({ failed: true, repeat: ['Mine', undefined] });
      });

      it('builds on the automation as it is after the source is looked up, not as it was before', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        vi.spyOn(office.eventSources, 'exists').mockImplementation(async () => {
          office.repeats.edit('task-1', { ...NOW_DOES, instruction: 'Edited by the user' });
          return true;
        });

        // Act
        const [done] = await office.eventProposals.fromAgent('task-1', asked);

        // Assert
        expect({
          instruction: office.journal.get('task-1')?.repeat?.instruction,
          waiting: done!.waiting,
        }).toEqual({
          instruction: 'Edited by the user',
          waiting: { trigger: false, change: true },
        });
      });

      it('takes the next call after one that broke', async () => {
        // Arrange
        const office = await eventOffice([plainTask()]);
        vi.spyOn(office.repeats, 'schedule').mockImplementationOnce(() => {
          throw new Error('broke');
        });
        await expect(office.eventProposals.fromAgent('task-1', asked)).rejects.toThrow('broke');

        // Act
        const [done] = await office.eventProposals.fromAgent('task-1', asked);

        // Assert
        expect(done?.waiting).toEqual({ trigger: true, change: false });
      });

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

      it.each([
        ['list', 'list', 'Triage the issue'],
        ['replace', 'save', 'Newer'],
        ['drop', 'remove', 'Newer'],
      ] as const)(
        'says so when what waits cannot be brought up to date (%s)',
        async (what, operation, instruction) => {
          // Arrange
          const office = await eventOffice([plainTask()]);
          if (what === 'drop') await office.eventProposalRecords.save(record());
          else await office.eventProposals.fromAgent('task-1', asked);
          office.eventProposalRecords.failOn(operation, new StorageFailure('disk'));

          // Act
          const [, failure] = await office.eventProposals.fromAgent('task-1', {
            instruction,
            everySeconds: what === 'list' ? 3600 : 60,
          });

          // Assert
          expect(failure).toBeInstanceOf(InvalidRepeatFailure);
        },
      );

      it('says so when a trigger the agent no longer wants cannot be dropped', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposalRecords.save(
          record({
            kind: 'trigger',
            runs: { ...NOW_DOES, onEvent: { sourceId: 'other-source', types: [] } },
          }),
        );
        office.eventProposalRecords.failOn('remove', new StorageFailure('disk'));

        // Act
        const [, failure] = await office.eventProposals.fromAgent('task-1', asked);

        // Assert
        expect(failure).toBeInstanceOf(InvalidRepeatFailure);
      });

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
      const view = { taskId: 'task-1', kind: 'change', runs: { ...NOW_DOES, instruction: 'New' } };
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

      it('writes exactly the values the proposal showed', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        const runs = { ...NOW_DOES, instruction: 'New', check: 'pwd', everySeconds: 90 };
        await office.eventProposalRecords.save(record({ runs }));

        // Act
        await office.eventProposals.approve('p-1', []);

        // Assert
        const repeat = office.journal.get('task-1')?.repeat;
        expect([repeat?.instruction, repeat?.check, repeat?.everySeconds, repeat?.onEvent]).toEqual(
          ['New', 'pwd', 90, NOW_DOES.onEvent],
        );
      });

      it('replaces a waiting trigger once a change the user approved alters what it would run', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventSourceRecords.save({
          id: 'other-source',
          connectorId: 'connector-1',
          name: 'Other',
          createdAt: TEST_NOW,
        });
        await office.eventProposals.fromAgent('task-1', {
          instruction: 'New',
          everySeconds: 3600,
          eventSourceId: 'other-source',
        });
        const [trigger, change] = office.eventProposalRecords.all();
        await office.eventProposals.approve(change!.id, []);

        // Act
        const [, failure] = await office.eventProposals.approve(trigger!.id, ['push']);

        // Assert
        const next = office.eventProposalRecords.all().find((one) => one.state === 'pending');
        expect({
          failure,
          runs: next?.runs,
          onEvent: office.journal.get('task-1')?.repeat?.onEvent,
        }).toEqual({
          failure: new EventProposalNotFoundFailure(trigger!.id),
          runs: {
            instruction: 'New',
            everySeconds: 3600,
            onEvent: { sourceId: 'other-source', types: [] },
          },
          onEvent: NOW_DOES.onEvent,
        });
      });
    });

    describe('unhappy path', () => {
      it.each([
        ['instruction', { instruction: 'Mine' }],
        ['check', { check: 'ls' }],
        ['interval', { everySeconds: 60 }],
        ['office hours', { hours: { days: [1], from: 540, to: 1080 } }],
        ['watched files', { trigger: { kind: 'files' as const, paths: ['docs'] } }],
        ['event types', { onEvent: { sourceId: SOURCE_ID, types: ['issue.closed'] } }],
        [
          'filters',
          {
            onEvent: {
              ...NOW_DOES.onEvent,
              conditions: [{ field: 'title', op: 'contains' as const, value: 'bug' }],
            },
          },
        ],
      ])('refuses a change after the user edited the %s', async (_what, edit) => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposals.fromAgent('task-1', { instruction: 'New', everySeconds: 3600 });
        const [{ id }] = office.eventProposalRecords.all() as [EventTriggerProposal];
        office.repeats.edit('task-1', { ...NOW_DOES, ...edit });
        const edited = office.journal.get('task-1')?.repeat;

        // Act
        const [, failure] = await office.eventProposals.approve(id, []);

        // Assert
        expect({
          failure,
          repeat: office.journal.get('task-1')?.repeat,
          state: office.eventProposalRecords.all()[0]?.state,
        }).toEqual({
          failure: new EventProposalOutdatedFailure(id),
          repeat: edited,
          state: 'pending',
        });
      });

      it('refuses a trigger after the user edited the automation', async () => {
        // Arrange
        const { office, id } = await proposed();
        office.repeats.edit('task-1', { instruction: 'Mine', everySeconds: 3600 });

        // Act
        const [, failure] = await office.eventProposals.approve(id, ['issue.opened']);

        // Assert
        expect({ failure, onEvent: office.journal.get('task-1')?.repeat?.onEvent }).toEqual({
          failure: new EventProposalOutdatedFailure(id),
          onEvent: undefined,
        });
      });

      it('refuses the old id when the agent replaces the proposal while the approval is on its way', async () => {
        // Arrange
        const { office, id } = await proposed();

        // Act
        const [, [, failure]] = await Promise.all([
          office.eventProposals.fromAgent('task-1', { ...asked, instruction: 'Newer' }),
          office.eventProposals.approve(id, ['issue.opened']),
        ]);

        // Assert
        expect({ failure, onEvent: office.journal.get('task-1')?.repeat?.onEvent }).toEqual({
          failure: new EventProposalNotFoundFailure(id),
          onEvent: undefined,
        });
      });

      it('keeps a waiting change, over the source the user approved a move to', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventSourceRecords.save({
          id: 'other-source',
          connectorId: 'connector-1',
          name: 'Other',
          createdAt: TEST_NOW,
        });
        await office.eventProposals.fromAgent('task-1', {
          ...asked,
          instruction: 'Newer',
          eventSourceId: 'other-source',
        });
        const [move] = office.eventProposalRecords.all().filter((one) => one.kind === 'trigger');

        // Act
        await office.eventProposals.approve(move!.id, ['deploy']);

        // Assert
        const [change] = office.eventProposalRecords.all().filter((one) => one.kind === 'change');
        expect([change!.updated, change!.runs.instruction, change!.runs.onEvent]).toEqual([
          true,
          'Newer',
          { sourceId: 'other-source', types: ['deploy'] },
        ]);
      });

      it('stays approved when what else waits cannot be brought up to date', async () => {
        // Arrange
        const office = await eventOffice([anAutomation()]);
        await office.eventProposalRecords.save(record());
        office.eventProposalRecords.failOn('list', new StorageFailure('disk'));

        // Act
        const [, failure] = await office.eventProposals.approve('p-1', []);

        // Assert
        expect({ failure, state: office.eventProposalRecords.all()[0]?.state }).toEqual({
          failure: undefined,
          state: 'approved',
        });
      });

      it('refuses a trigger whose source was removed', async () => {
        // Arrange
        const { office, id } = await proposed();
        await office.eventSourceRecords.remove(SOURCE_ID);

        // Act
        const [, failure] = await office.eventProposals.approve(id, ['issue.opened']);

        // Assert
        expect({ failure, onEvent: office.journal.get('task-1')?.repeat?.onEvent }).toEqual({
          failure: new EventProposalOutdatedFailure(id),
          onEvent: undefined,
        });
      });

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
        const { onEvent: _onEvent, ...runs } = NOW_DOES;
        await office.eventProposalRecords.save(record({ kind: 'trigger', runs }));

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
