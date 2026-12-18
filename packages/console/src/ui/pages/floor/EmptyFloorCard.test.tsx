import type { FloorChatView, OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useNavigate } from 'react-router-dom';

import { aFloor, aPerson, aSnapshot } from '../../../../test/fixtures';
import { CHAT_SUGGESTION_KEY, DOCK_KEY } from '../../../../test/kept-keys';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { AppBar } from '../../app/shell/AppBar';
import { useChatSuggestion } from '../../components/dock/ChatSuggestion';
import { readEndedSuggestions } from '../../components/dock/ChatSuggestionStore';
import { Dock } from '../../components/dock/Dock';
import { readDock } from '../../components/dock/DockState';
import i18n from '../../i18n/i18n';
import { FloorPage } from './FloorPage';

const LOOK_KEY = 'cubo.floorLook';
const SUGGESTED = 'Suggested: start here to brainstorm about the floor';

const aChat = (overrides: Partial<FloorChatView> = {}): FloorChatView => ({
  id: 'chat-1',
  floorId: 'floor-1',
  title: 'Caching ideas',
  startedAt: '2026-12-11T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
  working: false,
  ...overrides,
});

const empty = aSnapshot({ staff: [] });
const twoEmptyFloors = aSnapshot({
  staff: [],
  floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing' })],
});

function renderFloor(snapshot: OfficeSnapshot = empty, floorId = 'floor-1') {
  return renderWithOffice(
    <>
      <AppBar />
      <FloorPage />
      <Dock />
    </>,
    { snapshot, route: `/floors/${floorId}`, path: '/floors/:floorId' },
  );
}

const card = () =>
  screen
    .queryByRole('heading', { name: /Nobody works on|ninguém trabalha em/ })
    ?.closest('section') ?? null;
const railChat = () => screen.getByRole('button', { name: 'Open the floor chat' });
const glowing = () => railChat().getAttribute('aria-description') === SUGGESTED;

