import type {
  BrowserTabView,
  FloorChatView,
  TerminalTabView,
} from '@cubo/contract/contract/OfficeSnapshot';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { useNavigate } from 'react-router-dom';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { FakeTerminalScreen } from '../../../../test/FakeTerminalScreen';
import { aDeck, aFloor, aMockup, anApp, aPerson, aSnapshot } from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { Dock } from './Dock';

vi.mock('./TerminalScreen', async () => {
  const { FakeTerminalScreen: Screen } = await import('../../../../test/FakeTerminalScreen');
  return { openScreen: (element: HTMLElement) => new Screen(element) };
});

const NOW = '2026-12-11T10:00:00.000Z';

function aTab(overrides: Partial<TerminalTabView> = {}): TerminalTabView {
  return {
    id: 'tab-1',
    floorId: 'floor-1',
    number: 1,
    title: 'bash',
    openedBy: { kind: 'you' },
    status: 'running',
    createdAt: NOW,
    ...overrides,
  };
}

function renderDock(
  terminals: TerminalTabView[] = [],
  options: { open?: boolean; client?: FakeOfficeClient } = {},
) {
  if (options.open !== false)
    localStorage.setItem(DOCK_KEY, JSON.stringify({ open: true, pane: 'terminal', width: 500 }));
  const client = options.client ?? new FakeOfficeClient();
  for (const tab of terminals) client.histories[tab.id] = { text: `${tab.title}$ `, seq: 1 };
  return renderWithOffice(<Dock />, {
    client,
    snapshot: aSnapshot({ terminals }),
    route: '/floors/floor-1',
    path: '/floors/:floorId',
  });
}

/** Moves to another floor the way the floor list does, so the dock follows the address. */
function GoToFloor2() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate('/floors/floor-2')}>
      Go to floor 2
    </button>
  );
}

/** The section the side pane shows, by its name: on a narrow pane the tab shows only its icon and badge. */
const selectedSection = () => screen.getByRole('tab', { selected: true }).getAttribute('title');

/**
 * jsdom has no layout, so the side pane's sections get the width given here, and its named sections need 10px a
 * character: more with each badge, and more in Portuguese than in English.
 */
function layOut(available: number) {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(available);
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
    return (this.textContent ?? '').length * 10;
  });
}

/** A ResizeObserver whose callbacks the test calls. */
function observeResizes() {
  const observers: { resize: () => void; observed: Element[]; disconnected: boolean }[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly observer: { resize: () => void; observed: Element[]; disconnected: boolean };
      constructor(resize: () => void) {
        this.observer = { resize, observed: [], disconnected: false };
        observers.push(this.observer);
      }
      observe(element: Element): void {
        this.observer.observed.push(element);
      }
      disconnect(): void {
        this.observer.disconnected = true;
      }
    },
  );
  return observers;
}

const selectedTerminal = () =>
  within(screen.getByRole('tablist', { name: 'Terminal tabs' })).getByRole('tab', {
    selected: true,
  }).textContent;

