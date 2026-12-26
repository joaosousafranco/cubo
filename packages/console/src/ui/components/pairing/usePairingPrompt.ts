import { useInjection } from '@jsfsi-core/ts-react';
import { useSyncExternalStore } from 'react';

import { OfficeStore, type PairingPrompt } from '../../../domain/services/office-store/OfficeStore';

/** What this page tells the person about pairing, as it changes. */
export function usePairingPrompt(): PairingPrompt {
  const store = useInjection(OfficeStore);
  return useSyncExternalStore(store.subscribePairingPrompt, store.getPairingPrompt);
}
