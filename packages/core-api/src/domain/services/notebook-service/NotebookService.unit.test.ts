import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aTask } from '../../../../test/builders';
import { FakeFileStamps } from '../../../../test/FakeFileStamps';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { flush, testOffice } from '../../../../test/TestOffice';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import type { Floor } from '../../models/Floor';
import { InvalidNotebookEntryFailure } from '../../models/InvalidNotebookEntryFailure';
import type { NotebookEntry } from '../../models/NotebookEntry';
import { NotebookEntryNotFoundFailure } from '../../models/NotebookEntryNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import type { TaskJournal } from '../task-journal/TaskJournal';
import { NotebookService } from './NotebookService';

const models = new TestModels();

const KEPT: NotebookEntry = {
  id: 'kept-1',
  floorId: 'floor-1',
  kind: 'convention',
  text: 'Money is kept in cents.',
  paths: [],
  source: { kind: 'you' },
  kept: true,
  uses: 2,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

async function office(notebook: NotebookEntry[] = [], tasks = [aTask({ status: 'idle' })]) {
  const built = testOffice({
    notebook,
    tasks,
    floors: [aFloor(), aFloor({ id: 'floor-2', path: '/work/other' })],
  });
  await built.journal.load();
  await built.notebook.load();
  return built;
}

describe('NotebookService', () => {
  it('takes what a person proposes as a proposal from their task, at most three per task', async () => {
    // Arrange
    const built = await office();
    const propose = (text: string) =>
      built.notebook.propose('task-1', { kind: 'gotcha', text }, 'Rita');

    // Act
    const results = [
      await propose('One.'),
      await propose('Two.'),
      await propose('Three.'),
      await propose('Four.'),
    ];

    // Assert
    expect({
      first: results[0]![0],
      fourth: results[3]![1],
      kept: built.notebook.list().length,
    }).toEqual({
      first: {
        id: 'note-1',
        floorId: 'floor-1',
        kind: 'gotcha',
        text: 'One.',
        paths: [],
        source: { kind: 'task', taskId: 'task-1', title: 'Fix the bug', name: 'Rita' },
        kept: false,
        uses: 0,
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
      },
      fourth: new InvalidNotebookEntryFailure('A task proposes at most 3 entries.'),
      kept: 3,
    });
  });

  it('refuses a proposal from a task that is gone, or one that does not read, naming no one without a name', async () => {
    // Arrange
    const built = await office();

    // Act
    const results = [
      await built.notebook.propose('gone', { kind: 'gotcha', text: 'x' }),
      await built.notebook.propose('task-1', { kind: 'gotcha', text: ' ' }),
      await built.notebook.propose('task-1', { kind: 'link', text: 'See docs.' }),
    ];

    // Assert
    expect([results[0]![1], results[1]![1], results[2]![0]?.source]).toEqual([
      new TaskNotFoundFailure('gone'),
      new InvalidNotebookEntryFailure('Say what the floor learned.'),
      { kind: 'task', taskId: 'task-1', title: 'Fix the bug' },
    ]);
  });

  it('keeps what you write, or what the interview found, on a floor that is there', async () => {
    // Arrange
    const built = await office();

    // Act
    const [yours] = await built.notebook.add('floor-1', { kind: 'decision', text: 'Cents.' });
    const [found] = await built.notebook.add(
      'floor-1',
      { kind: 'link', text: 'See docs.' },
      { kind: 'interview' },
    );
    const [, gone] = await built.notebook.add('nowhere', { kind: 'decision', text: 'Cents.' });

    // Assert
    expect([yours?.kept, yours?.source, found?.source, gone]).toEqual([
      true,
      { kind: 'you' },
      { kind: 'interview' },
      new InvalidNotebookEntryFailure('That floor is gone.'),
    ]);
  });

  it('edits an entry, keeps a proposal from the moment you said yes, and drops one', async () => {
    // Arrange
    const proposal = { ...KEPT, id: 'p-1', kept: false };
    const built = await office([KEPT, proposal]);

    // Act
    const [edited] = await built.notebook.update('p-1', { kind: 'gotcha', text: 'Cents, always.' });
    const [kept] = await built.notebook.keep('p-1');
    const [again] = await built.notebook.keep('kept-1');
    await built.notebook.drop('kept-1');

    // Assert
    expect({
      edited: [edited?.kind, edited?.text, edited?.kept],
      kept: [kept?.kept, kept?.createdAt],
      again: again?.createdAt,
      left: built.notebook.list().map((entry) => entry.id),
      saved: (await built.notebookRecords.list())[0]?.map((entry) => entry.id),
    }).toEqual({
      edited: ['gotcha', 'Cents, always.', false],
      kept: [true, TEST_NOW],
      again: KEPT.createdAt,
      left: ['p-1'],
      saved: ['p-1'],
    });
  });

  it('cannot edit, keep or drop an entry that is gone, nor save an edit that does not read', async () => {
    // Arrange
    const built = await office([KEPT]);

    // Act
    const failures = [
      (await built.notebook.update('gone', { kind: 'gotcha', text: 'x' }))[1],
      (await built.notebook.update('kept-1', { kind: 'gotcha', text: '' }))[1],
      (await built.notebook.keep('gone'))[1],
      (await built.notebook.drop('gone'))[1],
    ];

    // Assert
    expect(failures).toEqual([
      new NotebookEntryNotFoundFailure('gone'),
      new InvalidNotebookEntryFailure('Say what the floor learned.'),
      new NotebookEntryNotFoundFailure('gone'),
      new NotebookEntryNotFoundFailure('gone'),
    ]);
  });

  it('opens a task with its floor’s kept entries, counting the use', async () => {
    // Arrange
    const built = await office([
      KEPT,
      { ...KEPT, id: 'proposal', kept: false },
      { ...KEPT, id: 'elsewhere', floorId: 'floor-2' },
    ]);

    // Act
    const block = built.notebook.open({ floorId: 'floor-1' });
    const none = built.notebook.open({ floorId: 'floor-3' });

    // Assert
    expect({
      block,
      none,
      uses: built.notebook.list().map((entry) => [entry.id, entry.uses, entry.lastUsedAt]),
    }).toEqual({
      block:
        '[Floor notebook: what this floor has learned]\n- Convention: Money is kept in cents.\n\n',
      none: '',
      uses: [
        ['kept-1', 3, TEST_NOW],
        ['proposal', 2, undefined],
        ['elsewhere', 2, undefined],
      ],
    });
  });

  it('starts a task’s first prompt with the notebook, and not the ones after it', async () => {
    // Arrange
    const built = testOffice({ notebook: [KEPT] });
    await built.notebook.load();
    await built.tasksService.recover();

    // Act
    const [start] = await built.tasksService.create({
      floorId: 'floor-1',
      prompt: 'Fix the VAT',
      target: { kind: 'person', staffId: 'staff-1' },
    });
    await flush();
    built.runtime.lastSession.finishTurn();
    await flush();
    await built.tasksService.send(start!.task.id, 'And the totals');
    await flush();

    // Assert
    expect(built.runtime.lastSession.prompts).toEqual([
      expect.stringMatching(
        /^\[Floor notebook: what this floor has learned\]\n- Convention: Money is kept in cents\.\n\n/,
      ),
      'And the totals',
    ]);
  });

  it('writes the brief that adds the kept entries to the agent instructions file, once there are some', async () => {
    // Arrange
    const built = await office([
      KEPT,
      { ...KEPT, id: 'proposal', floorId: 'floor-2', kept: false },
    ]);

    // Act
    const [brief] = built.notebook.exportBrief('floor-1');
    const [, none] = built.notebook.exportBrief('floor-2');

    // Assert
    expect([brief, none]).toEqual([
      expect.stringContaining('- Convention: Money is kept in cents.'),
      new InvalidNotebookEntryFailure('The floor’s notebook has no kept entries yet.'),
    ]);
  });

  it('marks an entry broken while one of its files is gone, on a floor that is there', async () => {
    // Arrange
    const built = await office([
      { ...KEPT, paths: ['src/vat.ts'] },
      { ...KEPT, id: 'nowhere', floorId: 'gone', paths: ['src/vat.ts'] },
    ]);
    const atFirst = built.notebook.isBroken('kept-1');

    // Act
    built.stamps.listing = 'src/vat.ts\t1';
    await built.notebook.check();

    // Assert
    expect({
      atFirst,
      now: built.notebook.isBroken('kept-1'),
      noFloor: built.notebook.isBroken('nowhere'),
      looked: built.stamps.looked.at(-1),
      flags: built.notebook.flags(built.notebook.list()[0]!),
    }).toEqual({
      atFirst: true,
      now: false,
      noFloor: false,
      looked: { root: '/work/orders-api', paths: ['src/vat.ts'] },
      flags: { unused: false, broken: false },
    });
  });

  it('forgets a dropped entry was broken', async () => {
    // Arrange
    const built = await office([{ ...KEPT, paths: ['src/vat.ts'] }]);

    // Act
    await built.notebook.drop('kept-1');

    // Assert
    expect(built.notebook.isBroken('kept-1')).toBe(false);
  });

  it('says when it cannot read, save or remove its entries', async () => {
    // Arrange
    const records = new InMemoryRepository<NotebookEntry>([KEPT]);
    const floors = new InMemoryRepository<Floor>([aFloor()]);
    const notebook = new NotebookService(
      records,
      floors,
      mock<TaskJournal>({ get: () => aTask() }),
      new FakeFileStamps(),
      new SequentialIds(),
      new RecordingEvents(),
      new FixedClock(),
      models.notebookEntries,
    );
    const broken = new StorageFailure('disk');
    await notebook.load();
    vi.spyOn(records, 'list').mockResolvedValue(Fail(broken));
    vi.spyOn(records, 'save').mockResolvedValue(Fail(broken));
    vi.spyOn(records, 'remove').mockResolvedValue(Fail(broken));
    vi.spyOn(floors, 'get').mockResolvedValueOnce(Fail(broken));
    vi.spyOn(floors, 'list').mockResolvedValue(Fail(broken));

    // Act
    const failures = [
      (await notebook.load())[1],
      (await notebook.add('floor-1', { kind: 'gotcha', text: 'x' }))[1],
      (await notebook.keep('kept-1'))[1],
      (await notebook.drop('kept-1'))[1],
    ];
    await notebook.check();

    // Assert
    expect(failures).toEqual([broken, broken, broken, broken]);
  });
});
