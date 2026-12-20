import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import type { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
import type { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
import type { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { AgentType } from '../../models/AgentType';
import type { TaskArtifacts } from '../../models/Files';
import type { Floor } from '../../models/Floor';
import type { SpecChange } from '../../models/SpecChange';
import type { StaffMember } from '../../models/StaffMember';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { CARD_FILES_MAX } from '../../models/TaskCard';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import type { FilesService } from '../files-service/FilesService';
import type { SpecChangeService } from '../spec-change-service/SpecChangeService';
import type { TaskJournal } from '../task-journal/TaskJournal';
import { TaskCardBoard } from './TaskCardBoard';

const models = new TestModels();
const WORKTREE = { repository: '/work/orders-api', path: '/work/trees/fix', branch: 'fix' };
/** A task working in a folder of its own, whose touched files the board reads. */
const own = (overrides: Partial<Task> = {}): Task => aTask({ worktree: WORKTREE, ...overrides });

/** A change that touches req-1 and req-2, and adds to a capability. */
const CHANGE: SpecChange = {
  id: 'root',
  floorId: 'floor-1',
  deltas: [
    {
      id: 'dlt-1',
      kind: 'remove',
      capabilityId: 'cap-1',
      requirementId: 'req-2',
      why: 'Gone',
      base: { id: 'req-2', title: 'Old', statement: 'Old.', scenarios: [] },
    },
    {
      id: 'dlt-2',
      kind: 'add',
      capability: 'Checkout',
      title: 'Pay by wallet',
      statement: 'A buyer pays with a wallet.',
      scenarios: [],
    },
  ],
  marks: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

/** The changes a board reads, by task id. */
const changesOf = (changes: readonly SpecChange[]) =>
  mock<SpecChangeService>({ of: (id: string) => changes.find((change) => change.id === id) });

function setup(
  tasks: Task[],
  paths: string[] = ['a.ts'],
  floors: Floor[] = [aFloor()],
  changes: readonly SpecChange[] = [],
) {
  const journal = mock<TaskJournal>({
    all: () => tasks,
    get: (id: string) => tasks.find((task) => task.id === id),
  });
  const taskFiles = vi.fn<FilesService['taskFiles']>(async () =>
    Ok<TaskArtifacts>({
      files: paths.map((path) => ({ path, change: 'changed' as const })),
      truncated: false,
    }),
  );
  const board = new TaskCardBoard(
    journal,
    mock<FilesService>({ taskFiles }),
    new InMemoryRepository<StaffMember>([aStaffMember({ id: 'staff-1', name: 'Ada' })]),
    new InMemoryRepository<AgentType>([
      anAgentType({ id: 'software-engineer', title: 'Software engineer' }),
    ]),
    models.taskLifecycle,
    models.taskCards,
    new InMemoryRepository<Floor>(floors),
    changesOf(changes),
    models.intendedChanges,
  );
  return { board, taskFiles };
}

describe('TaskCardBoard', () => {
  describe('cardsOf', () => {
    describe('happy path', () => {
      it('gives a card for each open task of the floor, newest first, the desk and closed tasks left out', async () => {
        // Arrange
        const { board } = setup([
          aTask({ id: 'old', createdAt: '2026-01-01T00:00:00.000Z' }),
          aTask({ id: 'new', createdAt: '2026-03-01T00:00:00.000Z', parentTaskId: 'old' }),
          aTask({ id: 'desk', desk: true, createdAt: '2026-04-01T00:00:00.000Z' }),
          aTask({ id: 'done', status: 'closed', createdAt: '2026-05-01T00:00:00.000Z' }),
          aTask({ id: 'elsewhere', floorId: 'floor-2' }),
        ]);

        // Act
        const cards = await board.cardsOf('floor-1');

        // Assert
        expect(cards.map((card) => [card.taskId, card.rootTaskId])).toEqual([
          ['new', 'old'],
          ['old', 'old'],
        ]);
      });

      it("puts the requirements the tree's intended change touches on the root's card only", async () => {
        // Arrange
        const { board } = setup(
          [
            aTask({ id: 'root' }),
            aTask({ id: 'sub', parentTaskId: 'root' }),
            aTask({ id: 'other' }),
          ],
          [],
          [aFloor()],
          [CHANGE],
        );

        // Act
        const cards = await board.cardsOf('floor-1');

        // Assert
        expect(Object.fromEntries(cards.map((card) => [card.taskId, card.requirements]))).toEqual({
          root: ['req-2'],
          sub: [],
          other: [],
        });
      });

      it('names the person and the type, and lists the touched files', async () => {
        // Arrange
        const { board } = setup([own({ id: 't1' })], ['a.ts', 'b.ts']);

        // Act
        const [card] = await board.cardsOf('floor-1');

        // Assert
        expect(card).toMatchObject({
          person: 'Ada',
          type: 'Software engineer',
          files: ['a.ts', 'b.ts'],
        });
      });

      it('falls back to the type id and leaves the person out when they are unknown', async () => {
        // Arrange
        const { board } = setup([aTask({ id: 't1', staffId: undefined, agentTypeId: 'mystery' })]);

        // Act
        const card = await board.cardOf('t1');

        // Assert
        expect({ type: card?.type, person: card?.person }).toEqual({
          type: 'mystery',
          person: undefined,
        });
      });

      it('gives at most 40 cards of 60 open tasks', async () => {
        // Arrange
        const { board } = setup(
          Array.from({ length: 60 }, (_, i) =>
            aTask({ id: `t${i}`, createdAt: new Date(2026, 0, 1 + i).toISOString() }),
          ),
        );

        // Act
        const cards = await board.cardsOf('floor-1');

        // Assert
        expect({ count: cards.length, first: cards[0]?.taskId, last: cards[39]?.taskId }).toEqual({
          count: 40,
          first: 't59',
          last: 't20',
        });
      });

      it('asks for a task files once while its updatedAt is unchanged, and again after it changes', async () => {
        // Arrange
        const task = own({ id: 't1' });
        const tasks = [task];
        const { board, taskFiles } = setup(tasks);

        // Act
        await board.cardOf('t1');
        await board.cardOf('t1');
        const calls = taskFiles.mock.calls.length;
        tasks[0] = { ...task, updatedAt: '2027-01-01T00:00:00.000Z' };
        await board.cardOf('t1');

        // Assert
        expect({ calls, after: taskFiles.mock.calls.length }).toEqual({ calls: 1, after: 2 });
      });

      it('keeps every touched file on the card, past the cap its description shows', async () => {
        // Arrange
        const paths = Array.from({ length: CARD_FILES_MAX + 5 }, (_, i) => `f${i}.ts`);
        const { board } = setup([own({ id: 't1' })], paths);

        // Act
        const card = await board.cardOf('t1');

        // Assert
        expect(card?.files).toEqual(paths);
      });

      it('gives no files to a task without a folder of its own, without reading the floor’s', async () => {
        // Arrange
        const { board, taskFiles } = setup([
          aTask({ id: 'in-place', inPlace: true }),
          aTask({ id: 'moved-in', movedIn: true }),
          aTask({ id: 'not-started', status: 'queued' }),
          aTask({
            id: 'copy',
            copy: { taskId: 'copy', source: '/work/orders-api', path: '/copies/copy' },
          }),
        ]);

        // Act
        const cards = await board.cardsOf('floor-1');

        // Assert
        expect({
          files: Object.fromEntries(cards.map((card) => [card.taskId, card.files])),
          reads: taskFiles.mock.calls.map(([taskId]) => taskId),
        }).toEqual({
          files: { 'in-place': [], 'moved-in': [], 'not-started': [], copy: ['a.ts'] },
          reads: ['copy'],
        });
      });

      it('leaves out every task of the floor’s director', async () => {
        // Arrange
        const { board } = setup(
          [
            own({ id: 'theirs', staffId: 'staff-9', title: 'Watch over the floor (old)' }),
            own({ id: 'lead-task' }),
          ],
          ['a.ts'],
          [aFloor({ lead: { staffId: 'staff-9', since: '2026-01-01T00:00:00.000Z' } })],
        );

        // Act
        const [cards, theirs] = await Promise.all([
          board.cardsOf('floor-1'),
          board.cardOf('theirs'),
        ]);

        // Assert
        expect({ cards: cards.map((card) => card.taskId), theirs }).toEqual({
          cards: ['lead-task'],
          theirs: undefined,
        });
      });

      it('has no card for a task that does not exist, is the desk or is closed', async () => {
        // Arrange
        const { board } = setup([
          aTask({ id: 'desk', desk: true }),
          aTask({ id: 'c', status: 'closed' }),
        ]);

        // Act
        const cards = await Promise.all([
          board.cardOf('nope'),
          board.cardOf('desk'),
          board.cardOf('c'),
        ]);

        // Assert
        expect(cards).toEqual([undefined, undefined, undefined]);
      });
    });

    describe('error handling', () => {
      it('gives an empty file list when the files cannot be read', async () => {
        // Arrange
        const { board, taskFiles } = setup([own({ id: 't1' })]);
        taskFiles.mockResolvedValueOnce(Fail(new TaskNotFoundFailure('t1')));

        // Act
        const card = await board.cardOf('t1');

        // Assert
        expect(card?.files).toEqual([]);
      });

      it('reads the files again next time after a read that failed', async () => {
        // Arrange
        const { board, taskFiles } = setup([own({ id: 't1' })], ['a.ts']);
        taskFiles.mockResolvedValueOnce(Fail(new TaskNotFoundFailure('t1')));

        // Act
        const first = await board.cardOf('t1');
        const second = await board.cardOf('t1');

        // Assert
        expect({
          first: first?.files,
          second: second?.files,
          reads: taskFiles.mock.calls.length,
        }).toEqual({ first: [], second: ['a.ts'], reads: 2 });
      });

      it('keeps every task on the board when the floor cannot be read', async () => {
        // Arrange
        const { board } = setup([own({ id: 't1' })]);
        const failing = new TaskCardBoard(
          mock<TaskJournal>({ all: () => [own({ id: 't1' })], get: () => own({ id: 't1' }) }),
          mock<FilesService>({ taskFiles: async () => Ok({ files: [], truncated: false }) }),
          new InMemoryRepository<StaffMember>([]),
          new InMemoryRepository<AgentType>([]),
          models.taskLifecycle,
          models.taskCards,
          mock<FloorsRepository>({ get: async () => Fail(new StorageFailure('x')) }),
          changesOf([]),
          models.intendedChanges,
        );

        // Act
        const cards = [await board.cardsOf('floor-1'), await failing.cardsOf('floor-1')];

        // Assert
        expect(cards.map((each) => each.map((card) => card.taskId))).toEqual([['t1'], ['t1']]);
      });

      it('has no people or types when the repositories fail', async () => {
        // Arrange
        const failing = {
          get: async () => Fail(new StorageFailure('x')),
          list: async () => Fail(new StorageFailure('x')),
        };
        const board = new TaskCardBoard(
          mock<TaskJournal>({ all: () => [aTask()], get: () => aTask() }),
          mock<FilesService>({ taskFiles: async () => Ok({ files: [], truncated: false }) }),
          mock<StaffRepository>(failing),
          mock<AgentTypesRepository>(failing),
          models.taskLifecycle,
          models.taskCards,
          new InMemoryRepository<Floor>([]),
          changesOf([]),
          models.intendedChanges,
        );

        // Act
        const card = await board.cardOf('task-1');

        // Assert
        expect({ type: card?.type, person: card?.person }).toEqual({
          type: 'software-engineer',
          person: undefined,
        });
      });
    });
  });
});
