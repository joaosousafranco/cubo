import { useEffect } from 'react';
import { useParams } from 'react-router';

import type { FloorView, OfficeSnapshot } from '#shared/contract/OfficeSnapshot';

import { floorById } from '../../domain/models/Selectors';
import { useSnapshot } from './OfficeHooks';
import { keepPreference, keptPreference, PREFERENCE_STORAGE } from './Preferences';

/** Where the browser keeps the floor shown last. */
export const LAST_FLOOR_KEY = PREFERENCE_STORAGE.lastFloor;

/** The floor shown last, while it is still open; otherwise the ground floor. */
export function lastFloor(snapshot: OfficeSnapshot): FloorView | undefined {
  return floorById(snapshot, keptPreference('lastFloor') ?? undefined) ?? snapshot.floors[0];
}

/** Remembers the floor in the address, so the office opens on it next time; it draws nothing. */
export function RememberFloor(): null {
  useRememberFloor();
  return null;
}

function useRememberFloor(): void {
  const snapshot = useSnapshot();
  const { floorId } = useParams();
  const known = floorById(snapshot, floorId)?.id;
  useEffect(() => {
    if (known && keptPreference('lastFloor') !== known) keepPreference('lastFloor', known);
  }, [known]);
}
