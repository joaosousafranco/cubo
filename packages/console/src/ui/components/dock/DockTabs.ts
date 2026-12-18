import type {
  AppView,
  BrowserTabView,
  DesignView,
  FloorChatView,
  OfficeSnapshot,
  StaffMemberView,
  TerminalTabView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { DesignKind } from '@cubo/contract/kernel/Designs';
import { useInjection } from '@jsfsi-core/ts-react';
import { Apps } from '../../../domain/models/Apps';
import { Designs } from '../../../domain/models/Designs';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import type { DockPane, DockState } from './DockState';

/*
 * The tabs each section of the side pane has open on a floor. The sections list them and the pane counts them from the
 * same functions, so a section's badge says how many tabs it shows; the Chat section's unsent "New chat" draft is not
 * one of them, so it is not counted.
 */

/** What the tabs are read from: the office's people, its apps and its designs. */
export type DockModels = {
  readonly selectors: OfficeSelectors;
  readonly apps: Apps;
  readonly designs: Designs;
};

/** The models the pane reads its tabs from. */
export function useDockModels(): DockModels {
  return {
    selectors: useInjection(OfficeSelectors),
    apps: useInjection(Apps),
    designs: useInjection(Designs),
  };
}

/** The floor's terminal tabs, the user's and the agents'. */
export function terminalTabs(
  snapshot: OfficeSnapshot,
  floorId: string,
): readonly TerminalTabView[] {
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
  models: DockModels,
  snapshot: OfficeSnapshot,
  dock: Pick<DockState, 'people'>,
  floorId: string,
): readonly StaffMemberView[] {
  return dock.people.flatMap((id) => {
    const person = models.selectors.personById(snapshot, id);
    return person?.floorId === floorId ? [person] : [];
  });
}

/** The floor's apps, its own and the global ones. */
export function appTabs(
  models: DockModels,
  snapshot: OfficeSnapshot,
  floorId: string,
): readonly AppView[] {
  return models.apps.appsOn(snapshot, floorId);
}

/** The mock-ups or decks open on the floor, in the order they were opened. */
export function designTabs(
  models: DockModels,
  snapshot: OfficeSnapshot,
  dock: Pick<DockState, 'designs'>,
  floorId: string,
  kind: DesignKind,
): readonly DesignView[] {
  return dock.designs.flatMap((id) => {
    const design = models.designs.designById(snapshot, id);
    return design?.floorId === floorId && design.kind === kind ? [design] : [];
  });
}

/** How many tabs each section of the side pane has open on the floor. */
export function paneTabCounts(
  models: DockModels,
  snapshot: OfficeSnapshot,
  dock: Pick<DockState, 'people' | 'designs'>,
  floorId: string,
): Record<DockPane, number> {
  return {
    terminal: terminalTabs(snapshot, floorId).length,
    browser: browserTabs(snapshot, floorId).length,
    chat: chatTabs(snapshot, floorId).length,
    people: peopleTabs(models, snapshot, dock, floorId).length,
    apps: appTabs(models, snapshot, floorId).length,
    designs: designTabs(models, snapshot, dock, floorId, 'mockup').length,
    presentations: designTabs(models, snapshot, dock, floorId, 'deck').length,
  };
}