describe('EmptyFloorCard', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each(['office', 'board'])(
    'leads to the chat on a floor nobody works on, in the %s view',
    (look) => {
      // Arrange
      localStorage.setItem(LOOK_KEY, look);

      // Act
      renderFloor();

      // Assert
      const shown = card();
      expect({
        title: shown && within(shown).getByRole('heading').textContent,
        body: shown?.getAttribute('aria-describedby') !== null,
        buttons:
          shown &&
          within(shown)
            .getAllByRole('button')
            .map((button) => button.textContent),
        where:
          shown &&
          within(shown).getByText('The chat is in the side pane, on the right.').isConnected,
        glowing: glowing(),
        railClass: railChat().className.includes('suggest-pulse'),
      }).toEqual({
        title: 'Nobody works on orders-api yet',
        body: true,
        buttons: ['Brainstorm in the chat', 'Give a task'],
        where: true,
        glowing: true,
        railClass: true,
      });
    },
  );

  it.each([
    [
      'onboarding is pending',
      aSnapshot({ staff: [], floors: [aFloor({ interview: { state: 'pending' } })] }),
      'office',
    ],
    [
      'the floor has no departments',
      aSnapshot({ staff: [], floors: [aFloor({ departments: [] })] }),
      'office',
    ],
    ['someone works on the floor', aSnapshot(), 'office'],
  ])('shows no card and nothing glows when %s', async (_, snapshot, look) => {
    // Arrange
    localStorage.setItem(LOOK_KEY, look);

    // Act
    renderFloor(snapshot);
    await settle();

    // Assert
    expect({
      card: card(),
      glowing: glowing(),
      description: railChat().hasAttribute('aria-description'),
    }).toEqual({
      card: null,
      glowing: false,
      description: false,
    });
  });

  it('opens the chat with its message box focused, says so, and ends the glow on that floor', async () => {
    // Arrange
    const { user } = renderFloor();

    // Act
    await user.click(screen.getByRole('button', { name: 'Brainstorm in the chat' }));

    // Assert
    const dock = readDock(localStorage.getItem(DOCK_KEY));
    const brainstorm = screen.getByRole('button', { name: 'The chat is open, on the right' });
    expect({
      open: dock.open,
      pane: dock.pane,
      focused:
        document.activeElement ===
        screen.getByRole('textbox', { name: 'Ask about the floor, or think out loud…' }),
      disabled: brainstorm.hasAttribute('disabled'),
      ended: readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY)),
      card: card() !== null,
    }).toEqual({
      open: true,
      pane: 'chat',
      focused: true,
      disabled: true,
      ended: ['floor-1'],
      card: true,
    });
  });

  it('focuses the message box of the chat already started when it opens from the card', async () => {
    // Arrange
    const { user } = renderFloor(aSnapshot({ staff: [], floorChats: [aChat()] }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Brainstorm in the chat' }));

    // Assert
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Ask about the floor, or think out loud…' }),
    );
  });

  it('opens the Give a task dialog for the floor', async () => {
    // Arrange
    const { user } = renderFloor();

    // Act
    await user.click(screen.getByRole('button', { name: 'Give a task' }));

    // Assert
    expect(screen.getByRole('dialog', { name: 'New task' }).isConnected).toBe(true);
  });

  it('keeps the glow ended on a floor across visits, while another empty floor still glows', async () => {
    // Arrange
    const first = renderFloor(twoEmptyFloors);
    await first.user.click(screen.getByRole('button', { name: 'Brainstorm in the chat' }));
    await first.user.click(screen.getByRole('button', { name: 'Close the dock' }));
    first.unmount();

    // Act
    const again = renderFloor(twoEmptyFloors);
    const ended = glowing();
    again.unmount();
    renderFloor(twoEmptyFloors, 'floor-2');

    // Assert
    expect({ ended, other: glowing(), card: card() !== null }).toEqual({
      ended: false,
      other: true,
      card: true,
    });
  });

  it('goes away live when someone is hired; when everyone leaves the card comes back but the glow does not', () => {
    // Arrange
    const { client } = renderFloor();

    // Act
    act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot({ staff: [aPerson()] }) }));
    const hired = { card: card(), glowing: glowing() };
    act(() => client.emit({ type: 'snapshot', snapshot: empty }));

    // Assert
    expect({ hired, left: { card: card() !== null, glowing: glowing() } }).toEqual({
      hired: { card: null, glowing: false },
      left: { card: true, glowing: false },
    });
  });

  it('ends the glow when a first chat message starts a chat, and never glows where a chat was started', () => {
    // Arrange
    const { client } = renderFloor();
    const before = glowing();

    // Act
    act(() =>
      client.emit({ type: 'snapshot', snapshot: aSnapshot({ staff: [], floorChats: [aChat()] }) }),
    );

    // Assert
    expect({
      before,
      after: glowing(),
      ended: readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY)),
    }).toEqual({
      before: true,
      after: false,
      ended: ['floor-1'],
    });
  });

  it('leaves the dock open on another section as it is and makes the Chat entry of its sections glow', () => {
    // Arrange
    localStorage.setItem(DOCK_KEY, JSON.stringify({ open: true, pane: 'terminal', width: 480 }));

    // Act
    renderFloor();

    // Assert
    const chat = within(screen.getByRole('tablist', { name: 'Dock' })).getByRole('tab', {
      name: 'Chat',
    });
    const dock = readDock(localStorage.getItem(DOCK_KEY));
    expect({
      open: dock.open,
      pane: dock.pane,
      description: chat.getAttribute('aria-description'),
      glows: chat.className.includes('suggest-pulse'),
      terminal: within(screen.getByRole('tablist', { name: 'Dock' }))
        .getByRole('tab', { name: 'Terminal' })
        .hasAttribute('aria-description'),
    }).toEqual({
      open: true,
      pane: 'terminal',
      description: SUGGESTED,
      glows: true,
      terminal: false,
    });
  });

  it('ends the glow when the chat opens from the rail', async () => {
    // Arrange
    const { user } = renderFloor();

    // Act
    await user.click(railChat());

    // Assert
    expect(JSON.parse(localStorage.getItem(CHAT_SUGGESTION_KEY) ?? '[]')).toEqual(['floor-1']);
  });

  it('puts a dot on the menu button and a Suggested badge on the menu’s Chat entry, and ends the glow from there', async () => {
    // Arrange
    const { user } = renderFloor();
    const menuButton = screen.getByRole('button', { name: 'Open the menu' });
    const dotted = {
      description: menuButton.getAttribute('aria-description'),
      dot: within(menuButton).queryByTestId('menu-suggestion') !== null,
    };
    await user.click(menuButton);

    // Act
    const entry = within(screen.getByRole('region', { name: 'Dock' })).getByRole('button', {
      name: 'Chat',
    });
    const badged = {
      description: entry.getAttribute('aria-description'),
      badge: entry.textContent,
    };
    await user.click(entry);

    // Assert
    expect({
      dotted,
      badged,
      ended: readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY)),
      after: screen.getByRole('button', { name: 'Open the menu' }).hasAttribute('aria-description'),
    }).toEqual({
      dotted: { description: 'Suggested: the floor chat', dot: true },
      badged: { description: SUGGESTED, badge: 'ChatSuggested' },
      ended: ['floor-1'],
      after: false,
    });
  });

  it('names the floor in Portuguese too', async () => {
    // Arrange
    renderFloor();

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));

    // Assert
    const shown = card();
    expect(
      shown &&
        within(shown)
          .getAllByRole('button')
          .map((button) => button.textContent),
    ).toEqual(['Trocar ideias na conversa', 'Dar uma tarefa']);
    expect(shown && within(shown).getByRole('heading').textContent).toBe(
      'Ainda ninguém trabalha em orders-api',
    );
  });
});

