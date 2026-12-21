import { act, screen } from '@testing-library/react';
import { Profiler, useState } from 'react';

import { aFloor, aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { renderWithOffice } from '../../../test/renderWithOffice';
import {
  useFloor,
  useOfficeSelector,
  useOfficeView,
  useSnapshot,
  useStaffOnFloor,
  useTask,
  useTasksOnFloor,
} from './OfficeHooks';

function FloorCount() {
  return <p>{useSnapshot().floors.length}</p>;
}

function TaskTitles() {
  const tasks = useOfficeSelector((state) => state.snapshot?.tasks);
  return <p>{tasks?.map((task) => task.title).join(', ')}</p>;
}

/** A new object on every read, the same data while the task's title holds. */
function TitleView() {
  const view = useOfficeView((snapshot) => ({ titles: snapshot.tasks.map((task) => task.title) }));
  return <p>{view.titles.join(', ')}</p>;
}

function FloorParts({ floorId, taskId }: { floorId: string; taskId: string }) {
  const floor = useFloor(floorId);
  const task = useTask(taskId);
  const staff = useStaffOnFloor(floorId);
  const tasks = useTasksOnFloor(floorId);
  return (
    <p>
      {[floor?.name ?? 'no floor', task?.title ?? 'no task', staff.length, tasks.length].join(
        ' / ',
      )}
    </p>
  );
}

function SwitchingFloors() {
  const [second, setSecond] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setSecond(true)}>
        Switch
      </button>
      <FloorParts floorId={second ? 'floor-2' : 'floor-1'} taskId={second ? 'task-2' : 'task-1'} />
    </>
  );
}

const snapshot = aSnapshot({
  floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing' })],
  staff: [aPerson(), aPerson({ id: 'staff-2', floorId: 'floor-2' })],
  tasks: [aTask(), aTask({ id: 'task-2', floorId: 'floor-2', title: 'Other floor' })],
});

/** Renders `ui` and counts its commits after the first. */
function renderCounted(ui: React.ReactNode) {
  let commits = 0;
  const rendered = renderWithOffice(
    <Profiler id="counted" onRender={() => commits++}>
      {ui}
    </Profiler>,
    { snapshot },
  );
  commits = 0;
  return { ...rendered, commits: () => commits };
}

describe('OfficeHooks', () => {
  afterEach(() => vi.clearAllMocks());

  describe('Render', () => {
    it('reads the floors of the loaded office', () => {
      // Act
      renderWithOffice(<FloorCount />);

      // Assert
      expect(screen.getByText('1')).toBeInTheDocument();
    });

    it('reads a floor, a task, and the staff and tasks on a floor', () => {
      // Act
      renderWithOffice(<FloorParts floorId="floor-2" taskId="task-2" />, { snapshot });

      // Assert
      expect(screen.getByText('billing / Other floor / 1 / 1')).toBeInTheDocument();
    });

    it('reads nothing of a floor or a task that is not there', () => {
      // Act
      renderWithOffice(<FloorParts floorId="floor-9" taskId="task-9" />, { snapshot });

      // Assert
      expect(screen.getByText('no floor / no task / 0 / 0')).toBeInTheDocument();
    });
  });

  describe('Behavior', () => {
    it('a selector’s component does not render again when another slice changes', () => {
      // Arrange
      const { client, commits } = renderCounted(<TaskTitles />);

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: structuredClone({
            ...snapshot,
            notices: [],
            terminals: [],
            acting: [],
            rules: [],
            staff: [...snapshot.staff, aPerson({ id: 'staff-3' })],
          }),
        }),
      );

      // Assert
      expect(commits()).toBe(0);
    });

    it('renders again when its selection changes', () => {
      // Arrange
      const { client, commits } = renderCounted(<TaskTitles />);

      // Act
      act(() => client.emit({ type: 'tasks', tasks: [aTask({ title: 'Round the VAT up' })] }));

      // Assert
      expect(commits()).toBe(1);
      expect(screen.getByText('Round the VAT up, Other floor')).toBeInTheDocument();
    });

    it('a view built anew from the same data does not render again', () => {
      // Arrange
      const { client, commits } = renderCounted(<TitleView />);

      // Act
      act(() => client.emit({ type: 'tasks', tasks: [aTask({ status: 'waiting' })] }));

      // Assert
      expect(commits()).toBe(0);
    });

    it('a view renders again when its data changes', () => {
      // Arrange
      const { client, commits } = renderCounted(<TitleView />);

      // Act
      act(() => client.emit({ type: 'tasks', tasks: [aTask({ title: 'Renamed' })] }));

      // Assert
      expect(commits()).toBe(1);
      expect(screen.getByText('Renamed, Other floor')).toBeInTheDocument();
    });

    it('a floor’s parts do not render again when another floor changes', () => {
      // Arrange
      const { client, commits } = renderCounted(<FloorParts floorId="floor-1" taskId="task-1" />);

      // Act
      act(() =>
        client.emit({
          type: 'tasks',
          tasks: [aTask({ id: 'task-2', floorId: 'floor-2', title: 'Moved on' })],
        }),
      );

      // Assert
      expect(commits()).toBe(0);
    });

    it('selects again when its props change', async () => {
      // Arrange
      const { user } = renderWithOffice(<SwitchingFloors />, { snapshot });

      // Act
      await user.click(screen.getByRole('button', { name: 'Switch' }));

      // Assert
      expect(screen.getByText('billing / Other floor / 1 / 1')).toBeInTheDocument();
    });

    it('a floor’s parts render again when a task on it is added', () => {
      // Arrange
      const { client, commits } = renderCounted(<FloorParts floorId="floor-1" taskId="task-1" />);

      // Act
      act(() => client.emit({ type: 'tasks', tasks: [aTask({ id: 'task-3' })] }));

      // Assert
      expect(commits()).toBe(1);
      expect(screen.getByText('orders-api / Fix the VAT rounding / 1 / 2')).toBeInTheDocument();
    });
  });

  describe('Error handling', () => {
    it('refuses to render before the office is loaded', () => {
      // Arrange
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});

      // Act
      const rendering = () => renderWithOffice(<FloorCount />, { snapshot: null });

      // Assert
      expect(rendering).toThrow('useSnapshot needs the office to be loaded.');
      quiet.mockRestore();
    });

    it('refuses to read a view before the office is loaded', () => {
      // Arrange
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});

      // Act
      const rendering = () => renderWithOffice(<TitleView />, { snapshot: null });

      // Assert
      expect(rendering).toThrow('useSnapshot needs the office to be loaded.');
      quiet.mockRestore();
    });
  });
});