describe('Dock', () => {
  afterEach(() => {
    localStorage.clear();
    FakeTerminalScreen.opened = [];
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('counts on its rail the tabs agents opened on this floor, so a closed side pane still shows them', () => {
    // Arrange
    const agent = { kind: 'agent', taskId: 'task-1', name: 'Ada' } as const;

    // Act
    renderDock(
      [
        aTab({ id: 'tab-1', openedBy: agent }),
        aTab({ id: 'tab-2', openedBy: agent }),
        aTab({ id: 'tab-3' }),
        aTab({ id: 'tab-4', floorId: 'floor-2', openedBy: agent }),
      ],
      { open: false },
    );

    // Assert
    expect(
      screen
        .getAllByRole('button', { name: /^Open the (terminal|floor browser)/ })
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Open the terminal (Ctrl+`): 2 tabs agents opened', 'Open the floor browser']);
  });

  it('opens on the pane chosen from its rail, and remembers it', async () => {
    // Arrange
    const { user } = renderDock([], { open: false });

    // Act
    await user.click(screen.getByRole('button', { name: 'Open the floor browser' }));

    // Assert
    expect({
      selected: selectedSection(),
      empty: screen.getByText(/No browser tabs are open on orders-api/) instanceof HTMLElement,
      kept: JSON.parse(localStorage.getItem(DOCK_KEY) ?? '{}'),
    }).toEqual({
      selected: 'Browser',
      empty: true,
      kept: { open: true, pane: 'browser', width: 480, people: [], designs: [] },
    });
  });

  it('switches panes and closes to its rail', async () => {
    // Arrange
    const { user } = renderDock();
    await user.click(screen.getByRole('tab', { name: 'Chat' }));
    const intro = screen.getByText('Brainstorm about the floor').textContent;

    // Act
    await user.click(screen.getByRole('button', { name: 'Close the dock' }));

    // Assert
    expect([intro, screen.getByRole('navigation', { name: 'Dock' }).children.length]).toEqual([
      'Brainstorm about the floor',
      7,
    ]);
  });

  it('opens and closes the terminal with Ctrl+`', async () => {
    // Arrange
    renderDock([], { open: false });

    // Act
    fireEvent.keyDown(window, { key: '`', ctrlKey: true });
    const opened = selectedSection();
    fireEvent.keyDown(window, { key: '`' });
    fireEvent.keyDown(window, { key: '`', ctrlKey: true });

    // Assert
    expect([opened, screen.queryByRole('complementary', { name: 'Dock' })]).toEqual([
      'Terminal',
      null,
    ]);
  });

  it('opens the terminal with Ctrl+` from another pane', async () => {
    // Arrange
    localStorage.setItem(DOCK_KEY, JSON.stringify({ open: true, pane: 'chat', width: 500 }));
    renderWithOffice(<Dock />, { route: '/floors/floor-1', path: '/floors/:floorId' });

    // Act
    fireEvent.keyDown(window, { key: '`', ctrlKey: true });

    // Assert
    expect(selectedSection()).toBe('Terminal');
  });

  it('is resized with the arrow keys and by dragging, within the window', () => {
    // Arrange
    renderDock();
    const handle = screen.getByRole('separator', { name: 'Dock width' });

    // Act
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    const wider = handle.getAttribute('aria-valuenow');
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'Enter' });
    const narrower = handle.getAttribute('aria-valuenow');
    fireEvent.pointerDown(handle, { clientX: 600, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 500 });
    fireEvent.pointerUp(handle);
    fireEvent.pointerMove(handle, { clientX: 0 });

    // Assert
    expect([wider, narrower, handle.getAttribute('aria-valuenow')]).toEqual(['524', '476', '576']);
  });

  it('is not there without a floor', () => {
    // Act
    renderWithOffice(<Dock />, { snapshot: aSnapshot({ floors: [] }) });

    // Assert
    expect(screen.queryByRole('navigation', { name: 'Dock' })).not.toBeInTheDocument();
  });

  describe('tab badges', () => {
    const agent = { kind: 'agent', taskId: 'task-1', name: 'Ada' } as const;
    const aBrowserTab = (id: string, floorId = 'floor-1'): BrowserTabView => ({
      id,
      floorId,
      number: 1,
      title: 'Orders',
      url: 'http://localhost:3000',
      openedBy: agent,
      createdAt: NOW,
    });
    const snapshotWith = (terminals: TerminalTabView[]) =>
      aSnapshot({
        terminals,
        browserTabs: [aBrowserTab('web-1'), aBrowserTab('web-2', 'floor-2')],
        staff: [aPerson(), aPerson({ id: 'staff-2', floorId: 'floor-2' })],
        designs: [aDeck(), aDeck({ id: 'deck-2', floorId: 'floor-2' })],
      });
    const TERMINALS = [
      aTab(),
      aTab({ id: 'tab-2', number: 2 }),
      aTab({ id: 'tab-3', floorId: 'floor-2' }),
    ];

    beforeEach(() => layOut(1000));

    function renderBadges(terminals = TERMINALS) {
      localStorage.setItem(
        DOCK_KEY,
        JSON.stringify({
          open: true,
          pane: 'chat',
          width: 480,
          people: ['staff-1', 'staff-2'],
          designs: ['deck-1', 'deck-2'],
        }),
      );
      return renderWithOffice(<Dock />, {
        snapshot: snapshotWith(terminals),
        route: '/floors/floor-1',
        path: '/floors/:floorId',
      });
    }

    const sections = () =>
      within(screen.getAllByRole('tablist')[0] as HTMLElement)
        .getAllByRole('tab')
        .map((tab) => [tab.getAttribute('aria-label') ?? tab.textContent, tab.textContent]);

    it('shows on each section how many tabs it has open on this floor, and nothing on a section without tabs', () => {
      // Act
      renderBadges();

      // Assert
      expect(sections()).toEqual([
        ['Terminal, 2 tabs open', 'Terminal2'],
        ['Browser, 1 tab open', 'Browser1'],
        ['Chat', 'Chat'],
        ['People, 1 tab open', 'People1'],
        ['Apps', 'Apps'],
        ['Designs', 'Designs'],
        ['Presentations, 1 tab open', 'Presentations1'],
      ]);
    });

    it('says the count in Portuguese', () => {
      // Arrange
      renderBadges();

      // Act
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });

      // Assert
      expect(sections().map(([label]) => label)).toEqual([
        'Terminal, 2 separadores abertos',
        'Navegador, 1 separador aberto',
        'Conversa',
        'Pessoas, 1 separador aberto',
        'Apps',
        'Desenhos',
        'Apresentações, 1 separador aberto',
      ]);
    });

    it('updates a section’s badge as its tabs open and close', async () => {
      // Arrange
      const { user, client } = renderBadges();

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: snapshotWith([...TERMINALS, aTab({ id: 'tab-4' })]),
        }),
      );
      const opened = screen.getByRole('tab', { name: /^Terminal,/ }).textContent;
      await user.click(screen.getByRole('tab', { name: /^People,/ }));
      await user.click(screen.getByRole('button', { name: 'Close Ada' }));

      // Assert
      expect([
        opened,
        screen.getByRole('tab', { selected: true }).getAttribute('aria-label'),
      ]).toEqual(['Terminal3', null]);
    });

    it('counts this floor’s chats, leaving out chats with a person, its apps and its open mock-ups', () => {
      // Arrange
      const aChat = (id: string, overrides: Partial<FloorChatView> = {}): FloorChatView => ({
        id,
        floorId: 'floor-1',
        title: 'Ideas',
        startedAt: NOW,
        updatedAt: NOW,
        working: false,
        ...overrides,
      });
      localStorage.setItem(
        DOCK_KEY,
        JSON.stringify({
          open: true,
          pane: 'terminal',
          width: 480,
          designs: ['design-1', 'design-2', 'gone'],
        }),
      );

      // Act
      renderWithOffice(<Dock />, {
        snapshot: aSnapshot({
          floorChats: [
            aChat('chat-1'),
            aChat('chat-2'),
            aChat('chat-3', { staffId: 'staff-1' }),
            aChat('chat-4', { floorId: 'floor-2' }),
          ],
          apps: [anApp(), anApp({ id: 'app-2', name: 'other', floorId: 'floor-2' })],
          designs: [
            aMockup(),
            aMockup({ id: 'design-2', floorId: 'floor-2' }),
            aMockup({ id: 'design-3' }),
          ],
        }),
        route: '/floors/floor-1',
        path: '/floors/:floorId',
      });

      // Assert
      expect(sections().slice(2, 6)).toEqual([
        ['Chat, 2 tabs open', 'Chat2'],
        ['People', 'People'],
        ['Apps, 1 tab open', 'Apps1'],
        ['Designs, 1 tab open', 'Designs1'],
      ]);
    });

    it('shows a badge when the user opens a mock-up from its section, and drops it when they close it', async () => {
      // Arrange
      localStorage.setItem(DOCK_KEY, JSON.stringify({ open: true, pane: 'designs', width: 480 }));
      const { user } = renderWithOffice(<Dock />, {
        snapshot: aSnapshot({ designs: [aMockup()] }),
        route: '/floors/floor-1',
        path: '/floors/:floorId',
      });
      const before = screen.getByRole('tab', { name: 'Designs' }).textContent;

      // Act
      await user.click(screen.getByRole('button', { name: 'Open another design' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Ada · Checkout' }));
      const opened = screen.getByRole('tab', { name: /^Designs/ }).getAttribute('aria-label');
      await user.click(screen.getByRole('button', { name: 'Close Checkout' }));

      // Assert
      expect([
        before,
        opened,
        screen.getByRole('tab', { name: /^Designs/ }).getAttribute('aria-label'),
      ]).toEqual(['Designs', 'Designs, 1 tab open', null]);
    });

    it('counts the tabs of the floor the user moves to', async () => {
      // Arrange
      localStorage.setItem(DOCK_KEY, JSON.stringify({ open: true, pane: 'chat', width: 480 }));
      const { user } = renderWithOffice(
        <>
          <Dock />
          <GoToFloor2 />
        </>,
        {
          snapshot: aSnapshot({
            floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing' })],
            terminals: TERMINALS,
            browserTabs: [
              aBrowserTab('web-1'),
              aBrowserTab('web-2', 'floor-2'),
              aBrowserTab('web-3', 'floor-2'),
            ],
          }),
          route: '/floors/floor-1',
          path: '/floors/:floorId',
        },
      );
      const onFloor1 = sections().slice(0, 2);

      // Act
      await user.click(screen.getByRole('button', { name: 'Go to floor 2' }));

      // Assert
      expect([onFloor1, sections().slice(0, 2)]).toEqual([
        [
          ['Terminal, 2 tabs open', 'Terminal2'],
          ['Browser, 1 tab open', 'Browser1'],
        ],
        [
          ['Terminal, 1 tab open', 'Terminal1'],
          ['Browser, 2 tabs open', 'Browser2'],
        ],
      ]);
    });

    it('keeps the look of a wide pane: each section by its name, with no tooltip', () => {
      // Act
      renderBadges();

      // Assert
      expect(
        within(screen.getAllByRole('tablist')[0] as HTMLElement)
          .getAllByRole('tab')
          .map((tab) => tab.getAttribute('title')),
      ).toEqual([null, null, null, null, null, null, null]);
    });
  });

  describe('a narrow pane', () => {
    const tabs = () => within(screen.getAllByRole('tablist')[0] as HTMLElement).getAllByRole('tab');

    function renderNarrow(pane: string) {
      layOut(400);
      localStorage.setItem(DOCK_KEY, JSON.stringify({ open: true, pane, width: 480 }));
      return renderWithOffice(<Dock />, {
        snapshot: aSnapshot({
          terminals: [aTab(), aTab({ id: 'tab-2', number: 2 })],
          apps: [anApp()],
        }),
        route: '/floors/floor-1',
        path: '/floors/:floorId',
      });
    }

    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it('shows each section by its icon and badge only, naming it for screen readers and in its tooltip', () => {
      // Act
      renderNarrow('terminal');

      // Assert
      expect(
        tabs().map((tab) => [
          tab.getAttribute('aria-label'),
          tab.getAttribute('title'),
          tab.textContent,
        ]),
      ).toEqual([
        ['Terminal, 2 tabs open', 'Terminal', '2'],
        ['Browser', 'Browser', ''],
        ['Chat', 'Chat', ''],
        ['People', 'People', ''],
        ['Apps, 1 tab open', 'Apps', '1'],
        ['Designs', 'Designs', ''],
        ['Presentations', 'Presentations', ''],
      ]);
    });

    it('names its sections in Portuguese', () => {
      // Arrange
      renderNarrow('terminal');

      // Act
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });

      // Assert
      expect(
        tabs().map((tab) => [tab.getAttribute('aria-label'), tab.getAttribute('title')]),
      ).toEqual([
        ['Terminal, 2 separadores abertos', 'Terminal'],
        ['Navegador', 'Navegador'],
        ['Conversa', 'Conversa'],
        ['Pessoas', 'Pessoas'],
        ['Apps, 1 separador aberto', 'Apps'],
        ['Desenhos', 'Desenhos'],
        ['Apresentações', 'Apresentações'],
      ]);
    });

    it('scrolls the section it opens on, and each section chosen, into view', async () => {
      // Arrange
      const scrollIntoView =
        vi.fn<(this: Element, options?: ScrollIntoViewOptions | boolean) => void>();
      Element.prototype.scrollIntoView = scrollIntoView;
      const { user } = renderNarrow('designs');
      const onOpen = scrollIntoView.mock.contexts.map((tab) => tab.getAttribute('title'));

      // Act
      await user.click(screen.getByRole('tab', { name: 'Presentations' }));

      // Assert
      expect({
        onOpen,
        chosen: scrollIntoView.mock.contexts.at(-1)?.getAttribute('title'),
        how: scrollIntoView.mock.lastCall,
      }).toEqual({
        onOpen: ['Designs'],
        chosen: 'Presentations',
        how: [{ block: 'nearest', inline: 'nearest' }],
      });
    });
  });

  describe('how the sections show', () => {
    // With no tabs open, the named sections need 490px in English and 570px in Portuguese.
    const named = () =>
      within(screen.getAllByRole('tablist')[0] as HTMLElement)
        .getAllByRole('tab')
        .every((tab) => tab.getAttribute('title') === null);

    function renderSections(options: { client?: FakeOfficeClient } = {}) {
      localStorage.setItem(
        DOCK_KEY,
        JSON.stringify({ open: true, pane: 'presentations', width: 480 }),
      );
      return renderWithOffice(<Dock />, {
        ...options,
        snapshot: aSnapshot(),
        route: '/floors/floor-1',
        path: '/floors/:floorId',
      });
    }

    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it.each([
      [490, true],
      [489, false],
    ])('with %dpx for the sections, names them: %s', (available, expected) => {
      // Arrange
      layOut(available);

      // Act
      renderSections();

      // Assert
      expect(named()).toBe(expected);
    });

    it('shows only icons until it has measured the names', () => {
      // Act
      renderSections();

      // Assert
      expect(named()).toBe(false);
    });

    it('names the sections once the row grows wide enough, and scrolls the section shown back into view', () => {
      // Arrange
      layOut(400);
      const observers = observeResizes();
      const scrollIntoView =
        vi.fn<(this: Element, options?: ScrollIntoViewOptions | boolean) => void>();
      Element.prototype.scrollIntoView = scrollIntoView;
      renderSections();
      const before = named();

      // Act
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600);
      act(() => observers.at(-1)?.resize());

      // Assert
      expect({
        before,
        after: named(),
        observed: observers.at(-1)?.observed.length,
        scrolled: scrollIntoView.mock.contexts.map((tab) => tab.getAttribute('aria-selected')),
      }).toEqual({ before: false, after: true, observed: 2, scrolled: ['true', 'true'] });
    });

    it('measures the names again in another language', () => {
      // Arrange
      layOut(520);
      renderSections();
      const inEnglish = named();

      // Act
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });

      // Assert
      expect([inEnglish, named()]).toEqual([true, false]);
    });

    it('measures the names again when a badge appears', () => {
      // Arrange
      layOut(495);
      const client = new FakeOfficeClient();
      renderSections({ client });
      const before = named();

      // Act
      act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot({ terminals: [aTab()] }) }));

      // Assert
      expect([before, named()]).toEqual([true, false]);
    });

    it('stops watching the row’s width when the side pane closes', async () => {
      // Arrange
      layOut(600);
      const observers = observeResizes();
      const { user } = renderSections();

      // Act
      await user.click(screen.getByRole('button', { name: 'Close the dock' }));

      // Assert
      expect(observers.map((observer) => observer.disconnected)).toEqual(observers.map(() => true));
    });
  });

  describe('terminal', () => {
    it('offers to open a terminal when there is none', async () => {
      // Arrange
      const { user, client } = renderDock();

      // Act
      await user.click(screen.getAllByRole('button', { name: 'New terminal' })[1] as HTMLElement);

      // Assert
      expect(client.commands).toEqual([{ name: 'terminals.open', input: { floorId: 'floor-1' } }]);
    });

    it('lists the floor’s tabs, saying who opened each, and shows the newest', async () => {
      // Act
      renderDock([
        aTab(),
        aTab({
          id: 'tab-2',
          number: 2,
          title: 'npm run dev',
          openedBy: { kind: 'agent', taskId: 't', name: 'Ada' },
        }),
        aTab({ id: 'tab-3', floorId: 'floor-2', number: 1 }),
      ]);

      // Assert
      const tabs = within(screen.getByRole('tablist', { name: 'Terminal tabs' })).getAllByRole(
        'tab',
      );
      expect(
        tabs.map((tab) => [tab.textContent, tab.title, tab.getAttribute('aria-selected')]),
      ).toEqual([
        ['You1. bash', 'Opened by you', 'false'],
        ['Ada2. npm run dev', 'Opened by Ada', 'true'],
      ]);
      expect(await screen.findByTestId('terminal-screen')).toBeInTheDocument();
    });

    it('shows the tab picked, opens a new one, and closes one', async () => {
      // Arrange
      const { user, client } = renderDock([aTab(), aTab({ id: 'tab-2', number: 2 })]);

      // Act
      await user.click(screen.getByRole('tab', { name: '1. bash' }));
      const picked = selectedTerminal();
      await user.click(screen.getByRole('button', { name: 'New terminal' }));
      await user.click(screen.getByRole('button', { name: 'Close terminal 2' }));

      // Assert
      expect({ picked, selected: selectedTerminal() }).toEqual({
        picked: 'You1. bash',
        selected: 'You2. bash',
      });
      expect(client.commands.filter((command) => command.name !== 'terminals.resize')).toEqual([
        { name: 'terminals.open', input: { floorId: 'floor-1' } },
        { name: 'terminals.close', input: { tabId: 'tab-2' } },
      ]);
    });

    it('says when a tab’s shell has ended', () => {
      // Act
      renderDock([
        aTab({ status: 'exited', exitCode: 130 }),
        aTab({ id: 'tab-2', number: 2, status: 'exited' }),
      ]);

      // Assert
      expect(screen.getByRole('status').textContent).toBe('The shell has ended (exit code ?).');
    });

    it('shows the new tab once it arrives', async () => {
      // Arrange
      const { client } = renderDock([aTab()]);

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: aSnapshot({
            terminals: [aTab(), aTab({ id: 'tab-2', number: 2, title: 'zsh' })],
          }),
        }),
      );

      // Assert
      expect(selectedTerminal()).toBe('You2. zsh');
    });
  });
});
