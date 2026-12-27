import { Fail } from '@jsfsi-core/ts-crossplatform';
import { FixedOfficeSecrets } from '../../../../test/FixedOfficeSecrets';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { FixedClock, TEST_NOW } from '../../../../test/TestSystem';
import { DEDUPE_WINDOW_MS, EventLogs, MAX_SEEN_IDS } from '../../models/EventLogs';
import type { EventLog } from '../../models/EventSource';
import { OutsideText } from '../../models/OutsideText';
import { PayloadSecrets } from '../../models/PayloadSecrets';
import { StorageFailure } from '../../models/StorageFailure';
import { EventHistory } from './EventHistory';

const later = (ms: number) => new Date(Date.parse(TEST_NOW) + ms).toISOString();

function historyOf(logs: EventLog[] = [], secrets: readonly string[] = []) {
  const clock = new FixedClock(TEST_NOW);
  const repository = new InMemoryRepository<EventLog>(logs);
  const officeSecrets = new FixedOfficeSecrets(secrets);
  const history = new EventHistory(
    repository,
    new EventLogs(),
    new OutsideText(),
    new PayloadSecrets(),
    officeSecrets,
    clock,
  );
  return { clock, repository, history, officeSecrets };
}

const logOf = async (repository: InMemoryRepository<EventLog>, id = 's1') =>
  (await repository.get(id))[0];

