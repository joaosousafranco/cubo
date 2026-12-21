import type { OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { act } from '@testing-library/react';
import { Profiler } from 'react';
import { aFloor, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { PersonCard } from '../../components/people/PersonCard';
import { TasksPage } from '../work/TasksPage';
import { BoardView } from './BoardView';
import { FloorPage } from './FloorPage';
import { NeedsYouButton, NeedsYouRail } from './NeedsYouRail';
import { layoutOffice } from './OfficeLayout';
import { OfficeScene } from './OfficeScene';
import { WallCounters } from './WallCounters';

const route = { route: '/floors/floor-1', path: '/floors/:floorId' };

const UPDATES = 200;

const PEOPLE = Array.from({ length: 8 }, (_, index) =>
  aPerson({
    id: `staff-${index}`,
    name: `Person ${index}`,
    departmentId: index % 2 === 0 ? 'dep-1' : 'dep-2',
  }),
);

/** The reference floor: two departments, eight people, each on a task of their own. */
const reference = aSnapshot({
  floors: [
    aFloor({
      departments: [
        { id: 'dep-1', name: 'Engineering', color: 'violet' },
        { id: 'dep-2', name: 'Quality', color: 'emerald' },
      ],
    }),
  ],
  staff: PEOPLE,
  tasks: PEOPLE.map((person, index) =>
    aTask({ id: `task-${index}`, staffId: person.id, title: `Task ${index}` }),
  ),
});

/** A snapshot as the server sends it: every object new, as JSON makes it. */
const fromTheWire = (snapshot: OfficeSnapshot): OfficeSnapshot => structuredClone(snapshot);

const withTerminals = (count: number): OfficeSnapshot =>
  fromTheWire({
    ...reference,
    terminals: [
      {
        id: 'tab-1',
        floorId: 'floor-1',
        number: 1,
        title: `npm test ${count}`,
        openedBy: { kind: 'you' },
        status: 'running',
        createdAt: reference.floors[0]!.createdAt,
      },
    ],
  });

const withTask = (change: (task: TaskView) => TaskView, taskId: string): OfficeSnapshot =>
  fromTheWire({
    ...reference,
    tasks: reference.tasks.map((task) => (task.id === taskId ? change(task) : task)),
  });

const selectors = new OfficeSelectors(new TaskStates());
const floor = reference.floors[0]!;
const layout = layoutOffice(
  selectors.departmentGroups(reference, floor),
  selectors.loungeOf(reference, floor.id),
);
const nothing = () => {};

/**
 * Renders the floor page, and beside it the scene and each person's card, each in a profiler that counts the commits it
 * takes part in after the first drawing.
 */
function renderFloor() {
  const commits = new Map<string, number>([
    ['scene', 0],
    ...PEOPLE.map((person): [string, number] => [person.id, 0]),
  ]);
  const counted = (id: string) => commits.set(id, (commits.get(id) ?? 0) + 1);
  const rendered = renderWithOffice(
    <>
      <FloorPage />
      <Profiler id="scene" onRender={counted}>
        <OfficeScene
          floor={floor}
          layout={layout}
          zoom={1}
          onPerson={nothing}
          onHire={nothing}
          onOpenBoard={nothing}
          onOpenApp={nothing}
        />
      </Profiler>
      {PEOPLE.map((person) => (
        <Profiler key={person.id} id={person.id} onRender={counted}>
          <PersonCard person={person} />
        </Profiler>
      ))}
    </>,
    { ...route, snapshot: reference },
  );
  for (const id of commits.keys()) commits.set(id, 0);
  const cards = () =>
    Object.fromEntries(PEOPLE.map((person) => [person.id, commits.get(person.id)]));
  return { ...rendered, scene: () => commits.get('scene'), cards };
}

const noCards = Object.fromEntries(PEOPLE.map((person) => [person.id, 0]));

describe('FloorPage render budget', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  describe('Behavior', () => {
    it(`draws the scene and the cards no more after ${UPDATES} updates that change only the terminals`, () => {
      // Arrange
      const { client, scene, cards } = renderFloor();

      // Act
      for (let count = 0; count < UPDATES; count++)
        act(() => client.emit({ type: 'snapshot', snapshot: withTerminals(count) }));

      // Assert
      expect({ scene: scene(), cards: cards() }).toEqual({ scene: 0, cards: noCards });
    });

    it('draws only the card of the person whose task changed, and the scene that shows it', () => {
      // Arrange
      const { client, scene, cards } = renderFloor();

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: withTask((task) => ({ ...task, status: 'waiting' }), 'task-3'),
        }),
      );

      // Assert
      expect({ scene: scene(), cards: cards() }).toEqual({
        scene: 1,
        cards: { ...noCards, 'staff-3': 1 },
      });
    });

    it('draws only the card of the person whose task changed through a tasks event', () => {
      // Arrange
      const { client, cards } = renderFloor();
      const changed = fromTheWire(reference).tasks.map((task) =>
        task.id === 'task-5' ? { ...task, title: 'Renamed' } : task,
      );

      // Act
      act(() => client.emit({ type: 'tasks', tasks: changed }));

      // Assert
      expect(cards()).toEqual({ ...noCards, 'staff-5': 1 });
    });
  });

  describe('Behavior of the Needs-you rail and the wall counters', () => {
    /** Renders the floor page (its rail inside) and beside it the rail, its button and the counters, each counted. */
    function renderRail() {
      const commits = new Map<string, number>([
        ['scene', 0],
        ['rail', 0],
        ['button', 0],
        ['counters', 0],
      ]);
      const counted = (id: string) => commits.set(id, (commits.get(id) ?? 0) + 1);
      const rendered = renderWithOffice(
        <>
          <FloorPage />
          <Profiler id="scene" onRender={counted}>
            <OfficeScene
              floor={floor}
              layout={layout}
              zoom={1}
              onPerson={nothing}
              onHire={nothing}
              onOpenBoard={nothing}
              onOpenApp={nothing}
            />
          </Profiler>
          <Profiler id="rail" onRender={counted}>
            <NeedsYouRail
              floorId={floor.id}
              over={false}
              onPick={nothing}
              onFold={nothing}
              onClose={nothing}
            />
          </Profiler>
          <Profiler id="button" onRender={counted}>
            <NeedsYouButton floorId={floor.id} folded onOpen={nothing} />
          </Profiler>
          <Profiler id="counters" onRender={counted}>
            <WallCounters floorId={floor.id} />
          </Profiler>
        </>,
        { ...route, snapshot: reference },
      );
      for (const id of commits.keys()) commits.set(id, 0);
      return { ...rendered, counts: () => Object.fromEntries(commits) };
    }

    it(`draws none of them, nor the scene, after ${UPDATES} updates that change only the terminals`, () => {
      // Arrange
      const { client, counts } = renderRail();

      // Act
      for (let count = 0; count < UPDATES; count++)
        act(() => client.emit({ type: 'snapshot', snapshot: withTerminals(count) }));

      // Assert
      expect(counts()).toEqual({ scene: 0, rail: 0, button: 0, counters: 0 });
    });

    it('draws each when a task starts to need the user', () => {
      // Arrange
      const { client, counts } = renderRail();

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: withTask(
            (task) => ({
              ...task,
              status: 'waiting',
              pendingPermission: {
                id: 'perm-1',
                title: 'Run npm test',
                options: [{ id: 'yes', name: 'Allow', kind: 'allow_once' }],
                requestedAt: task.updatedAt,
              },
            }),
            'task-3',
          ),
        }),
      );

      // Assert
      // The rail's second commit is the new card's own "waiting" clock reading the time as it mounts, in that card alone.
      expect(counts()).toEqual({ scene: 1, rail: 2, button: 1, counters: 1 });
    });
  });

  describe('Behavior of the board and the Tasks page', () => {
    /** Renders the Tasks page and the board, each counting its commits after the first drawing. */
    function renderLists() {
      const commits = new Map<string, number>([
        ['tasks', 0],
        ['board', 0],
      ]);
      const counted = (id: string) => commits.set(id, (commits.get(id) ?? 0) + 1);
      const rendered = renderWithOffice(
        <>
          <Profiler id="tasks" onRender={counted}>
            <TasksPage />
          </Profiler>
          <Profiler id="board" onRender={counted}>
            <BoardView
              floor={floor}
              groups={selectors.departmentGroups(reference, floor)}
              onPerson={nothing}
              onOpenBoard={nothing}
            />
          </Profiler>
        </>,
        { route: '/floors/floor-1/tasks', path: '/floors/:floorId/tasks', snapshot: reference },
      );
      commits.set('tasks', 0).set('board', 0);
      return { ...rendered, counts: () => Object.fromEntries(commits) };
    }

    it(`draws neither after ${UPDATES} updates that change only the terminals`, () => {
      // Arrange
      const { client, counts } = renderLists();

      // Act
      for (let count = 0; count < UPDATES; count++)
        act(() => client.emit({ type: 'snapshot', snapshot: withTerminals(count) }));

      // Assert
      expect(counts()).toEqual({ tasks: 0, board: 0 });
    });

    it('draws each once when a task they list changes', () => {
      // Arrange
      const { client, counts } = renderLists();

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: withTask((task) => ({ ...task, title: 'Renamed' }), 'task-2'),
        }),
      );

      // Assert
      expect(counts()).toEqual({ tasks: 1, board: 1 });
    });
  });
});
