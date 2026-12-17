import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { staffOnFloor } from '../../domain/models/Selectors';
import { useOfficeState } from '../app/OfficeHooks';
import { useCurrentFloor } from '../app/useCurrentFloor';
import { readEndedSuggestions, withEnded, writeEndedSuggestions } from './ChatSuggestionStore';
import { chatTabs } from './DockTabs';

export type ChatSuggestion = {
  /** The floor whose empty-floor card shows now; none while no card shows. */
  readonly shownOn: string | undefined;
  show(floorId: string | undefined): void;
  /** The floors where the office stopped suggesting the chat, kept for the next visit. */
  readonly ended: readonly string[];
  end(floorId: string): void;
  /** The chat's message box takes the focus the next time the chat shows. */
  readonly focusRequested: boolean;
  requestFocus(): void;
  focusTaken(): void;
};

/**
 * How a suggested place glows: a still ring and tint, with a soft pulse around it that stops for readers who ask for
 * less motion (see .suggest-pulse in global.css).
 */
export const SUGGESTED = 'suggest-pulse bg-primary/10 text-primary ring-2 ring-primary/50';

const ChatSuggestionContext = createContext<ChatSuggestion | null>(null);

/**
 * Whether the office suggests the floor chat, shared by the empty floor's card, the side pane and the menu. The suggestion
 * ends for good on a floor where someone is hired or a chat is started, whichever page the reader is on.
 */
export function ChatSuggestionProvider({ children }: { children: ReactNode }) {
  const { snapshot } = useOfficeState();
  const [shownOn, show] = useState<string>();
  const [ended, setEnded] = useState(() => readEndedSuggestions(localStorage));
  const [focusRequested, setFocusRequested] = useState(false);

  const endAll = useCallback((floorIds: readonly string[]) => {
    setEnded((now) => {
      const next = withEnded(now, floorIds);
      if (next !== now) writeEndedSuggestions(localStorage, next);
      return next;
    });
  }, []);
  const end = useCallback((floorId: string) => endAll([floorId]), [endAll]);
  const requestFocus = useCallback(() => setFocusRequested(true), []);
  const focusTaken = useCallback(() => setFocusRequested(false), []);

  useEffect(() => {
    if (!snapshot) return;
    const busy = snapshot.floors
      .filter((floor) => staffOnFloor(snapshot, floor.id).length > 0 || chatTabs(snapshot, floor.id).length > 0)
      .map((floor) => floor.id);
    endAll(busy);
  }, [snapshot, endAll]);

  const suggestion = useMemo(
    () => ({ shownOn, show, ended, end, focusRequested, requestFocus, focusTaken }),
    [shownOn, ended, end, focusRequested, requestFocus, focusTaken],
  );
  return <ChatSuggestionContext.Provider value={suggestion}>{children}</ChatSuggestionContext.Provider>;
}

export function useChatSuggestion(): ChatSuggestion {
  const suggestion = useContext(ChatSuggestionContext);
  if (!suggestion) throw new Error('useChatSuggestion needs a ChatSuggestionProvider');
  return suggestion;
}

/** Whether the office suggests the chat on the current floor now: its empty-floor card shows and it has not ended. */
export function useChatSuggested(): boolean {
  const { shownOn, ended } = useChatSuggestion();
  const floor = useCurrentFloor();
  return floor !== undefined && floor.id === shownOn && !ended.includes(floor.id);
}
