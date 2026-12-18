import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useSyncExternalStore } from 'react';

import type { OfficeState } from '../../domain/models/OfficeState';
import { OfficeStore } from '../../domain/services/office-store/OfficeStore';

/** The office as this page knows it, drawn again whenever it changes. */
export function useOfficeState(): OfficeState {
  const store = useInjection(OfficeStore);
  return useSyncExternalStore(store.subscribe, store.getState);
}

/** The office snapshot; only used below the shell, which waits for the first one. */
export function useSnapshot(): OfficeSnapshot {
  const { snapshot } = useOfficeState();
  if (!snapshot) throw new Error('useSnapshot needs the office to be loaded.');
  return snapshot;
}
