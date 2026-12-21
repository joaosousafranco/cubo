import type {
  FloorView,
  OfficeSnapshot,
  StaffMemberView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useRef, useSyncExternalStore } from 'react';

import { OfficeSelectors } from '../../domain/models/OfficeSelectors';
import type { OfficeState } from '../../domain/models/OfficeState';
import { SnapshotSharing } from '../../domain/models/SnapshotSharing';
import { OfficeStore } from '../../domain/services/office-store/OfficeStore';

/** The office as this page knows it, drawn again whenever any of it changes; the hot paths select a part instead. */
export function useOfficeState(): OfficeState {
  const store = useInjection(OfficeStore);
  return useSyncExternalStore(store.subscribe, store.getState);
}

/** The office snapshot, drawn again whenever any of it changes; only used below the shell, which waits for the first one. */
export function useSnapshot(): OfficeSnapshot {
  const { snapshot } = useOfficeState();
  return loaded(snapshot);
}

function loaded(snapshot: OfficeSnapshot | undefined): OfficeSnapshot {
  if (!snapshot) throw new Error('useSnapshot needs the office to be loaded.');
  return snapshot;
}

type Selection<T> = {
  readonly state: OfficeState;
  readonly select: (state: OfficeState) => T;
  readonly value: T;
};

/**
 * A part of the office's state, drawn again only when the part changes: while `isEqual` holds between the last part and
 * the new one, the component keeps the last and does not render.
 */
export function useOfficeSelector<T>(
  select: (state: OfficeState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const store = useInjection(OfficeStore);
  const last = useRef<Selection<T>>(undefined);
  const selection = () => {
    const state = store.getState();
    const kept = last.current;
    // A render brings a new `select` (its props may have changed), so it selects again; the same one reads the same part.
    if (kept?.state === state && kept.select === select) return kept.value;
    const next = select(state);
    const value = kept && isEqual(kept.value, next) ? kept.value : next;
    last.current = { state, select, value };
    return value;
  };
  return useSyncExternalStore(store.subscribe, selection);
}

/**
 * What a component reads from the loaded snapshot, built by `select`, drawn again only when its data changes: a view
 * built anew with the same data is the last one.
 */
export function useOfficeView<T>(select: (snapshot: OfficeSnapshot) => T): T {
  const sharing = useInjection(SnapshotSharing);
  return useOfficeSelector(
    (state) => select(loaded(state.snapshot)),
    (a, b) => sharing.same(a, b),
  );
}

/** A list from the loaded snapshot, drawn again only when an item in it, or its order, changes. */
function useOfficeList<T>(select: (snapshot: OfficeSnapshot) => readonly T[]): readonly T[] {
  const selectors = useInjection(OfficeSelectors);
  return useOfficeSelector(
    (state) => select(loaded(state.snapshot)),
    (a, b) => selectors.sameItems(a, b),
  );
}

export function useFloor(floorId: string | undefined): FloorView | undefined {
  const selectors = useInjection(OfficeSelectors);
  return useOfficeSelector((state) => selectors.floorById(loaded(state.snapshot), floorId));
}

export function useTask(taskId: string | undefined): TaskView | undefined {
  const selectors = useInjection(OfficeSelectors);
  return useOfficeSelector((state) => selectors.taskById(loaded(state.snapshot), taskId));
}

export function useStaffOnFloor(floorId: string): readonly StaffMemberView[] {
  const selectors = useInjection(OfficeSelectors);
  return useOfficeList((snapshot) => selectors.staffOnFloor(snapshot, floorId));
}

export function useTasksOnFloor(floorId: string): readonly TaskView[] {
  const selectors = useInjection(OfficeSelectors);
  return useOfficeList((snapshot) => selectors.tasksOnFloor(snapshot, floorId));
}
