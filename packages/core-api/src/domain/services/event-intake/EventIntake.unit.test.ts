import { mock } from '@jsfsi-core/ts-crossplatform';
import {
  anAutomation,
  eventBody,
  eventOffice,
  SECRET,
  SOURCE_ID,
} from '../../../../test/EventTesting';
import { flush } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { DEDUPE_WINDOW_MS } from '../../models/EventLogs';
import {
  EVENT_FLOOD_EVENTS,
  EVENT_FLOOD_WINDOW_MS,
  EVENT_PREAUTH_PER_MINUTE,
  EVENT_SOURCE_PER_MINUTE,
  EVENT_UNPROVEN_PER_MINUTE,
  EVENT_UNPROVEN_READING,
  EVENT_UNPROVEN_READING_PER_PEER,
  HOUR_MS,
  MINUTE_MS,
} from '../../models/EventRateLimits';
import { EventRefusedFailure } from '../../models/EventRefusedFailure';
import { EventSourcePausedFailure } from '../../models/EventSourcePausedFailure';
import { EventTooManyFailure } from '../../models/EventTooManyFailure';
import { EventUnauthorizedFailure } from '../../models/EventUnauthorizedFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { EventRounds } from '../event-rounds/EventRounds';
import { EventIntake, REFUSED_BEFORE_NOTICE } from './EventIntake';

const issue = (id: string, more: Record<string, unknown> = {}) =>
  eventBody({ type: 'issue.opened', id, ...more });

async function office(tasks = [anAutomation()]) {
  const test = await eventOffice(tasks);
  const [source] = await test.eventSourceRecords.get(SOURCE_ID);
  return { ...test, source: source! };
}

