import { act, screen } from '@testing-library/react';
import { Profiler, StrictMode, useState } from 'react';

import { aFloor, aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { renderWithOffice } from '../../../test/renderWithOffice';
import { useFloor, useOfficeSelector, useOfficeView, useSnapshot } from './OfficeHooks';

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

function FloorName({ floorId }: { floorId: string }) {
  return <p>{useFloor(floorId)?.name ?? 'no floor'}</p>;
}

function SwitchingFloors() {
  const [second, setSecond] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setSecond(true)}>
        Switch
      </button>
      <FloorName floorId={second ? 'floor-2' : 'floor-1'} />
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

    it('reads a floor', () => {
      // Act
      renderWithOffice(<FloorName floorId="floor-2" />, { snapshot });

      // Assert
      expect(screen.getByText('billing')).toBeInTheDocument();
    });

    it('reads nothing of a floor that is not there', () => {
      // Act
      renderWithOffice(<FloorName floorId="floor-9" />, { snapshot });

      // Assert
      expect(screen.getByText('no floor')).toBeInTheDocument();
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

    it('a floor does not render again when another floor changes', () => {
      // Arrange
      const { client, commits } = renderCounted(<FloorName floorId="floor-1" />);

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: structuredClone({
            ...snapshot,
            floors: [snapshot.floors[0]!, aFloor({ id: 'floor-2', name: 'payments' })],
          }),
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
      expect(screen.getByText('billing')).toBeInTheDocument();
    });

    it('a floor renders again when it changes', () => {
      // Arrange
      const { client, commits } = renderCounted(<FloorName floorId="floor-1" />);

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: structuredClone({
            ...snapshot,
            floors: [aFloor({ name: 'orders' }), snapshot.floors[1]!],
          }),
        }),
      );

      // Assert
      expect(commits()).toBe(1);
      expect(screen.getByText('orders')).toBeInTheDocument();
    });
  });

  describe('StrictMode', () => {
    it('a selector reads its part, skips another slice and follows its own under StrictMode', () => {
      // Arrange
      const { client, commits } = renderCounted(
        <StrictMode>
          <TaskTitles />
        </StrictMode>,
      );

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: structuredClone({ ...snapshot, staff: [aPerson({ id: 'staff-3' })] }),
        }),
      );
      const skipped = commits();
      act(() => client.emit({ type: 'tasks', tasks: [aTask({ title: 'Renamed' })] }));

      // Assert
      expect({ skipped, followed: commits() }).toEqual({ skipped: 0, followed: 1 });
      expect(screen.getByText('Renamed, Other floor')).toBeInTheDocument();
    });

    it('a view built anew from the same data skips, and follows a change, under StrictMode', () => {
      // Arrange
      const { client, commits } = renderCounted(
        <StrictMode>
          <TitleView />
        </StrictMode>,
      );

      // Act
      act(() => client.emit({ type: 'tasks', tasks: [aTask({ status: 'waiting' })] }));
      const skipped = commits();
      act(() => client.emit({ type: 'tasks', tasks: [aTask({ title: 'Renamed' })] }));

      // Assert
      expect({ skipped, followed: commits() }).toEqual({ skipped: 0, followed: 1 });
      expect(screen.getByText('Renamed, Other floor')).toBeInTheDocument();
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