function Hop({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(to)}>
      go {to}
    </button>
  );
}

function renderHopping(snapshot: OfficeSnapshot) {
  return renderWithOffice(
    <>
      <Hop to="/floors/floor-1" />
      <Hop to="/floors/floor-2" />
      <FloorPage />
      <Dock />
    </>,
    { snapshot, route: '/floors/floor-1', path: '/floors/:floorId' },
  );
}

const title = () => card()?.querySelector('h2')?.textContent ?? null;
const hired = (floorId: string) => aPerson({ id: `staff-${floorId}`, floorId });

describe('EmptyFloorCard edges', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    ['not JSON', '[floor-1'],
    ['an object', '{"floor-1":true}'],
    ['a number', '42'],
    ['null', 'null'],
    ['a list of other values', '[1, null, {}]'],
  ])('still leads to the chat and glows when the kept floors are %s', (_, kept) => {
    // Arrange
    localStorage.setItem(CHAT_SUGGESTION_KEY, kept);

    // Act
    renderFloor();

    // Assert
    expect({ card: card() !== null, glowing: glowing() }).toEqual({ card: true, glowing: true });
  });

  it('writes a clean list over corrupt kept floors once the glow ends', async () => {
    // Arrange
    localStorage.setItem(CHAT_SUGGESTION_KEY, '[floor-1');
    const { user } = renderFloor();

    // Act
    await user.click(screen.getByRole('button', { name: 'Brainstorm in the chat' }));

    // Assert
    expect(readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY))).toEqual(['floor-1']);
  });

  it.each([
    ['its own key', CHAT_SUGGESTION_KEY],
    ['the key an older office kept it under', 'xp-office.chatSuggestionEnded'],
  ])('keeps the card but not the glow on a floor ended under %s', (_, key) => {
    // Arrange
    localStorage.setItem(key, JSON.stringify(['floor-1']));

    // Act
    renderFloor();

    // Assert
    expect({ card: card() !== null, glowing: glowing() }).toEqual({ card: true, glowing: false });
  });

  it('follows the floor when switching floors while the card shows', async () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [hired('floor-3')],
      floors: [
        aFloor(),
        aFloor({ id: 'floor-2', name: 'billing' }),
        aFloor({ id: 'floor-3', name: 'search' }),
      ],
    });
    const { user } = renderHopping(snapshot);
    const seen = [{ title: title(), glowing: glowing() }];

    // Act
    await user.click(screen.getByRole('button', { name: 'Brainstorm in the chat' }));
    await user.click(screen.getByRole('button', { name: 'Close the dock' }));
    seen.push({ title: title(), glowing: glowing() });
    await user.click(screen.getByRole('button', { name: 'go /floors/floor-2' }));
    seen.push({ title: title(), glowing: glowing() });

    // Assert
    expect(seen).toEqual([
      { title: 'Nobody works on orders-api yet', glowing: true },
      { title: 'Nobody works on orders-api yet', glowing: false },
      { title: 'Nobody works on billing yet', glowing: true },
    ]);
  });

  it('ends the suggestion on the floor switched to while the chat stays open, as the chat opened there by any route', async () => {
    // Arrange
    const { user } = renderHopping(twoEmptyFloors);
    await user.click(screen.getByRole('button', { name: 'Brainstorm in the chat' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'go /floors/floor-2' }));

    // Assert
    expect({
      title: title(),
      ended: readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY)),
    }).toEqual({
      title: 'Nobody works on billing yet',
      ended: ['floor-1', 'floor-2'],
    });
  });

  it('does not bring the glow back on a floor ended when coming back to it, and the card names it again', async () => {
    // Arrange
    const { user } = renderHopping(twoEmptyFloors);
    await user.click(screen.getByRole('button', { name: 'Brainstorm in the chat' }));
    await user.click(screen.getByRole('button', { name: 'Close the dock' }));
    await user.click(screen.getByRole('button', { name: 'go /floors/floor-2' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'go /floors/floor-1' }));

    // Assert
    expect({ title: title(), glowing: glowing() }).toEqual({
      title: 'Nobody works on orders-api yet',
      glowing: false,
    });
  });

  it('shows no card after switching to a floor with staff, and the first floor’s glow does not follow', async () => {
    // Arrange
    const { user } = renderHopping(
      aSnapshot({ staff: [hired('floor-2')], floors: twoEmptyFloors.floors }),
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'go /floors/floor-2' }));

    // Assert
    expect({ card: card(), glowing: glowing() }).toEqual({ card: null, glowing: false });
  });

  it('ends the suggestion of another floor where someone is hired live, while this floor keeps glowing', () => {
    // Arrange
    const { client } = renderFloor(twoEmptyFloors);

    // Act
    act(() =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({ staff: [hired('floor-2')], floors: twoEmptyFloors.floors }),
      }),
    );

    // Assert
    expect({
      glowing: glowing(),
      card: card() !== null,
      ended: readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY)),
    }).toEqual({
      glowing: true,
      card: true,
      ended: ['floor-2'],
    });
  });

  it('brings the card back each time everyone leaves, and the glow never', () => {
    // Arrange
    const { client } = renderFloor();
    const states: unknown[] = [];

    // Act
    for (const snapshot of [aSnapshot(), empty, aSnapshot(), empty]) {
      act(() => client.emit({ type: 'snapshot', snapshot }));
      states.push({ card: card() !== null, glowing: glowing() });
    }

    // Assert
    expect(states).toEqual([
      { card: false, glowing: false },
      { card: true, glowing: false },
      { card: false, glowing: false },
      { card: true, glowing: false },
    ]);
  });

  it('keeps the glow when the snapshot changes without anyone hired or a chat started', () => {
    // Arrange
    const { client } = renderFloor();

    // Act
    act(() =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({ staff: [], floors: [aFloor({ name: 'orders' })] }),
      }),
    );

    // Assert
    expect({
      title: title(),
      glowing: glowing(),
      ended: readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY)),
    }).toEqual({
      title: 'Nobody works on orders yet',
      glowing: true,
      ended: [],
    });
  });

  it('does not take the focus when it shows, and sits outside a floor that still scrolls and zooms', async () => {
    // Arrange
    const { user } = renderFloor();

    // Act
    const zoom = screen.getByRole('button', { name: 'Zoom in' });
    await user.click(zoom);

    // Assert
    expect({
      focusInCard: card()?.contains(document.activeElement),
      outsideFloor: !screen
        .getByRole('region', { name: 'Office view' })
        .parentElement?.contains(card()),
      zoomed: screen.queryByText('100%') === null,
    }).toEqual({ focusInCard: false, outsideFloor: true, zoomed: true });
  });

  it('leaves Ctrl+` and the dock’s width as they were while the card shows', async () => {
    // Arrange
    renderFloor();

    // Act
    fireEvent.keyDown(window, { key: '`', ctrlKey: true });
    const opened = readDock(localStorage.getItem(DOCK_KEY));
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Dock width' }), { key: 'ArrowLeft' });

    // Assert
    expect({
      open: opened.open,
      pane: opened.pane,
      widened: readDock(localStorage.getItem(DOCK_KEY)).width > opened.width,
    }).toEqual({
      open: true,
      pane: 'terminal',
      widened: true,
    });
  });

  it('takes the focus once: closing and reopening the chat later does not pull it back to the message box', async () => {
    // Arrange
    const { user } = renderFloor();
    await user.click(screen.getByRole('button', { name: 'Brainstorm in the chat' }));
    await user.click(screen.getByRole('button', { name: 'Close the dock' }));
    await user.click(screen.getByRole('button', { name: 'Give a task' }));
    await user.keyboard('{Escape}');

    // Act
    await user.click(railChat());

    // Assert
    expect(document.activeElement).not.toBe(
      screen.queryByRole('textbox', { name: 'Ask about the floor, or think out loud…' }),
    );
  });

  it('lets the buttons come after what it says, in reading order, and describes the card by its heading and body', () => {
    // Arrange
    renderFloor();

    // Act
    const shown = card();
    const order = [...(shown?.querySelectorAll('h2, p, button') ?? [])].map((node) =>
      node.tagName.toLowerCase(),
    );
    const labelled = shown?.getAttribute('aria-labelledby');
    const described = shown?.getAttribute('aria-describedby');

    // Assert
    expect({
      order,
      labelledBy: labelled && document.getElementById(labelled)?.tagName,
      describedBy:
        described &&
        document.getElementById(described)?.textContent?.startsWith('Start by brainstorming'),
      tabbable: shown?.querySelectorAll('[tabindex]').length,
    }).toEqual({
      order: ['h2', 'p', 'p', 'button', 'button'],
      labelledBy: 'H2',
      describedBy: true,
      tabbable: 0,
    });
  });

  it('leaves no description on the rail, the sections or the menu once the glow ends', async () => {
    // Arrange
    localStorage.setItem(DOCK_KEY, JSON.stringify({ open: true, pane: 'terminal', width: 480 }));
    const { user } = renderFloor();
    const tab = () =>
      within(screen.getByRole('tablist', { name: 'Dock' })).getByRole('tab', { name: 'Chat' });
    const before = [
      tab().hasAttribute('aria-description'),
      tab().className.includes('suggest-pulse'),
    ];

    // Act
    await user.click(tab());

    // Assert
    expect({
      before,
      tab: [tab().hasAttribute('aria-description'), tab().className.includes('suggest-pulse')],
      menu: screen.getByRole('button', { name: 'Open the menu' }).hasAttribute('aria-description'),
      dot: screen.queryByTestId('menu-suggestion'),
    }).toEqual({ before: [true, true], tab: [false, false], menu: false, dot: null });
  });

  it('describes the suggestion in Portuguese on the rail and the menu', async () => {
    // Arrange
    renderFloor();

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));

    // Assert
    expect({
      rail: screen
        .getByRole('button', { name: /conversa do piso/i })
        .getAttribute('aria-description'),
      menu: screen.getByRole('button', { name: /menu/i }).getAttribute('aria-description'),
    }).toEqual({
      rail: 'Sugestão: comece aqui a trocar ideias sobre o piso',
      menu: 'Sugestão: a conversa do piso',
    });
  });

  it('says the chat is open in Portuguese and names the floor in the card after switching language', async () => {
    // Arrange
    const { user } = renderFloor();
    await act(() => i18n.changeLanguage('pt-PT'));

    // Act
    await user.click(screen.getByRole('button', { name: 'Trocar ideias na conversa' }));

    // Assert
    expect(
      screen.getByRole('button', { name: /A conversa está aberta/ }).hasAttribute('disabled'),
    ).toBe(true);
  });

  /*
   * jsdom lays nothing out, so this rests on the classes; the browser check measured the card at 390×700, down from 262px
   * to the height given in the commit. It follows the floor's column (below 42rem), so a phone's narrow column gets it.
   */
  it('is compact on a phone: its title, where the chat is and two buttons, with the icon and the body dropped', () => {
    // Arrange
    renderFloor();
    const shown = card();
    const phoneHidden = (element: Element | null | undefined) =>
      element?.className.split(' ').includes('@max-2xl:hidden') ?? false;

    // Act
    const hidden = shown && {
      icon: phoneHidden(shown.querySelector('svg')?.parentElement),
      where: phoneHidden(within(shown).getByText('The chat is in the menu.').parentElement),
      title: phoneHidden(within(shown).getByRole('heading')),
      body: phoneHidden(within(shown).getByText(/^Start by brainstorming/)),
      buttons: within(shown)
        .getAllByRole('button')
        .map((button) => phoneHidden(button) || phoneHidden(button.parentElement)),
    };

    // Assert
    expect(hidden).toEqual({
      icon: true,
      where: false,
      title: false,
      body: true,
      buttons: [false, false],
    });
  });
});

function Reader() {
  useChatSuggestion();
  return null;
}

describe('useChatSuggestion', () => {
  it('needs a ChatSuggestionProvider around it', () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // Act
    const rendering = () => render(<Reader />);

    // Assert
    expect(rendering).toThrow('useChatSuggestion needs a ChatSuggestionProvider');
  });
});
