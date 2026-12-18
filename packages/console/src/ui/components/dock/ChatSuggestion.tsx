import { useInjection } from '@jsfsi-core/ts-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { useOfficeState } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { CHAT_SUGGESTION, pruned, readEndedSuggestions, withEnded } from './ChatSuggestionStore';
import { chatTabs } from './DockTabs';

export type ChatSuggestionState = {
  /** The floor whose empty-floor card shows now; none while no card shows. */
  readonly shownOn: string | undefined;
  /** The floors where the office stopped suggesting the chat, kept for the next visit. */
  readonly ended: readonly string[];
  /** The chat's message box takes the focus the next time the chat shows. */
  readonly focusRequested: boolean;
};

/** What changes the suggestion; the very same functions for the provider's whole life. */
export type ChatSuggestionActions = {
  show(floorId: string | undefined): void;
  end(floorId: string): void;
  requestFocus(): void;
  focusTaken(): void;
};

export type ChatSuggestion = ChatSuggestionState & ChatSuggestionActions;

const NO_SUGGESTION: ChatSuggestionState = { shownOn: undefined, ended: [], focusRequested: false };

const ChatSuggestionStateContext = createContext<ChatSuggestionState>(NO_SUGGESTION);
const ChatSuggestionActionsContext = createContext<ChatSuggestionActions | null>(null);

/**
 * Whether the office suggests the floor chat, shared by the empty floor's card, the side pane and the menu. The suggestion
 * ends for good on a floor where someone is hired or a chat is started, whichever page the reader is on; a deleted
 * floor is forgotten. The actions sit in their own context, so what only changes the suggestion (the floor page) does
 * not render again whenever it changes.
 */
export function ChatSuggestionProvider({ children }: { children: ReactNode }) {
  const selectors = useInjection(OfficeSelectors);
  const { snapshot } = useOfficeState();
  const [shownOn, show] = useState<string>();
  const preferences = useInjection(PreferencesService);
  const [ended, setEnded] = useState(() =>
    readEndedSuggestions(preferences.recall(CHAT_SUGGESTION)),
  );
  const [focusRequested, setFocusRequested] = useState(false);
  const written = useRef(ended);

  const end = useCallback((floorId: string) => setEnded((now) => withEnded(now, [floorId])), []);
  const requestFocus = useCallback(() => setFocusRequested(true), []);
  const focusTaken = useCallback(() => setFocusRequested(false), []);

  useEffect(() => {
    // A snapshot with no floors at all (a reset, a restart) is no proof every floor was deleted: forget none on it.
    if (!snapshot || snapshot.floors.length === 0) return;
    const live = snapshot.floors.map((floor) => floor.id);
    const busy = snapshot.floors
      .filter(
        (floor) =>
          selectors.staffOnFloor(snapshot, floor.id).length > 0 ||
          chatTabs(snapshot, floor.id).length > 0,
      )
      .map((floor) => floor.id);
    setEnded((now) => pruned(withEnded(now, busy), live));
  }, [snapshot]);

  // Kept after the change, never while rendering; a storage that refuses only means the suggestion may come back.
  useEffect(() => {
    if (written.current === ended) return;
    written.current = ended;
    try {
      preferences.remember(CHAT_SUGGESTION, JSON.stringify(ended));
    } catch {
      // Nothing to do: the floors stay ended for this visit.
    }
  }, [ended, preferences]);

  const actions = useMemo(
    () => ({ show, end, requestFocus, focusTaken }),
    [end, requestFocus, focusTaken],
  );
  const state = useMemo(
    () => ({ shownOn, ended, focusRequested }),
    [shownOn, ended, focusRequested],
  );
  return (
    <ChatSuggestionActionsContext.Provider value={actions}>
      <ChatSuggestionStateContext.Provider value={state}>
        {children}
      </ChatSuggestionStateContext.Provider>
    </ChatSuggestionActionsContext.Provider>
  );
}

/** Only what changes the suggestion: a reader of this alone does not render again when the suggestion changes. */
export function useChatSuggestionActions(): ChatSuggestionActions {
  const actions = useContext(ChatSuggestionActionsContext);
  if (!actions) throw new Error('useChatSuggestion needs a ChatSuggestionProvider');
  return actions;
}

export function useChatSuggestion(): ChatSuggestion {
  const actions = useChatSuggestionActions();
  const state = useContext(ChatSuggestionStateContext);
  return useMemo(() => ({ ...state, ...actions }), [state, actions]);
}

/** Whether the office suggests the chat on the current floor now: its empty-floor card shows and it has not ended. */
export function useChatSuggested(): boolean {
  const { shownOn, ended } = useChatSuggestion();
  const floor = useCurrentFloor();
  return floor !== undefined && floor.id === shownOn && !ended.includes(floor.id);
}
