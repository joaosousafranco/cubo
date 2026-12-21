import type {
  BrowserTabView,
  FloorChatView,
  TerminalTabView,
} from '@cubo/contract/contract/OfficeSnapshot';
import { AppInput } from '@cubo/contract/kernel/AppInput';
import { PageDocument } from '@cubo/contract/kernel/PageDocument';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import { aDeck, aMockup, anApp, aPerson, aSnapshot } from '../../../../test/fixtures';
import { Apps } from '../../../domain/models/Apps';
import { Designs } from '../../../domain/models/Designs';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { DEFAULT_DOCK } from './DockState';
import {
  appTabs,
  browserTabs,
  chatTabs,
  designTabs,
  paneTabCounts,
  peopleTabs,
  terminalTabs,
} from './DockTabs';

const NOW = '2026-12-11T10:00:00.000Z';

const MODELS = {
  selectors: new OfficeSelectors(new TaskStates()),
  apps: new Apps(new AppInput()),
  designs: new Designs(new PageDocument()),
};

const aTerminal = (id: string, floorId = 'floor-1'): TerminalTabView => ({
  id,
  floorId,
  number: 1,
  title: 'bash',
  openedBy: { kind: 'you' },
  status: 'running',
  createdAt: NOW,
});

const aBrowserTab = (id: string, floorId = 'floor-1'): BrowserTabView => ({
  id,
  floorId,
  number: 1,
  title: 'Orders',
  url: 'http://localhost:3000',
  openedBy: { kind: 'you' },
  createdAt: NOW,
});

const aChat = (id: string, overrides: Partial<FloorChatView> = {}): FloorChatView => ({
  id,
  floorId: 'floor-1',
  title: 'Ideas',
  startedAt: NOW,
  updatedAt: NOW,
  working: false,
  ...overrides,
});

const SNAPSHOT = aSnapshot({
  terminals: [aTerminal('t-1'), aTerminal('t-2'), aTerminal('t-3', 'floor-2')],
  browserTabs: [aBrowserTab('b-1'), aBrowserTab('b-2', 'floor-2')],
  floorChats: [
    aChat('c-1'),
    aChat('c-2', { staffId: 'staff-1' }),
    aChat('c-3', { floorId: 'floor-2' }),
  ],
  staff: [aPerson(), aPerson({ id: 'staff-2', floorId: 'floor-2' })],
  apps: [anApp(), anApp({ id: 'app-2', name: 'other', floorId: 'floor-2' })],
  designs: [aMockup(), aDeck(), aMockup({ id: 'design-2', floorId: 'floor-2' })],
});

const DOCK = {
  ...DEFAULT_DOCK,
  people: ['staff-1', 'staff-2', 'gone'],
  designs: ['design-1', 'deck-1', 'design-2', 'gone'],
};

const ids = (tabs: readonly { id: string }[]) => tabs.map((tab) => tab.id);

describe('DockTabs', () => {
  it('lists only this floor’s terminal and browser tabs', () => {
    // Act
    const tabs = [ids(terminalTabs(SNAPSHOT, 'floor-1')), ids(browserTabs(SNAPSHOT, 'floor-1'))];

    // Assert
    expect(tabs).toEqual([['t-1', 't-2'], ['b-1']]);
  });

  it('lists this floor’s chats, leaving out the chats with a person', () => {
    // Act
    const tabs = ids(chatTabs(SNAPSHOT, 'floor-1'));

    // Assert
    expect(tabs).toEqual(['c-1']);
  });

  it('lists the open people on this floor, dropping the ones gone or on another floor', () => {
    // Act
    const tabs = ids(peopleTabs(MODELS, SNAPSHOT, DOCK, 'floor-1'));

    // Assert
    expect(tabs).toEqual(['staff-1']);
  });

  it('lists this floor’s apps', () => {
    // Act
    const tabs = ids(appTabs(MODELS, SNAPSHOT, 'floor-1'));

    // Assert
    expect(tabs).toEqual(['app-1']);
  });

  it('lists the open designs of a kind on this floor, dropping the ones gone or on another floor', () => {
    // Act
    const tabs = [
      ids(designTabs(MODELS, SNAPSHOT, DOCK, 'floor-1', 'mockup')),
      ids(designTabs(MODELS, SNAPSHOT, DOCK, 'floor-1', 'deck')),
    ];

    // Assert
    expect(tabs).toEqual([['design-1'], ['deck-1']]);
  });

  it('counts the tabs of every section of the side pane', () => {
    // Act
    const counts = paneTabCounts(MODELS, SNAPSHOT, DOCK, 'floor-1');

    // Assert
    expect(counts).toEqual({
      terminal: 2,
      browser: 1,
      chat: 1,
      people: 1,
      apps: 1,
      designs: 1,
      presentations: 1,
    });
  });
});
