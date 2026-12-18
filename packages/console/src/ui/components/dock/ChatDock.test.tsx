import type { FloorChatView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, anAgentEntry, aSnapshot } from '../../../../test/fixtures';
import { stubMicrophone } from '../../../../test/microphone';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { ChatDock } from './ChatDock';

function aChat(overrides: Partial<FloorChatView> = {}): FloorChatView {
  return {
    id: 'chat-1',
    floorId: 'floor-1',
    title: 'Caching ideas',
    startedAt: '2026-12-11T10:00:00.000Z',
    updatedAt: '2026-12-11T10:00:00.000Z',
    working: false,
    ...overrides,
  };
}

function renderChats(floorChats: FloorChatView[] = [], client = new FakeOfficeClient()) {
  client.transcripts = { 'chat-1': [anAgentEntry('e1', 'Use a cache')], 'chat-2': [] };
  return renderWithOffice(<ChatDock floor={aFloor()} />, {
    client,
    snapshot: aSnapshot({ floorChats }),
  });
}

/** What a message box holds. */
const typed = (box: HTMLElement) => (box instanceof HTMLTextAreaElement ? box.value : undefined);

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

const tabs = () =>
  within(screen.getByRole('tablist', { name: 'Floor chats' }))
    .getAllByRole('tab')
    .map((tab) => [tab.textContent, tab.getAttribute('aria-selected')]);

