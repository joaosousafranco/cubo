import { useParams } from 'react-router';

import type { FloorView } from '#shared/contract/OfficeSnapshot';

import { floorById } from '../../domain/models/Selectors';
import { lastFloor } from './LastFloor';
import { useSnapshot } from './OfficeHooks';

/** The floor in the address, or the floor shown last when the page is not about one. */
export function useCurrentFloor(): FloorView | undefined {
  const snapshot = useSnapshot();
  const { floorId } = useParams();
  return floorById(snapshot, floorId) ?? lastFloor(snapshot);
}
