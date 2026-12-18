import { useInjection } from '@jsfsi-core/ts-react';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';

import { ChatSuggestionProvider } from './ChatSuggestion';
import { DOCK, type DockState, readDock } from './DockState';

export type DockControl = {
  readonly dock: DockState;
  /** Changes the dock and remembers it for the next visit. */
  change(next: (now: DockState) => DockState): void;
  /** The browser tab the reader looks at; none means the newest. */
  readonly browserTab: string | undefined;
  chooseBrowserTab(tabId: string | undefined): void;
};

const DockContext = createContext<DockControl | null>(null);

/**
 * The dock's state, shared so that anything in the office, a link in agent text say, can open it on a pane; with it,
 * whether the office suggests its chat (see ChatSuggestion).
 */
export function DockProvider({ children }: { children: ReactNode }) {
  const preferences = useInjection(PreferencesService);
  const [dock, setDock] = useState<DockState>(() => readDock(preferences.recall(DOCK)));
  const [browserTab, chooseBrowserTab] = useState<string>();
  const change = useCallback(
    (next: (now: DockState) => DockState) => {
      setDock((now) => {
        const changed = next(now);
        preferences.remember(DOCK, JSON.stringify(changed));
        return changed;
      });
    },
    [preferences],
  );
  const control = useMemo(
    () => ({ dock, change, browserTab, chooseBrowserTab }),
    [dock, change, browserTab],
  );
  return (
    <DockContext.Provider value={control}>
      <ChatSuggestionProvider>{children}</ChatSuggestionProvider>
    </DockContext.Provider>
  );
}

export function useDock(): DockControl {
  const control = useContext(DockContext);
  if (!control) throw new Error('useDock needs a DockProvider');
  return control;
}

/** The dock where there is one; null outside it. */
export function useOptionalDock(): DockControl | null {
  return useContext(DockContext);
}
