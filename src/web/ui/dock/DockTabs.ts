import type {
  AppView,
  BrowserTabView,
  DesignView,
  FloorChatView,
  OfficeSnapshot,
  StaffMemberView,
  TerminalTabView,
} from '#shared/contract/OfficeSnapshot';
import type { DesignKind } from '#shared/kernel/Designs';

import { appsOn } from '../../domain/models/Apps';
import { designById } from '../../domain/models/Designs';
import { personById } from '../../domain/models/Selectors';
import type { DockPane, DockState } from './DockState';

/*
 * The tabs each section of the side pane has open on a floor. The sections list them and the pane counts them from the
 * same functions, so a section's badge says how many tabs it shows; the Chat section's unsent "New chat" draft is not
 * one of them, so it is not counted.
 */

/** The floor's terminal tabs, the user's and the agents'. */
export function terminalTabs(snapshot: OfficeSnapshot, floorId: string): readonly TerminalTabView[] {
  return snapshot.terminals.filter((tab) => tab.floorId === floorId);
}

/** The floor's browser tabs, the user's and the agents'. */
export function browserTabs(snapshot: OfficeSnapshot, floorId: string): readonly BrowserTabView[] {
  return snapshot.browserTabs.filter((tab) => tab.floorId === floorId);
}

/** The floor's chats; a chat with a person is theirs, not the floor's. */
export function chatTabs(snapshot: OfficeSnapshot, floorId: string): readonly FloorChatView[] {
  return snapshot.floorChats.filter((chat) => chat.floorId === floorId && !chat.staffId);
}

/** The people open in the People section who are still on the floor, in the order they were opened. */
export function peopleTabs(
  snapshot: OfficeSnapshot,
  dock: Pick<DockState, 'people'>,
  floorId: string,
): readonly StaffMemberView[] {
  return dock.people.flatMap((id) => {
    const person = personById(snapshot, id);
    return person?.floorId === floorId ? [person] : [];
  });
}

/** The floor's apps, its own and the global ones. */
export function appTabs(snapshot: OfficeSnapshot, floorId: string): readonly AppView[] {
  return appsOn(snapshot, floorId);
}

/** The mock-ups or decks open on the floor, in the order they were opened. */
export function designTabs(
  snapshot: OfficeSnapshot,
  dock: Pick<DockState, 'designs'>,
  floorId: string,
  kind: DesignKind,
): readonly DesignView[] {
  return dock.designs.flatMap((id) => {
    const design = designById(snapshot, id);
    return design?.floorId === floorId && design.kind === kind ? [design] : [];
  });
}

/** How many tabs each section of the side pane has open on the floor. */
export function paneTabCounts(
  snapshot: OfficeSnapshot,
  dock: Pick<DockState, 'people' | 'designs'>,
  floorId: string,
): Record<DockPane, number> {
  return {
    terminal: terminalTabs(snapshot, floorId).length,
    browser: browserTabs(snapshot, floorId).length,
    chat: chatTabs(snapshot, floorId).length,
    people: peopleTabs(snapshot, dock, floorId).length,
    apps: appTabs(snapshot, floorId).length,
    designs: designTabs(snapshot, dock, floorId, 'mockup').length,
    presentations: designTabs(snapshot, dock, floorId, 'deck').length,
  };
}