describe('EventHistory', () => {
  describe('happy path', () => {
    it('takes an id once and refuses it for 24 hours, then takes it again', async () => {
      // Arrange
      const { clock, history } = historyOf();

      // Act
      const first = await history.admit('s1', 'd1');
      const second = await history.admit('s1', 'd1');
      clock.set(later(DEDUPE_WINDOW_MS - 1));
      const nearly = await history.admit('s1', 'd1');
      clock.set(later(DEDUPE_WINDOW_MS));
      const again = await history.admit('s1', 'd1');

      // Assert
      expect([first[0], second[0], nearly[0], again[0]]).toEqual([
        'new',
        'duplicate',
        'duplicate',
        'new',
      ]);
    });

    it('says whether an id was seen without remembering it', async () => {
      // Arrange
      const { history } = historyOf();

      // Act
      const before = await history.seen('s1', 'd1');
      const admitted = await history.admit('s1', 'd1');
      const after = await history.seen('s1', 'd1');

      // Assert
      expect([before[0], admitted[0], after[0]]).toEqual([false, 'new', true]);
    });

    it('says why when it cannot tell whether an id was seen', async () => {
      // Arrange
      const { history, repository } = historyOf();
      repository.failOn('get', new StorageFailure('disk'));

      // Act
      const [, failure] = await history.seen('s1', 'd1');

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('reads no secret for an event that holds no data field to clean', async () => {
      // Arrange
      const { history, officeSecrets } = historyOf();
      const read = vi.spyOn(officeSecrets, 'list');

      // Act
      await history.admit('s1', 'd1');

      // Assert
      expect(read).not.toHaveBeenCalled();
    });

    it("keeps the names of the last event's data fields as they are, and keeps them when a later event has none", async () => {
      // Arrange
      const { history } = historyOf();

      // Act
      await history.admit('s1', 'd1', ['title', 'body']);
      const first = await history.dataFields('s1');
      await history.admit('s1', 'd2', []);
      const second = await history.dataFields('s1');
      await history.admit('s1', 'd3', ['label']);
      const third = await history.dataFields('s1');

      // Assert
      expect([first, second, third]).toEqual([['title', 'body'], ['title', 'body'], ['label']]);
    });

    it('leaves out a name that cleaning, hiding or cutting would change, and the office’s own secrets', async () => {
      // Arrange
      const { history } = historyOf([], ['office-secret-value']);
      const long = 'x'.repeat(150);
      const edge = 'y'.repeat(100);

      // Act
      await history.admit('s1', 'd1', [
        'title',
        'evs_abcdef123456',
        'a\u202eb',
        long,
        'office-secret-value',
        edge,
        'z'.repeat(101),
      ]);

      // Assert
      expect(await history.dataFields('s1')).toEqual(['title', edge]);
    });

    it('leaves the names as they were when every name of an event with data would change', async () => {
      // Arrange
      const { history } = historyOf();
      await history.admit('s1', 'd1', ['title']);

      // Act
      await history.admit('s1', 'd2', ['a\u202eb']);

      // Assert
      expect(await history.dataFields('s1')).toEqual(['title']);
    });

    it('looks at only the first 1,000 names, and passes over a very long one without cleaning it', async () => {
      // Arrange
      const { history } = historyOf();
      const names = [
        'x'.repeat(100_000),
        ...Array.from({ length: 1_500 }, (_, i) => `a\u202e${i}`),
      ];
      names[1_000] = 'late';

      // Act
      await history.admit('s1', 'd1', names);

      // Assert
      expect(await history.dataFields('s1')).toBeUndefined();
    });

    it('hides the office’s own secrets in the type and id of a line, of what it holds and of what was lost', async () => {
      // Arrange
      const { repository, history } = historyOf([], ['office-secret-value']);

      // Act
      await history.note('s1', {
        outcome: 'refused',
        type: 'a-office-secret-value',
        id: 'b-office-secret-value',
      });
      await history.holding('s1', [{ taskId: 't1', type: 'office-secret-value', id: '1' }]);
      await history.recover();
      const log = await logOf(repository);

      // Assert
      expect(JSON.stringify(log)).not.toContain('office-secret-value');
      expect(log?.history.map((line) => [line.type, line.id])).toEqual([
        ['a-[hidden]', 'b-[hidden]'],
        [undefined, undefined],
      ]);
    });

    it('keeps at most 100 field names and none twice', async () => {
      // Arrange
      const { history } = historyOf();
      const names = Array.from({ length: 150 }, (_, index) => `f${index % 120}`);

      // Act
      await history.admit('s1', 'd1', names);

      // Assert
      expect((await history.dataFields('s1'))?.length).toBe(100);
    });

    it('knows no field names of a source with no event', async () => {
      // Arrange
      const { history } = historyOf();

      // Act
      const fields = await history.dataFields('s1');

      // Assert
      expect(fields).toBeUndefined();
    });

    it('keeps the ids as given, with the time and the last event', async () => {
      // Arrange
      const { repository, history } = historyOf();

      // Act
      await history.admit('s1', 'd1');

      // Assert
      expect(await logOf(repository)).toEqual({
        id: 's1',
        seen: [{ digest: 'd1', at: TEST_NOW }],
        history: [],
        held: [],
        lastEventAt: TEST_NOW,
      });
      expect(await history.lastEventAt('s1')).toBe(TEST_NOW);
      expect(await history.lastEventAt('none')).toBeUndefined();
    });

    it('says in the history when it had to forget the oldest id', async () => {
      // Arrange
      const full: EventLog = {
        id: 's1',
        seen: Array.from({ length: MAX_SEEN_IDS }, (_, index) => ({
          digest: `d${index}`,
          at: TEST_NOW,
        })),
        history: [],
        held: [],
      };
      const { repository, history } = historyOf([full]);

      // Act
      await history.admit('s1', 'fresh');

      // Assert
      expect((await logOf(repository))?.history).toEqual([
        { at: TEST_NOW, outcome: 'refused', reason: 'ids-evicted' },
      ]);
    });

    it('notes an outcome with the time, cleaning and cutting the type and id the sender chose', async () => {
      // Arrange
      const { repository, history } = historyOf();

      // Act
      await history.note('s1', {
        outcome: 'noMatch',
        type: `a\r\n\u001b[31mred${'t'.repeat(200)}`,
        id: `1\r\n${'i'.repeat(300)}`,
        size: 12,
      });
      await history.note('s1', { outcome: 'round', taskId: 't1' });

      // Assert
      const lines = (await logOf(repository))?.history ?? [];
      expect(lines[0]).toEqual({
        at: TEST_NOW,
        outcome: 'noMatch',
        type: `a\n[31mred${'t'.repeat(100 - 'a\n[31mred'.length)}`,
        id: `1\n${'i'.repeat(198)}`,
        size: 12,
      });
      expect(lines[1]).toEqual({ at: TEST_NOW, outcome: 'round', taskId: 't1' });
      expect(JSON.stringify(lines)).not.toMatch(/\\u001b|\\r/);
    });

    it('hides what looks like a secret in the type and id the sender chose, before it cuts them', async () => {
      // Arrange
      const { repository, history } = historyOf();
      const key = `-----BEGIN PRIVATE KEY-----\n${'k'.repeat(300)}\n-----END PRIVATE KEY-----`;

      // Act
      await history.note('s1', {
        outcome: 'noMatch',
        type: 'Bearer abcdefghijklmnop1234 token=abc123',
        id: `${key} ${'i'.repeat(300)}`,
      });

      // Assert
      const [line] = (await logOf(repository))?.history ?? [];
      expect([line?.type, line?.id]).toEqual([
        '[hidden] token=[hidden]',
        `[hidden] ${'i'.repeat(200 - '[hidden] '.length)}`,
      ]);
    });

    it('hides secrets in the type and id of the events it holds, in what it keeps and in what it says was lost', async () => {
      // Arrange
      const { repository, history } = historyOf();
      const held = [
        {
          taskId: 't1',
          type: 'token=abc123',
          id: `Bearer abcdefghijklmnop1234 ${'x'.repeat(300)}`,
        },
      ];

      // Act
      await history.holding('s1', held);
      const kept = (await logOf(repository))?.held;
      await history.recover();
      const log = await logOf(repository);

      // Assert
      expect(kept).toEqual([
        {
          taskId: 't1',
          type: 'token=[hidden]',
          id: `[hidden] ${'x'.repeat(200 - '[hidden] '.length)}`,
        },
      ]);
      expect(log?.history[0]?.lost).toEqual([
        { type: 'token=[hidden]', id: `[hidden] ${'x'.repeat(200 - '[hidden] '.length)}` },
      ]);
    });

    it('hides secrets in what an earlier run kept as held, when it says it was lost', async () => {
      // Arrange
      const old: EventLog = {
        id: 's1',
        seen: [],
        history: [],
        held: [{ taskId: 't1', type: 'password: hunter2', id: 'sk-abcdefghijklmnopqrstuvwx' }],
      };
      const { repository, history } = historyOf([old]);

      // Act
      await history.recover();

      // Assert
      expect((await logOf(repository))?.history[0]?.lost).toEqual([
        { type: 'password: [hidden]', id: '[hidden]' },
      ]);
    });

    it('says, at the next start, that the events waiting when the office stopped were lost, by type and id', async () => {
      // Arrange
      const { repository, history, clock } = historyOf();
      await history.holding('s1', [
        { taskId: 't1', type: 'issue.opened', id: '1' },
        { taskId: 't1', type: 'issue.opened', id: '2' },
        { taskId: 't2', type: 'pr.merged', id: '9' },
      ]);
      await history.holding('s2', []);
      clock.set(later(1000));

      // Act
      await history.recover();
      await history.recover();

      // Assert
      expect((await logOf(repository))?.history).toEqual([
        {
          at: later(1000),
          outcome: 'lost',
          taskId: 't1',
          lost: [
            { type: 'issue.opened', id: '1' },
            { type: 'issue.opened', id: '2' },
          ],
        },
        { at: later(1000), outcome: 'lost', taskId: 't2', lost: [{ type: 'pr.merged', id: '9' }] },
      ]);
      expect((await logOf(repository))?.held).toEqual([]);
    });

    it('forgets a source’s log', async () => {
      // Arrange
      const { repository, history } = historyOf();
      await history.admit('s1', 'd1');

      // Act
      await history.forget('s1');

      // Assert
      expect(await logOf(repository)).toBeUndefined();
    });

    it('does not lose a line when two arrive at once', async () => {
      // Arrange
      const { repository, history } = historyOf();

      // Act
      await Promise.all([
        history.note('s1', { outcome: 'round', id: '1' }),
        history.admit('s1', 'd1'),
        history.note('s1', { outcome: 'queued', id: '2' }),
      ]);

      // Assert
      const log = await logOf(repository);
      expect([log?.history.length, log?.seen.length]).toEqual([2, 1]);
    });
  });

  describe('error handling', () => {
    it('fails with the storage failure when the log cannot be read or saved', async () => {
      // Arrange
      const failure = new StorageFailure(new Error('disk'));
      const reading = historyOf();
      reading.repository.failOn('get', failure);
      const saving = historyOf();
      saving.repository.failOn('save', failure);
      const listing = historyOf();
      listing.repository.failOn('list', failure);

      // Act
      const results = [
        (await reading.history.admit('s1', 'd1'))[1],
        (await reading.history.note('s1', { outcome: 'round' }))[1],
        (await saving.history.admit('s1', 'd1'))[1],
        (await listing.history.recover())[1],
      ];

      // Assert
      expect(results).toEqual([failure, failure, failure, failure]);
    });

    it('writes nothing the sender chose when the office’s secrets cannot be read', async () => {
      // Arrange
      const failure = new StorageFailure(new Error('keychain'));
      const { repository, history, officeSecrets } = historyOf();
      vi.spyOn(officeSecrets, 'list').mockResolvedValue(Fail(failure));

      // Act
      const results = [
        (await history.admit('s1', 'd1', ['title']))[1],
        (await history.note('s1', { outcome: 'round', type: 't' }))[1],
        (await history.holding('s1', [{ taskId: 't1', type: 'a', id: '1' }]))[1],
        (await history.recover())[1],
      ];

      // Assert
      expect({ results, log: await logOf(repository) }).toEqual({
        results: [failure, failure, failure, failure],
        log: undefined,
      });
    });

    it('saves a line with no type, id or held events though the office’s secrets cannot be read', async () => {
      // Arrange
      const { repository, history, officeSecrets } = historyOf();
      const list = vi
        .spyOn(officeSecrets, 'list')
        .mockResolvedValue(Fail(new StorageFailure(new Error('keychain'))));

      // Act
      const [, failure] = await history.note('s1', { outcome: 'refused', reason: 'flood' });
      const [, clearing] = await history.holding('s1', []);

      // Assert
      expect({
        failure,
        clearing,
        reads: list.mock.calls.length,
        history: (await logOf(repository))?.history.map(({ outcome, reason }) => [outcome, reason]),
      }).toEqual({
        failure: undefined,
        clearing: undefined,
        reads: 0,
        history: [['refused', 'flood']],
      });
    });

    it('keeps serving the calls that follow one whose storage threw', async () => {
      // Arrange
      const { repository, history } = historyOf();
      vi.spyOn(repository, 'get').mockRejectedValueOnce(new Error('boom'));

      // Act
      const broken = history.admit('s1', 'd1').catch((error: Error) => error.message);
      const next = history.admit('s1', 'd2');

      // Assert
      expect([await broken, (await next)[0]]).toEqual(['boom', 'new']);
    });

    it('fails when the lost-events line cannot be saved, and still serves the next call', async () => {
      // Arrange
      const failure = new StorageFailure(new Error('disk'));
      const { repository, history } = historyOf();
      await history.holding('s1', [{ taskId: 't1', type: 'a', id: '1' }]);
      repository.failOn('save', failure);

      // Act
      const [, recovered] = await history.recover();
      const [, admitted] = await history.admit('s1', 'd1');

      // Assert
      expect([recovered, admitted]).toEqual([failure, failure]);
    });
  });

  describe('what the user sees', () => {
    it('gives the last 100 lines of a source, newest first, and says nothing of a source with none', async () => {
      // Arrange
      const { clock, history } = historyOf();
      for (let index = 0; index < 105; index += 1) {
        clock.set(later(index));
        await history.note('s1', { outcome: 'round', id: `e${index}` });
      }

      // Act
      const [lines] = await history.lines('s1');
      const [none] = await history.lines('other');

      // Assert
      expect({
        count: lines?.length,
        first: lines?.[0]?.id,
        last: lines?.at(-1)?.id,
        none,
      }).toEqual({ count: 100, first: 'e104', last: 'e5', none: [] });
    });

    it('fails when the lines cannot be read', async () => {
      // Arrange
      const failure = new StorageFailure(new Error('disk'));
      const { repository, history } = historyOf();
      repository.failOn('get', failure);

      // Act
      const [, found] = await history.lines('s1');

      // Assert
      expect(found).toEqual(failure);
    });

    it('counts every event of a day, though the history keeps only the last 100 lines', async () => {
      // Arrange
      const { history } = historyOf();
      for (let index = 0; index < 120; index++) await history.note('s1', { outcome: 'round' });

      // Act
      const counts = await history.today('s1');
      const lines = await history.lines('s1');

      // Assert
      expect([counts, lines[0]?.length]).toEqual([{ accepted: 120, refused: 0 }, 100]);
    });

    it('counts a line of an event already counted no more', async () => {
      // Arrange
      const { history } = historyOf();
      await history.note('s1', { outcome: 'round', taskId: 't1' });
      await history.note('s1', { outcome: 'queued', taskId: 't2' }, false);

      // Act
      const counts = await history.today('s1');

      // Assert
      expect(counts).toEqual({ accepted: 1, refused: 0 });
    });

    it('counts what a source took since midnight on this computer', async () => {
      // Arrange
      const { clock, history } = historyOf();
      const midnight = new Date(2026, 11, 25, 0, 0, 0, 0).getTime();
      clock.set(new Date(midnight - 1).toISOString());
      await history.note('s1', { outcome: 'round' });
      clock.set(new Date(midnight).toISOString());
      await history.note('s1', { outcome: 'round' });
      await history.note('s1', { outcome: 'refused', reason: 'shape' });
      await history.note('s1', { outcome: 'duplicate' });
      clock.set(new Date(midnight + 3_600_000).toISOString());

      // Act
      const counts = await history.today('s1');
      const none = await history.today('other');

      // Assert
      expect([counts, none]).toEqual([
        { accepted: 1, refused: 2 },
        { accepted: 0, refused: 0 },
      ]);
    });
  });
});
