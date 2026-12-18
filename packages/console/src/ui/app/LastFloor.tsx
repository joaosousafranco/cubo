import type { FloorView, OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { OfficeSelectors } from '../../domain/models/OfficeSelectors';
import { PreferencesService } from '../../domain/services/preferences-service/PreferencesService';
import { useSnapshot } from './OfficeHooks';

/** The floor shown last (`kept`), while it is still open; otherwise the ground floor. */
export function lastFloor(
  selectors: OfficeSelectors,
  snapshot: OfficeSnapshot,
  kept: string | null,
): FloorView | undefined {
  return selectors.floorById(snapshot, kept ?? undefined) ?? snapshot.floors[0];
}

/** Remembers the floor in the address, so the office opens on it next time; it draws nothing. */
export function RememberFloor(): null {
  useRememberFloor();
  return null;
}

function useRememberFloor(): void {
  const selectors = useInjection(OfficeSelectors);
  const snapshot = useSnapshot();
  const { floorId } = useParams();
  const preferences = useInjection(PreferencesService);
  const known = selectors.floorById(snapshot, floorId)?.id;
  useEffect(() => {
    if (known && preferences.kept('lastFloor') !== known) preferences.keep('lastFloor', known);
  }, [known, preferences]);
}
