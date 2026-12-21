import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useParams } from 'react-router-dom';
import { OfficeSelectors } from '../../domain/models/OfficeSelectors';
import { PreferencesService } from '../../domain/services/preferences-service/PreferencesService';
import { lastFloor } from './LastFloor';
import { useOfficeView } from './OfficeHooks';

/** The floor in the address, or the floor shown last when the page is not about one; drawn again only when it changes. */
export function useCurrentFloor(): FloorView | undefined {
  const selectors = useInjection(OfficeSelectors);
  const { floorId } = useParams();
  const preferences = useInjection(PreferencesService);
  return useOfficeView(
    (snapshot) =>
      selectors.floorById(snapshot, floorId) ??
      lastFloor(selectors, snapshot, preferences.kept('lastFloor')),
  );
}