describe('EventIntake', () => {
  describe('authenticate', () => {
    it('knows the source by its secret', async () => {
      // Arrange
      const test = await office();

      // Act
      const [source, failure] = await test.eventIntake.authenticate(SOURCE_ID, SECRET);

      // Assert
      expect([source?.id, failure]).toEqual([SOURCE_ID, undefined]);
    });

    it.each([
      ['a wrong secret', SOURCE_ID, 'evs_not-the-secret'],
      ['no secret', SOURCE_ID, ''],
      ['a source that is not there', 'f'.repeat(32), SECRET],
      ['an address that is not an id', '../../etc/passwd', SECRET],
      ['an id that is too short', 'abc', SECRET],
    ])('answers %s the same way', async (_name, sourceId, presented) => {
      // Arrange
      const test = await office();

      // Act
      const [, failure] = await test.eventIntake.authenticate(sourceId, presented);

      // Assert
      expect(failure).toEqual(new EventUnauthorizedFailure());
    });

    it('does not take the office’s own token for a source’s secret', async () => {
      // Arrange
      const test = await office();
      test.officeSecrets.secrets = ['the-office-token-0123456789'];

      // Act
      const [, failure] = await test.eventIntake.authenticate(
        SOURCE_ID,
        'the-office-token-0123456789',
      );

      // Assert
      expect(failure).toEqual(new EventUnauthorizedFailure());
    });

    it('tells the user after ten wrong secrets in a row on a source that exists, once, and touches no limit', async () => {
      // Arrange
      const test = await office();
      for (let index = 0; index < REFUSED_BEFORE_NOTICE - 1; index += 1) {
        await test.eventIntake.authenticate(SOURCE_ID, 'wrong');
      }
      const before = test.notices.list().length;

      // Act
      await test.eventIntake.authenticate(SOURCE_ID, 'wrong');
      for (let index = 0; index < 100; index += 1) {
        await test.eventIntake.authenticate(SOURCE_ID, 'wrong');
      }

      // Assert
      expect({
        before,
        notices: test.notices.list().filter((notice) => notice.kind === 'eventSourceRefused'),
        paused: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt,
      }).toEqual({
        before: 0,
        notices: [
          expect.objectContaining({
            kind: 'eventSourceRefused',
            sourceId: SOURCE_ID,
            sourceName: 'Tracker',
            count: 10,
          }),
        ],
        paused: undefined,
      });
    });

    it('lets the right secret through after a thousand wrong ones, with the source’s own limit untouched and the source not paused', async () => {
      // Arrange
      const test = await office();
      for (let index = 0; index < 1000; index += 1) {
        await test.eventIntake.authenticate(SOURCE_ID, `wrong-${index}`);
      }

      // Act
      const [source] = await test.eventIntake.authenticate(SOURCE_ID, SECRET);
      const taken = [];
      for (let index = 0; index < EVENT_SOURCE_PER_MINUTE; index += 1)
        taken.push(await test.eventIntake.take(source!));

      // Assert
      expect({
        known: source?.id,
        allTaken: taken.every(([, failure]) => failure === undefined),
        paused: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt,
      }).toEqual({ known: SOURCE_ID, allTaken: true, paused: undefined });
    });

    it('tells nobody, and keeps no count, for wrong secrets sent to sources that are not there', async () => {
      // Arrange
      const test = await office();

      // Act
      for (let index = 0; index < REFUSED_BEFORE_NOTICE * 3; index += 1) {
        await test.eventIntake.authenticate('f'.repeat(32), 'wrong');
        await test.eventIntake.authenticate(`not-an-id-${index}`, 'wrong');
      }
      for (let index = 0; index < REFUSED_BEFORE_NOTICE - 1; index += 1) {
        await test.eventIntake.authenticate(SOURCE_ID, 'wrong');
      }

      // Assert
      expect(test.notices.list().filter((notice) => notice.kind === 'eventSourceRefused')).toEqual(
        [],
      );
    });

    it('counts the wrong secrets of each source on its own', async () => {
      // Arrange
      const test = await office();
      await test.eventSourceRecords.save({ ...test.source, id: 'b'.repeat(32), name: 'Other' });
      await test.eventSourceSecrets.save({
        id: 'b'.repeat(32),
        secretDigest: test.eventSecrets.digest(SECRET),
      });

      // Act
      for (let index = 0; index < REFUSED_BEFORE_NOTICE - 1; index += 1) {
        await test.eventIntake.authenticate(SOURCE_ID, 'wrong');
        await test.eventIntake.authenticate('b'.repeat(32), 'wrong');
      }

      // Assert
      expect(test.notices.list().filter((notice) => notice.kind === 'eventSourceRefused')).toEqual(
        [],
      );
    });

    it('starts the count again after the right secret', async () => {
      // Arrange
      const test = await office();
      for (let index = 0; index < REFUSED_BEFORE_NOTICE - 1; index += 1) {
        await test.eventIntake.authenticate(SOURCE_ID, 'wrong');
      }
      await test.eventIntake.authenticate(SOURCE_ID, SECRET);

      // Act
      for (let index = 0; index < REFUSED_BEFORE_NOTICE - 1; index += 1) {
        await test.eventIntake.authenticate(SOURCE_ID, 'wrong');
      }

      // Assert
      expect(test.notices.list().filter((notice) => notice.kind === 'eventSourceRefused')).toEqual(
        [],
      );
    });

    it.each(['sources', 'secrets'] as const)(
      'says so when the %s cannot be read',
      async (which) => {
        // Arrange
        const test = await office();
        (which === 'sources' ? test.eventSourceRecords : test.eventSourceSecrets).failOn(
          'get',
          new StorageFailure('disk'),
        );

        // Act
        const [, failure] = await test.eventIntake.authenticate(SOURCE_ID, SECRET);

        // Assert
        expect(failure).toEqual(new StorageFailure('disk'));
      },
    );
  });

  describe('limits', () => {
    it('takes 300 wrong secrets of anyone in a minute, and refuses the next', async () => {
      // Arrange
      const test = await office();
      for (let index = 0; index < EVENT_PREAUTH_PER_MINUTE; index += 1)
        test.eventIntake.failedCheck();

      // Act
      const [, failure] = test.eventIntake.failedCheck();

      // Assert
      expect(failure).toBeInstanceOf(EventTooManyFailure);
    });

    it('takes 60 requests a minute from a source and refuses the next with a time to wait', async () => {
      // Arrange
      const test = await office();
      for (let index = 0; index < EVENT_SOURCE_PER_MINUTE; index += 1)
        await test.eventIntake.take(test.source);

      // Act
      const [, failure] = await test.eventIntake.take(test.source);

      // Assert
      expect(failure).toEqual(new EventTooManyFailure(60));
    });

    it('takes nothing from a source paused for flooding, and does not count it again', async () => {
      // Arrange
      const test = await office();

      // Act
      const [, failure] = await test.eventIntake.take({ ...test.source, pausedAt: TEST_NOW });

      // Assert
      expect({ failure, noticed: test.notices.list() }).toEqual({
        failure: new EventSourcePausedFailure(),
        noticed: [],
      });
    });

    describe('flood pause', () => {
      const flood = async (test: Awaited<ReturnType<typeof office>>, count: number) => {
        const last = [];
        for (let index = 0; index < count; index += 1)
          last.push((await test.eventIntake.take(test.source))[1]);
        return last;
      };

      it('pauses a source at the 601st authenticated event in ten minutes, tells the user once and notes it', async () => {
        // Arrange
        const test = await office();
        const before = await flood(test, EVENT_FLOOD_EVENTS);

        // Act
        const [, tripped] = await test.eventIntake.take(test.source);
        const [, over] = await test.eventIntake.take(test.source);

        // Assert
        expect({
          before: before.some((failure) => failure instanceof EventSourcePausedFailure),
          tripped,
          over,
          pausedAt: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt,
          notices: test.notices.list().filter((notice) => notice.kind === 'eventSourcePaused'),
          history: test.eventLogRecords
            .find(SOURCE_ID)
            ?.history.filter((line) => line.reason === 'flood'),
        }).toEqual({
          before: false,
          tripped: new EventSourcePausedFailure(),
          over: new EventSourcePausedFailure(),
          pausedAt: TEST_NOW,
          notices: [
            expect.objectContaining({
              kind: 'eventSourcePaused',
              sourceId: SOURCE_ID,
              sourceName: 'Tracker',
            }),
          ],
          history: [expect.objectContaining({ outcome: 'refused', reason: 'flood' })],
        });
      });

      it('does not pause a source that took 600 events, however spread, or whose 601st comes after ten minutes', async () => {
        // Arrange
        const test = await office();
        await flood(test, EVENT_FLOOD_EVENTS);
        test.clock.set(new Date(Date.parse(TEST_NOW) + EVENT_FLOOD_WINDOW_MS).toISOString());

        // Act
        const [, failure] = await test.eventIntake.take(test.source);

        // Assert
        expect({ failure, pausedAt: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt }).toEqual({
          failure: undefined,
          pausedAt: undefined,
        });
      });

      it('does not pause a source for 601 wrong secrets, whatever their number', async () => {
        // Arrange
        const test = await office();

        // Act
        for (let index = 0; index <= EVENT_FLOOD_EVENTS; index += 1)
          await test.eventIntake.authenticate(SOURCE_ID, `wrong-${index}`);

        // Assert
        expect({
          pausedAt: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt,
          paused: test.notices.list().filter((notice) => notice.kind === 'eventSourcePaused'),
        }).toEqual({ pausedAt: undefined, paused: [] });
      });

      it('answers paused all the same when the pause could not be kept, tells nothing, and tries again on the next request', async () => {
        // Arrange
        const test = await office();
        await flood(test, EVENT_FLOOD_EVENTS);
        test.eventSourceRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const [, tripped] = await test.eventIntake.take(test.source);
        const unkept = {
          pausedAt: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt,
          notices: test.notices.list().filter((notice) => notice.kind === 'eventSourcePaused'),
          history: test.eventLogRecords
            .find(SOURCE_ID)
            ?.history.filter((line) => line.reason === 'flood'),
        };
        test.eventSourceRecords.recover('save');
        const [, retried] = await test.eventIntake.take(test.source);

        // Assert
        expect({
          tripped,
          unkept,
          retried,
          pausedAt: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt,
          notices: test.notices.list().filter((notice) => notice.kind === 'eventSourcePaused')
            .length,
        }).toEqual({
          tripped: new EventSourcePausedFailure(),
          unkept: { pausedAt: undefined, notices: [], history: undefined },
          retried: new EventSourcePausedFailure(),
          pausedAt: TEST_NOW,
          notices: 1,
        });
      });

      it('pauses once, with one notice and one history line, when two requests over the line arrive together', async () => {
        // Arrange
        const test = await office();
        await flood(test, EVENT_FLOOD_EVENTS);

        // Act
        const results = await Promise.all([
          test.eventIntake.take(test.source),
          test.eventIntake.take(test.source),
        ]);

        // Assert
        expect({
          failures: results.map(([, failure]) => failure),
          notices: test.notices.list().filter((notice) => notice.kind === 'eventSourcePaused')
            .length,
          history: test.eventLogRecords
            .find(SOURCE_ID)
            ?.history.filter((line) => line.reason === 'flood').length,
        }).toEqual({
          failures: [new EventSourcePausedFailure(), new EventSourcePausedFailure()],
          notices: 1,
          history: 1,
        });
      });

      it('retries once when a concurrent pair follows a failed save', async () => {
        // Arrange
        const test = await office();
        await flood(test, EVENT_FLOOD_EVENTS);
        test.eventSourceRecords.failOn('save', new StorageFailure('disk'));
        await test.eventIntake.take(test.source);
        test.eventSourceRecords.recover('save');

        // Act
        await Promise.all([test.eventIntake.take(test.source), test.eventIntake.take(test.source)]);

        // Assert
        expect({
          pausedAt: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt,
          notices: test.notices.list().filter((notice) => notice.kind === 'eventSourcePaused')
            .length,
          history: test.eventLogRecords
            .find(SOURCE_ID)
            ?.history.filter((line) => line.reason === 'flood').length,
        }).toEqual({ pausedAt: TEST_NOW, notices: 1, history: 1 });
      });

      it('does not bring back a source removed meanwhile, nor pause again one a racing request paused', async () => {
        // Arrange
        const test = await office();
        await flood(test, EVENT_FLOOD_EVENTS);
        await test.eventSourceRecords.remove(SOURCE_ID);

        // Act
        const [, removed] = await test.eventIntake.take(test.source);
        await test.eventSourceRecords.save({ ...test.source, pausedAt: TEST_NOW });
        const [, racing] = await test.eventIntake.take(test.source);
        await test.eventSourceRecords.save({ ...test.source });
        test.eventSourceRecords.failOn('get', new StorageFailure('disk'));
        const [, unread] = await test.eventIntake.take(test.source);

        // Assert
        expect({
          removed,
          racing,
          unread,
          notices: test.notices.list().filter((notice) => notice.kind === 'eventSourcePaused'),
        }).toEqual({
          removed: new EventSourcePausedFailure(),
          racing: new EventSourcePausedFailure(),
          unread: new EventSourcePausedFailure(),
          notices: [],
        });
      });
    });
  });

  describe('receive', () => {
    it('gives an event to the automation that started on its type and notes it in the history', async () => {
      // Arrange
      const test = await office();

      // Act
      const [, failure] = await test.eventIntake.receive(test.source, issue('evt-1'));
      await flush();

      // Assert
      expect({
        failure,
        prompt: test.runtime.lastSession.prompts[0]?.startsWith('[Event run 1] Triage the issue'),
        history: test.eventLogRecords
          .find(SOURCE_ID)
          ?.history.map(({ outcome, type, id, taskId }) => ({
            outcome,
            type,
            id,
            taskId,
          })),
      }).toEqual({
        failure: undefined,
        prompt: true,
        history: [{ outcome: 'round', type: 'issue.opened', id: 'evt-1', taskId: 'task-1' }],
      });
    });

    it('counts an event once, though it writes a line for each automation that wants it', async () => {
      // Arrange
      const test = await office([
        anAutomation({}, { id: 'task-1' }),
        anAutomation({}, { id: 'task-2' }),
        anAutomation({}, { id: 'task-3' }),
      ]);

      // Act
      await test.eventIntake.receive(test.source, issue('evt-1'));
      await flush();

      // Assert
      expect({
        lines: test.eventLogRecords.find(SOURCE_ID)?.history.length,
        today: await test.eventHistory.today(SOURCE_ID),
      }).toEqual({ lines: 3, today: { accepted: 1, refused: 0 } });
    });

    it('answers without waiting for the round', async () => {
      // Arrange
      const test = await office();
      const never = mock<typeof test.repeats>({ runEvent: () => new Promise(() => undefined) });
      const intake = new EventIntake(
        test.eventSourceRecords,
        test.eventSourceSecrets,
        test.eventSecrets,
        test.eventRateLimits,
        test.eventPayload,
        test.eventSignature,
        test.eventFilter,
        test.eventHistory,
        new EventRounds(
          test.journal,
          never,
          test.repeatModel,
          test.eventRateLimits,
          test.eventHistory,
          test.eventSourceRecords,
          test.officeSecrets,
          test.eventBlock,
          test.eventFilter,
          test.ids,
          test.clock,
        ),
        test.journal,
        test.notices,
        test.ids,
        test.clock,
      );

      // Act
      const [, failure] = await intake.receive(test.source, issue('evt-1'));

      // Assert
      expect(failure).toBeUndefined();
    });

    it('writes a line saying nothing matched when no automation wants the type', async () => {
      // Arrange
      const test = await office();

      // Act
      const [, failure] = await test.eventIntake.receive(
        test.source,
        eventBody({ type: 'issue.closed', id: 'evt-1' }),
      );
      await flush();

      // Assert
      expect({
        failure,
        sessions: test.runtime.sessions.length,
        outcome: test.eventLogRecords.find(SOURCE_ID)?.history.map(({ outcome }) => outcome),
      }).toEqual({ failure: undefined, sessions: 0, outcome: ['noMatch'] });
    });

    it('starts nothing for an event whose data fails a condition, and writes a no match line (AC-4)', async () => {
      // Arrange
      const test = await office([
        anAutomation({
          onEvent: {
            sourceId: SOURCE_ID,
            types: ['issue.opened'],
            conditions: [{ field: 'label', op: 'equals', value: 'bug' }],
          },
        }),
      ]);

      // Act
      const [, failure] = await test.eventIntake.receive(
        test.source,
        eventBody({ type: 'issue.opened', id: 'evt-1', data: { label: 'docs' } }),
      );
      await flush();

      // Assert
      expect({
        failure,
        sessions: test.runtime.sessions.length,
        outcome: test.eventLogRecords.find(SOURCE_ID)?.history.map(({ outcome }) => outcome),
      }).toEqual({ failure: undefined, sessions: 0, outcome: ['noMatch'] });
    });

    it("remembers the names of an event's data fields for the picker, never their values", async () => {
      // Arrange
      const test = await office([]);

      // Act
      await test.eventIntake.receive(
        test.source,
        eventBody({
          type: 'issue.opened',
          id: 'evt-1',
          data: { title: 'secret-looking-value', label: 'bug' },
        }),
      );
      await test.eventIntake.receive(test.source, eventBody({ type: 'ping', id: 'evt-2' }));

      // Assert
      expect(test.eventLogRecords.find(SOURCE_ID)?.dataFields).toEqual(['title', 'label']);
      expect(JSON.stringify(test.eventLogRecords.find(SOURCE_ID))).not.toContain(
        'secret-looking-value',
      );
    });

    it('starts a round for an event whose data holds the condition', async () => {
      // Arrange
      const test = await office([
        anAutomation({
          onEvent: {
            sourceId: SOURCE_ID,
            types: ['issue.opened'],
            conditions: [{ field: 'label', op: 'equals', value: 'bug' }],
          },
        }),
      ]);

      // Act
      await test.eventIntake.receive(
        test.source,
        eventBody({ type: 'issue.opened', id: 'evt-1', data: { label: 'bug' } }),
      );
      await flush();

      // Assert
      expect(test.runtime.sessions.flatMap((session) => session.prompts).length).toBe(1);
    });

    it('answers the same for a paused automation, starts nothing and writes a line', async () => {
      // Arrange
      const test = await office([anAutomation({ paused: true })]);

      // Act
      const [, failure] = await test.eventIntake.receive(test.source, issue('evt-1'));
      await flush();

      // Assert
      expect({
        failure,
        sessions: test.runtime.sessions.length,
        outcome: test.eventLogRecords.find(SOURCE_ID)?.history.map(({ outcome }) => outcome),
      }).toEqual({ failure: undefined, sessions: 0, outcome: ['paused'] });
    });

    it('does not give an automation on another source the event', async () => {
      // Arrange
      const test = await office([
        anAutomation({ onEvent: { sourceId: 'another', types: ['issue.opened'] } }),
      ]);

      // Act
      await test.eventIntake.receive(test.source, issue('evt-1'));
      await flush();

      // Assert
      expect(test.runtime.sessions.length).toBe(0);
    });

    it('refuses an id it saw in the last 24 hours, and takes it again once the window is over', async () => {
      // Arrange
      const test = await office([]);
      await test.eventIntake.receive(test.source, issue('evt-1'));

      // Act
      const [, replayed] = await test.eventIntake.receive(test.source, issue('evt-1'));
      test.clock.set(new Date(Date.parse(TEST_NOW) + DEDUPE_WINDOW_MS - 1).toISOString());
      const [, almost] = await test.eventIntake.receive(test.source, issue('evt-1'));
      test.clock.set(new Date(Date.parse(TEST_NOW) + DEDUPE_WINDOW_MS).toISOString());
      const [, later] = await test.eventIntake.receive(test.source, issue('evt-1'));

      // Assert
      expect([replayed, almost, later]).toEqual([
        new EventRefusedFailure('duplicate'),
        new EventRefusedFailure('duplicate'),
        undefined,
      ]);
    });

    it('keeps the ids of two sources apart', async () => {
      // Arrange
      const test = await office([]);
      await test.eventIntake.receive(test.source, issue('evt-1'));

      // Act
      const [, failure] = await test.eventIntake.receive(
        { ...test.source, id: 'other-source' },
        issue('evt-1'),
      );

      // Assert
      expect(failure).toBeUndefined();
    });

    it('does not remember the id of an event it refused, so the sender can send it again right', async () => {
      // Arrange
      const test = await office([]);
      const [, refused] = await test.eventIntake.receive(
        test.source,
        eventBody({ type: 'issue.opened', id: 'evt-1', data: 'not an object' }),
      );

      // Act
      const [, again] = await test.eventIntake.receive(test.source, issue('evt-1'));

      // Assert
      expect({
        refused,
        again,
        history: test.eventLogRecords
          .find(SOURCE_ID)
          ?.history.map(({ outcome, reason }) => [outcome, reason]),
      }).toEqual({
        refused: new EventRefusedFailure('shape'),
        again: undefined,
        history: [
          ['refused', 'shape'],
          ['noMatch', undefined],
        ],
      });
    });

    it('writes a line for a replayed id with its type and id', async () => {
      // Arrange
      const test = await office([]);
      await test.eventIntake.receive(test.source, issue('evt-1'));

      // Act
      await test.eventIntake.receive(test.source, issue('evt-1'));

      // Assert
      expect(test.eventLogRecords.find(SOURCE_ID)?.history.at(-1)).toEqual({
        at: TEST_NOW,
        outcome: 'duplicate',
        type: 'issue.opened',
        id: 'evt-1',
        size: issue('evt-1').length,
      });
    });

    it('says so when the event log cannot be kept', async () => {
      // Arrange
      const test = await office([]);
      test.eventLogRecords.failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.eventIntake.receive(test.source, issue('evt-1'));

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('keeps no data, summary or secret in what it writes to disk', async () => {
      // Arrange
      const test = await office([]);

      // Act
      await test.eventIntake.receive(
        test.source,
        issue('evt-1', {
          summary: 'summary-the-sender-wrote',
          data: { password: 'hunter2-hunter2', note: 'note-the-sender-wrote' },
        }),
      );

      // Assert
      const kept = JSON.stringify(test.eventLogRecords.all());
      expect([
        kept.includes('hunter2'),
        kept.includes('summary-the-sender-wrote'),
        kept.includes('note-the-sender-wrote'),
        kept.includes('evt-1'),
      ]).toEqual([false, false, false, true]);
    });

    it('cleans the type and id the sender chose before it writes them in the history', async () => {
      // Arrange
      const test = await office([]);

      // Act
      await test.eventIntake.receive(
        test.source,
        eventBody({ type: 'a\u001b[31mb\nc', id: 'evt‮-1' }),
      );

      // Assert
      expect(
        test.eventLogRecords.find(SOURCE_ID)?.history.map(({ type, id }) => [type, id]),
      ).toEqual([['a[31mb\nc', 'evt-1']]);
    });

    it('goes through events one at a time, so one id is not taken twice', async () => {
      // Arrange
      const test = await office([]);

      // Act
      const results = await Promise.all([
        test.eventIntake.receive(test.source, issue('evt-1')),
        test.eventIntake.receive(test.source, issue('evt-1')),
      ]);

      // Assert
      expect(results.map(([, failure]) => failure?.constructor.name)).toEqual([
        undefined,
        'EventRefusedFailure',
      ]);
    });

    it('goes on with the next event after one that could not be handled', async () => {
      // Arrange
      const test = await office([]);
      vi.spyOn(test.eventLogRecords, 'get').mockRejectedValueOnce(new Error('disk gone'));
      const broken = test.eventIntake.receive(test.source, issue('evt-1'));
      await broken.catch(() => undefined);

      // Act
      const [, failure] = await test.eventIntake.receive(test.source, issue('evt-2'));

      // Assert
      expect(failure).toBeUndefined();
    });
  });

  describe('signed events', () => {
    const KEY = 'evk_signing-key-of-the-fake-source';

    async function signingOffice(tasks = [anAutomation()]) {
      const test = await office(tasks);
      await test.eventSourceRecords.save({ ...test.source, signing: true });
      await test.eventSourceSecrets.save({
        id: SOURCE_ID,
        secretDigest: test.eventSecrets.digest(SECRET),
        signingKey: KEY,
      });
      const [signing] = await test.eventSourceRecords.get(SOURCE_ID);
      const sign = (body: Buffer, id: string, seconds = Date.parse(TEST_NOW) / 1000, key = KEY) => {
        const timestamp = String(seconds);
        const message = Buffer.concat([Buffer.from(`${timestamp}.${id}.`), body]);
        return { timestamp, signature: `sha256=${test.eventSecrets.sign(key, message)}` };
      };
      return { ...test, source: signing!, sign };
    }

    it('takes an event signed with the key of its source', async () => {
      // Arrange
      const test = await signingOffice();
      const body = issue('evt-1');

      // Act
      const [, failure] = await test.eventIntake.receive(
        test.source,
        body,
        test.sign(body, 'evt-1'),
      );

      // Assert
      expect([failure, test.eventLogRecords.find(SOURCE_ID)?.history.at(-1)?.outcome]).toEqual([
        undefined,
        'round',
      ]);
    });

    it.each([
      ['a signature made with another key', 'evk_other', 0],
      ['a timestamp 5 minutes and 1 ms away', KEY, -300.001],
      ['no proof at all', undefined, 0],
    ])('refuses %s, writes a line, and does not remember the id', async (_name, key, skew) => {
      // Arrange
      const test = await signingOffice();
      const body = issue('evt-1');
      const bad = key ? test.sign(body, 'evt-1', Date.parse(TEST_NOW) / 1000 + skew, key) : {};
      const [, refused] = await test.eventIntake.receive(test.source, body, bad);

      // Act
      const [, again] = await test.eventIntake.receive(test.source, body, test.sign(body, 'evt-1'));

      // Assert
      expect({
        refused,
        again,
        history: test.eventLogRecords
          .find(SOURCE_ID)
          ?.history.map(({ outcome, reason }) => [outcome, reason]),
      }).toEqual({
        refused: new EventRefusedFailure('signature'),
        again: undefined,
        history: [
          ['refused', 'signature'],
          ['round', undefined],
        ],
      });
    });

    it('refuses an event whose signing key was not kept, rather than let it in', async () => {
      // Arrange
      const test = await signingOffice();
      await test.eventSourceSecrets.save({
        id: SOURCE_ID,
        secretDigest: test.eventSecrets.digest(SECRET),
      });
      const body = issue('evt-1');

      // Act
      const [, failure] = await test.eventIntake.receive(
        test.source,
        body,
        test.sign(body, 'evt-1'),
      );

      // Assert
      expect(failure).toEqual(new EventRefusedFailure('signature'));
    });

    it('says so when the key cannot be read', async () => {
      // Arrange
      const test = await signingOffice();
      const body = issue('evt-1');
      test.eventSourceSecrets.failOn('get', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.eventIntake.receive(
        test.source,
        body,
        test.sign(body, 'evt-1'),
      );

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('does not ask a source that does not sign for a signature', async () => {
      // Arrange
      const test = await office();

      // Act
      const [, failure] = await test.eventIntake.receive(test.source, issue('evt-1'), {});

      // Assert
      expect(failure).toBeUndefined();
    });

    /** An event signed now, and what the intake did with it. */
    async function send(test: Awaited<ReturnType<typeof signingOffice>>, id: string, key = KEY) {
      const body = issue(id);
      const now = Date.parse(test.clock.now()) / 1000;
      const [, failure] = await test.eventIntake.receive(
        test.source,
        body,
        test.sign(body, id, now, key),
      );
      return failure;
    }

    const paused = (test: Awaited<ReturnType<typeof signingOffice>>) =>
      test.eventSourceRecords.find(SOURCE_ID)?.pausedAt;

    const badSignatures = (test: Awaited<ReturnType<typeof signingOffice>>) =>
      test.notices.list().filter((notice) => notice.kind === 'eventSourceBadSignature');

    it('counts no wrong signature towards the source’s limits, and never pauses it for them', async () => {
      // Arrange
      const test = await signingOffice();
      for (let index = 0; index <= EVENT_FLOOD_EVENTS; index += 1)
        await send(test, `bad-${index}`, 'evk_other');

      // Act
      const failure = await send(test, 'evt-1');

      // Assert
      expect({ failure, paused: paused(test) }).toEqual({
        failure: undefined,
        paused: undefined,
      });
    });

    it('tells a sender of wrong signatures to wait past its minute’s share, and writes no more lines for it', async () => {
      // Arrange
      const test = await signingOffice();
      for (let index = 0; index < EVENT_UNPROVEN_PER_MINUTE; index += 1)
        await send(test, `bad-${index}`, 'evk_other');

      // Act
      const failure = await send(test, 'bad-over', 'evk_other');
      await test.eventIntake.refused(test.source, 'too-large', 70000);

      // Assert
      expect({
        failure,
        lines: test.eventLogRecords.find(SOURCE_ID)?.history.length,
      }).toEqual({
        failure: new EventTooManyFailure(60),
        lines: EVENT_UNPROVEN_PER_MINUTE,
      });
    });

    it('does not count a duplicate towards the pause', async () => {
      // Arrange
      const test = await signingOffice();
      await send(test, 'evt-1');
      for (let index = 0; index <= EVENT_FLOOD_EVENTS; index += 1) await send(test, 'evt-1');

      // Act
      const failure = await send(test, 'evt-2');

      // Assert
      expect({ failure, paused: paused(test) }).toEqual({
        failure: undefined,
        paused: undefined,
      });
    });

    it('holds verified events to the minute’s limit, and keeps no id of one it turned away', async () => {
      // Arrange
      const test = await signingOffice();
      for (let index = 0; index < EVENT_SOURCE_PER_MINUTE; index += 1)
        await send(test, `evt-${index}`);
      const held = await send(test, 'evt-held');
      test.clock.set(new Date(Date.parse(TEST_NOW) + MINUTE_MS).toISOString());

      // Act
      const again = await send(test, 'evt-held');

      // Assert
      expect({ held, again }).toEqual({ held: new EventTooManyFailure(60), again: undefined });
    });

    it('counts an event held by the minute’s limit towards the pause once, however often it is sent again', async () => {
      // Arrange
      const test = await signingOffice();
      for (let index = 0; index < EVENT_SOURCE_PER_MINUTE; index += 1)
        await send(test, `evt-${index}`);
      for (let index = 0; index <= EVENT_FLOOD_EVENTS; index += 1) await send(test, 'evt-held');
      test.clock.set(new Date(Date.parse(TEST_NOW) + MINUTE_MS).toISOString());

      // Act
      const failure = await send(test, 'evt-held');

      // Assert
      expect({ failure, paused: paused(test) }).toEqual({
        failure: undefined,
        paused: undefined,
      });
    });

    it('pauses a source whose verified events flood it', async () => {
      // Arrange
      const test = await signingOffice();
      for (let index = 0; index < EVENT_FLOOD_EVENTS; index += 1) await send(test, `evt-${index}`);

      // Act
      const failure = await send(test, 'evt-over');

      // Assert
      expect({ failure, paused: paused(test) }).toEqual({
        failure: new EventSourcePausedFailure(),
        paused: TEST_NOW,
      });
    });

    it('tells the user once after ten wrong signatures in a row, and again only an hour later', async () => {
      // Arrange
      const test = await signingOffice();
      const wrong = async (count: number) => {
        for (let index = 0; index < count; index += 1) await send(test, 'bad', 'evk_other');
      };
      await wrong(REFUSED_BEFORE_NOTICE - 1);
      await send(test, 'evt-1');
      await wrong(REFUSED_BEFORE_NOTICE - 1);
      const before = badSignatures(test).length;
      await wrong(1);
      await send(test, 'evt-2');
      await wrong(REFUSED_BEFORE_NOTICE);
      const within = badSignatures(test).length;
      test.clock.set(new Date(Date.parse(TEST_NOW) + HOUR_MS).toISOString());
      await send(test, 'evt-3');

      // Act
      await wrong(REFUSED_BEFORE_NOTICE);

      // Assert
      expect({ before, within, after: badSignatures(test) }).toEqual({
        before: 0,
        within: 1,
        after: [
          expect.objectContaining({ sourceId: SOURCE_ID, sourceName: 'Tracker', count: 10 }),
          expect.objectContaining({ sourceId: SOURCE_ID, sourceName: 'Tracker', count: 10 }),
        ],
      });
    });

    it('lets so many requests of a source be read at once, and no more until one is done', async () => {
      // Arrange
      const test = await signingOffice();
      const held = Array.from({ length: EVENT_UNPROVEN_READING }, (_, index) =>
        test.eventIntake.startReading(test.source, `10.0.0.${index}`),
      );
      const [, full] = test.eventIntake.startReading(test.source, '10.0.1.1');
      held[0]?.[0]?.();

      // Act
      const [release, failure] = test.eventIntake.startReading(test.source, '10.0.1.1');

      // Assert
      expect({
        held: held.every(([done]) => done !== undefined),
        full,
        failure,
        release: typeof release,
      }).toEqual({
        held: true,
        full: new EventTooManyFailure(1),
        failure: undefined,
        release: 'function',
      });
    });

    it('leaves room for other senders when one address holds its share of the reads', async () => {
      // Arrange
      const test = await signingOffice();
      for (let index = 0; index < EVENT_UNPROVEN_READING_PER_PEER; index += 1)
        test.eventIntake.startReading(test.source, '10.0.0.1');

      // Act
      const [, same] = test.eventIntake.startReading(test.source, '10.0.0.1');
      const [, other] = test.eventIntake.startReading(test.source, '10.0.0.2');

      // Assert
      expect([same, other]).toEqual([new EventTooManyFailure(1), undefined]);
    });

    it('says so when it cannot tell whether a signed event was seen', async () => {
      // Arrange
      const test = await signingOffice();
      test.eventLogRecords.failOn('get', new StorageFailure('disk'));

      // Act
      const failure = await send(test, 'evt-1');

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('lets the console’s test event through a source that signs', async () => {
      // Arrange
      const test = await signingOffice();

      // Act
      const [, failure] = await test.eventIntake.sendTest(test.source);

      // Assert
      expect(failure).toBeUndefined();
    });
  });

  describe('refused', () => {
    it('writes a line of metadata for a request refused after the sender was known', async () => {
      // Arrange
      const test = await office();

      // Act
      await test.eventIntake.refused(test.source, 'too-large', 70000);
      await test.eventIntake.refused(test.source, 'timeout');

      // Assert
      expect(
        test.eventLogRecords
          .find(SOURCE_ID)
          ?.history.map(({ outcome, reason, size }) => [outcome, reason, size]),
      ).toEqual([
        ['refused', 'too-large', 70000],
        ['refused', 'timeout', undefined],
      ]);
    });
  });

  describe('sendTest', () => {
    it('sends an event of type test that goes in as a sender’s does', async () => {
      // Arrange
      const test = await office([
        anAutomation({ onEvent: { sourceId: SOURCE_ID, types: ['test'] } }),
      ]);

      // Act
      const [, failure] = await test.eventIntake.sendTest(test.source);
      await flush();

      // Assert
      expect({
        failure,
        prompt: test.runtime.lastSession.prompts[0]?.startsWith('[Event run 1]'),
      }).toEqual({ failure: undefined, prompt: true });
    });
  });
});