describe('ChatDock', () => {
  describe('dictation', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('puts the words heard where the cursor is', async () => {
      // Arrange
      stubMicrophone();
      const client = new FakeOfficeClient();
      client.commandResults['speech.transcribe'] = Ok({ text: 'and test it' });
      const { user } = renderChats([], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));
      await user.click(screen.getByRole('button', { name: 'Stop and transcribe' }));

      // Assert
      expect(await screen.findByDisplayValue('and test it')).toBe(
        screen.getByRole('textbox', { name: /Ask about the floor/ }),
      );
    });
  });
  it('invites a new chat when the floor has none, saying it changes nothing', () => {
    // Act
    renderChats([aChat({ floorId: 'floor-2' })]);

    // Assert
    expect({
      tabs: tabs(),
      intro: screen.getByText(/Ask about orders-api, its code and its work/).textContent,
      note: screen.getByText(/Read-only: it reads the floor and answers/).textContent,
    }).toEqual({
      tabs: [['New chat', 'true']],
      intro: expect.any(String),
      note: expect.any(String),
    });
  });

  it('starts a chat with its first message and shows it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['chats.start'] = Ok({ id: 'chat-1' });
    const { user } = renderChats([], client);

    // Act
    await user.type(
      screen.getByRole('textbox', { name: /Ask about the floor/ }),
      'Caching ideas?{Enter}',
    );
    act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot({ floorChats: [aChat()] }) }));

    // Assert
    expect({
      sent: sent(client),
      tabs: tabs(),
      said: (await screen.findByText('Use a cache')).textContent,
      box: typed(screen.getByRole('textbox', { name: /Ask about the floor/ })),
    }).toEqual({
      sent: [['chats.start', { floorId: 'floor-1', text: 'Caching ideas?' }]],
      tabs: [['Caching ideas', 'true']],
      said: 'Use a cache',
      box: '',
    });
  });

  it.each([
    ['fails', Fail(new OfficeFailure({ name: 'FloorNotFoundFailure', floorId: 'floor-1' }))],
    ['answers without a chat', Ok(null)],
  ])('keeps the message when starting %s', async (_, result) => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['chats.start'] = result;
    const { user } = renderChats([], client);
    const box = screen.getByRole('textbox', { name: /Ask about the floor/ });

    // Act
    await user.type(box, 'Hi{Enter}');

    // Assert
    expect({ box: typed(box), tabs: tabs() }).toEqual({
      box: 'Hi',
      tabs: [['New chat', 'true']],
    });
  });

  it('sends nothing for an empty message, and starts a new line with Shift+Enter', async () => {
    // Arrange
    const { user, client } = renderChats();
    const box = screen.getByRole('textbox', { name: /Ask about the floor/ });

    // Act
    await user.type(box, '{Enter}One{Shift>}{Enter}{/Shift}two');

    // Assert
    expect({ sent: sent(client), box: typed(box) }).toEqual({ sent: [], box: 'One\ntwo' });
  });

  it('lists the floor’s chats, shows the newest, and goes to another', async () => {
    // Arrange
    const { user, client } = renderChats([aChat(), aChat({ id: 'chat-2', title: 'Older' })]);

    // Act
    await user.click(screen.getByRole('tab', { name: 'Older' }));

    // Assert
    expect({ tabs: tabs(), read: client.transcriptRequests }).toEqual({
      tabs: [
        ['Caching ideas', 'false'],
        ['Older', 'true'],
      ],
      read: ['chat-1', 'chat-2'],
    });
  });

  it('sends another message to a chat', async () => {
    // Arrange
    const { user, client } = renderChats([aChat()]);

    // Act
    await user.type(
      screen.getByRole('textbox', { name: /Ask about the floor/ }),
      'And Redis?{Enter}',
    );

    // Assert
    expect(sent(client)).toEqual([['chats.send', { chatId: 'chat-1', text: 'And Redis?' }]]);
  });

  it('shows a chat answering, and stops the answer', async () => {
    // Arrange
    const { user, client } = renderChats([aChat({ working: true })]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Stop the answer' }));

    // Assert
    expect({
      sent: sent(client),
      thinking: screen.getByText('Thinking…').textContent,
      dot: screen.getByRole('img', { name: 'Answering' }).tagName,
      send: screen.queryByRole('button', { name: 'Send' }),
    }).toEqual({
      sent: [['chats.stop', { chatId: 'chat-1' }]],
      thinking: 'Thinking…',
      dot: 'SPAN',
      send: null,
    });
  });

  it('shows how full the chat’s context is, and says when the office compacts it', async () => {
    // Act
    renderChats([
      aChat({
        working: true,
        compacting: true,
        usage: { used: 160_000, size: 200_000 },
        compactions: [
          {
            at: '2026-12-11T09:00:00.000Z',
            reason: 'between-turns',
            before: 180_000,
            after: 40_000,
          },
        ],
      }),
    ]);

    // Assert
    expect({
      meter: (await screen.findByRole('progressbar', { name: 'Context in use' })).getAttribute(
        'aria-valuenow',
      ),
      compacting: screen.getByText('Compacting…'),
      thinking: screen.queryByText('Thinking…'),
    }).toEqual({ meter: '80', compacting: expect.anything(), thinking: null });
  });

  it('shows no meter for a chat whose agent reported no context', async () => {
    // Act
    renderChats([aChat()]);

    // Assert
    await screen.findByText('Use a cache');
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('sends a message at once while the chat answers', async () => {
    // Arrange
    const { user, client } = renderChats([aChat({ working: true })]);
    await user.type(screen.getByRole('textbox', { name: /Ask about the floor/ }), 'Shorter');

    // Act
    await user.click(screen.getByRole('button', { name: 'Send now' }));

    // Assert
    expect(sent(client)).toEqual([['chats.send', { chatId: 'chat-1', text: 'Shorter' }]]);
  });

  it('opens a new chat beside the others', async () => {
    // Arrange
    const { user } = renderChats([aChat()]);

    // Act
    await user.click(screen.getByRole('button', { name: 'New chat' }));

    // Assert
    expect(tabs()).toEqual([
      ['New chat', 'true'],
      ['Caching ideas', 'false'],
    ]);
  });

  it('deletes a chat once you say so, showing the next', async () => {
    // Arrange
    const { user, client } = renderChats([aChat(), aChat({ id: 'chat-2', title: 'Older' })]);
    await user.click(screen.getByRole('button', { name: 'Delete the chat Caching ideas' }));
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    await user.click(screen.getByRole('button', { name: 'Delete the chat Caching ideas' }));
    const asked = screen.getByRole('alertdialog').getAttribute('aria-label');

    // Act
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    act(() =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({ floorChats: [aChat({ id: 'chat-2', title: 'Older' })] }),
      }),
    );

    await settle();

    // Assert
    expect({
      asked,
      sent: sent(client),
      tabs: tabs(),
      dialog: screen.queryByRole('alertdialog'),
    }).toEqual({
      asked: 'Delete “Caching ideas” and what was said in it?',
      sent: [['chats.delete', { chatId: 'chat-1' }]],
      tabs: [['Older', 'true']],
      dialog: null,
    });
  });

  it('keeps showing the chat it shows when another is deleted, or the delete fails', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderChats([aChat(), aChat({ id: 'chat-2', title: 'Older' })], client);
    await user.click(screen.getByRole('tab', { name: 'Older' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Delete the chat Caching ideas' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    client.commandResults['chats.delete'] = Fail(new OfficeFailure({ name: 'StorageFailure' }));
    await user.click(screen.getByRole('button', { name: 'Delete the chat Older' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    // Assert
    expect(tabs()).toEqual([
      ['Caching ideas', 'false'],
      ['Older', 'true'],
    ]);
  });
});
