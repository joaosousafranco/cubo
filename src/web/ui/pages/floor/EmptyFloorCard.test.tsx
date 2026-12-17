import { act, render, screen, within } from '@testing-library/react';

import type { FloorChatView, OfficeSnapshot } from '#shared/contract/OfficeSnapshot';

import { aFloor, aPerson, aSnapshot } from '../../../test/fixtures';
import { renderWithOffice } from '../../../test/renderWithOffice';
import { AppBar } from '../../app/shell/AppBar';
import { useChatSuggestion } from '../../dock/ChatSuggestion';
import { CHAT_SUGGESTION_KEY, readEndedSuggestions } from '../../dock/ChatSuggestionStore';
import { Dock } from '../../dock/Dock';
import { DOCK_KEY, readDock } from '../../dock/DockState';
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
  screen.queryByRole('heading', { name: /Nobody works on|ninguém trabalha em/ })?.closest('section') ?? null;
const railChat = () => screen.getByRole('button', { name: 'Open the floor chat' });
const glowing = () => railChat().getAttribute('aria-description') === SUGGESTED;

describe('EmptyFloorCard', () => {
  afterEach(() => {
    localStorage.clear();
    void i18n.changeLanguage('en');
  });

  it.each(['office', 'board'])('leads to the chat on a floor nobody works on, in the %s view', (look) => {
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
      where: shown && within(shown).getByText('The chat is in the side pane, on the right.').isConnected,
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
  });

  it.each([
    [
      'onboarding is pending',
      aSnapshot({ staff: [], floors: [aFloor({ interview: { state: 'pending' } })] }),
      'office',
    ],
    ['the floor has no departments', aSnapshot({ staff: [], floors: [aFloor({ departments: [] })] }), 'office'],
    ['the Future view shows', empty, 'future'],
    ['someone works on the floor', aSnapshot(), 'office'],
  ])('shows no card and nothing glows when %s', (_, snapshot, look) => {
    // Arrange
    localStorage.setItem(LOOK_KEY, look);

    // Act
    renderFloor(snapshot);

    // Assert
    expect({ card: card(), glowing: glowing(), description: railChat().hasAttribute('aria-description') }).toEqual({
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
    const dock = readDock(localStorage);
    const brainstorm = screen.getByRole('button', { name: 'The chat is open, on the right' });
    expect({
      open: dock.open,
      pane: dock.pane,
      focused:
        document.activeElement === screen.getByRole('textbox', { name: 'Ask about the floor, or think out loud…' }),
      disabled: brainstorm.hasAttribute('disabled'),
      ended: readEndedSuggestions(localStorage),
      card: card() !== null,
    }).toEqual({ open: true, pane: 'chat', focused: true, disabled: true, ended: ['floor-1'], card: true });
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
    expect({ ended, other: glowing(), card: card() !== null }).toEqual({ ended: false, other: true, card: true });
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
    act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot({ staff: [], floorChats: [aChat()] }) }));

    // Assert
    expect({ before, after: glowing(), ended: readEndedSuggestions(localStorage) }).toEqual({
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
    const chat = within(screen.getByRole('tablist', { name: 'Dock' })).getByRole('tab', { name: 'Chat' });
    const dock = readDock(localStorage);
    expect({
      open: dock.open,
      pane: dock.pane,
      description: chat.getAttribute('aria-description'),
      glows: chat.className.includes('suggest-pulse'),
      terminal: within(screen.getByRole('tablist', { name: 'Dock' }))
        .getByRole('tab', { name: 'Terminal' })
        .hasAttribute('aria-description'),
    }).toEqual({ open: true, pane: 'terminal', description: SUGGESTED, glows: true, terminal: false });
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
    const entry = within(screen.getByRole('region', { name: 'Dock' })).getByRole('button', { name: 'Chat' });
    const badged = { description: entry.getAttribute('aria-description'), badge: entry.textContent };
    await user.click(entry);

    // Assert
    expect({
      dotted,
      badged,
      ended: readEndedSuggestions(localStorage),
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
    expect(shown && within(shown).getByRole('heading').textContent).toBe('Ainda ninguém trabalha em orders-api');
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
