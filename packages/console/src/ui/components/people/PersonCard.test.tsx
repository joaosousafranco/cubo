import type { FloorChatView, OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import {
  aFloor,
  anAgentEntry,
  anAgentType,
  aPerson,
  aSnapshot,
  aTask,
  NOW,
} from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { PersonAsk, PersonCard, PersonMiniCard } from './PersonCard';

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const CHAT: FloorChatView = {
  id: 'chat-1',
  floorId: 'floor-1',
  title: 'Why VAT',
  staffId: 'staff-1',
  startedAt: NOW,
  updatedAt: NOW,
  working: false,
};

const PLAN = [
  { content: 'Read the code', status: 'completed', priority: 'medium' },
  { content: 'Write the fix', status: 'in_progress', priority: 'medium' },
] as const;

function renderAsk(snapshot: OfficeSnapshot, client = new FakeOfficeClient()) {
  return renderWithOffice(<PersonAsk person={snapshot.staff[0]!} />, { snapshot, client });
}

function renderCard(snapshot: OfficeSnapshot, client = new FakeOfficeClient()) {
  const person = snapshot.staff[0]!;
  return renderWithOffice(<PersonCard person={person} />, { snapshot, client });
}

describe('PersonCard', () => {
  it('marks the floor’s lead, on the card and on hover', () => {
    // Arrange
    const snapshot = aSnapshot({ floors: [aFloor({ lead: { staffId: 'staff-1', since: NOW } })] });

    // Act
    renderCard(snapshot);
    renderWithOffice(<PersonMiniCard person={snapshot.staff[0]!} />, { snapshot });

    // Assert
    expect({
      header: within(screen.getByRole('article', { name: 'Ada' })).getAllByText('Floor director')
        .length,
      everywhere: screen.getAllByText('Floor director').length,
    }).toEqual({ header: 2, everywhere: 3 });
  });

  it('lists the messages waiting in their task’s queue above the box to write in', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [aTask({ status: 'working', queuedMessages: ['and the docs'] })],
    });

    // Act
    renderCard(snapshot);

    // Assert
    const card = within(screen.getByRole('article', { name: 'Ada' }));
    const list = card.getByRole('list', { name: 'Queued messages' });
    expect(
      list.compareDocumentPosition(card.getByRole('textbox')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('shows how full the context of their work is, even before the office compacted it', () => {
    // Arrange
    const snapshot = aSnapshot({ tasks: [aTask({ usage: { used: 197_700, size: 1_000_000 } })] });

    // Act
    renderCard(snapshot);

    // Assert
    const card = within(screen.getByRole('article', { name: 'Ada' }));
    expect({
      bar: card.getByRole('progressbar', { name: 'Context' }).getAttribute('aria-valuenow'),
      size: card.getByText('197.7K / 1M context').textContent,
      compacted: card.getByText('Not compacted yet').textContent,
    }).toEqual({ bar: '20', size: '197.7K / 1M context', compacted: 'Not compacted yet' });
  });

  it('shows the flow of the work their task is part of right after it, collapsed', () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Grace' })],
      tasks: [
        aTask({ id: 'lead', staffId: 'staff-2', title: 'RTS game', status: 'idle' }),
        aTask({ id: 'part', title: 'Game logic', parentTaskId: 'lead' }),
      ],
    });

    // Act
    renderCard(snapshot);

    // Assert
    const flow = screen.getByRole('group', { name: 'Flow' });
    expect({
      afterLineage: screen.getByRole('navigation', { name: 'Part of' }).nextElementSibling,
      open: flow.hasAttribute('open'),
    }).toEqual({ afterLineage: flow, open: false });
  });

  it('shows who they are and what they are on, and opens and pauses it', async () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [aPerson({ modelId: 'tier:pro', effort: 'high' })],
      tasks: [aTask({ plan: PLAN, createdAt: minutesAgo(5) })],
    });
    const { user, client } = renderCard(snapshot);
    const current = screen.getByRole('region', { name: 'On now' });

    // Act
    await user.click(within(current).getByRole('button', { name: 'Pause' }));
    await user.click(within(current).getByRole('button', { name: 'Open task' }));

    // Assert
    expect({
      role: screen.getByText('Software Engineer · Engineering'),
      model: screen.getByText(/^Model: /),
      effort: screen.getByText('Effort: high'),
      step: within(current).getByText('Step: Write the fix · for 5 minutes'),
      commands: client.commands,
      url: locationSpy.current,
    }).toEqual({
      role: expect.anything(),
      model: expect.anything(),
      effort: expect.anything(),
      step: expect.anything(),
      commands: [{ name: 'tasks.stop', input: { taskId: 'task-1' } }],
      url: '/floors/floor-1/tasks/task-1',
    });
  });

  it('lets the whole card scroll to its end instead of trapping touch scrolling in a nested conversation box', () => {
    // Arrange
    renderCard(aSnapshot({ tasks: [aTask()] }));
    const latest = screen.getByRole('region', { name: 'Latest' });

    // Act
    const nested = [...latest.querySelectorAll('*')].filter((element) =>
      /(^|\s)overflow-(y-)?(auto|scroll)(\s|$)/.test(element.getAttribute('class') ?? ''),
    );

    // Assert
    expect(nested).toEqual([]);
  });

  it('brings the newest entry of the conversation into view in the card', async () => {
    // Arrange
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const client = new FakeOfficeClient();
    client.transcripts['task-1'] = [anAgentEntry('entry-1', 'Rounding the totals now.')];

    // Act
    renderCard(aSnapshot({ tasks: [aTask()] }), client);
    await screen.findByText('Rounding the totals now.');

    // Assert
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest' });
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('opens the whole conversation of the task from its latest entries', async () => {
    // Arrange
    const { user } = renderCard(aSnapshot({ tasks: [aTask()] }));
    const latest = screen.getByRole('region', { name: 'Latest' });

    // Act
    await user.click(within(latest).getByRole('button', { name: 'Whole conversation' }));

    // Assert
    expect(locationSpy.current).toBe('/floors/floor-1/tasks/task-1');
  });

  it.each(['stopped', 'failed'] as const)('restarts a %s task from where it is', async (status) => {
    // Arrange
    const { user, client } = renderCard(aSnapshot({ tasks: [aTask({ status })] }));

    // Act
    await user.click(
      within(screen.getByRole('region', { name: 'On now' })).getByRole('button', {
        name: 'Restart',
      }),
    );

    // Assert
    expect(client.commands).toEqual([{ name: 'tasks.restart', input: { taskId: 'task-1' } }]);
  });

  it('talks to the task they are on: a message goes to their work, or steers it while they work', async () => {
    // Arrange
    const { user, client } = renderCard(aSnapshot({ tasks: [aTask()] }));
    const box = screen.getByRole('textbox', { name: /Ada/ });

    // Act
    await user.type(box, 'Also round the totals{Enter}');
    await user.type(box, 'Use cents instead');
    await user.click(screen.getByRole('button', { name: 'Steer' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'tasks.send', input: { taskId: 'task-1', text: 'Also round the totals' } },
      { name: 'tasks.steer', input: { taskId: 'task-1', text: 'Use cents instead' } },
    ]);
  });

  it('gives someone without a task work by writing to them, which starts as a task of theirs', async () => {
    // Arrange
    const { user, client } = renderCard(aSnapshot());
    const box = screen.getByRole('textbox', { name: 'Give Ada something to do…' });

    // Act
    await user.type(box, '   {Enter}');
    await user.type(box, 'Add a VAT report{Enter}');

    // Assert
    expect({
      started: client.commands.map(({ name, input }) => [name, input]),
      box: (box as HTMLTextAreaElement).value,
      hint:
        screen.getByText('Ada starts on it as a new task, and can change things.') instanceof
        HTMLElement,
    }).toEqual({
      started: [
        [
          'tasks.create',
          expect.objectContaining({
            floorId: 'floor-1',
            prompt: 'Add a VAT report',
            target: { kind: 'person', staffId: 'staff-1' },
          }),
        ],
      ],
      box: '',
      hint: true,
    });
  });

  it('starts work from the button too, and keeps a line break with Shift+Enter', async () => {
    // Arrange
    const { user, client } = renderCard(aSnapshot());
    const box = screen.getByRole('textbox', { name: 'Give Ada something to do…' });

    // Act
    await user.type(box, 'One{Shift>}{Enter}{/Shift}two');
    await user.click(screen.getByRole('button', { name: 'Start it' }));

    // Assert
    expect(client.commands.at(-1)?.input).toEqual(expect.objectContaining({ prompt: 'One\ntwo' }));
  });

  it.each([
    [2 * 60, 'for 2 hours'],
    [3 * 24 * 60, 'for 3 days'],
  ])('says how long a task waiting on you has been going: %d minutes', (minutes, said) => {
    // Act
    renderCard(aSnapshot({ tasks: [aTask({ status: 'idle', createdAt: minutesAgo(minutes) })] }));

    // Assert
    expect({
      line: screen.getByText(`No plan shared yet · ${said}`),
      steer: screen.queryByRole('button', { name: 'Steer' }),
      pause: screen.queryByRole('button', { name: 'Pause' }),
    }).toEqual({ line: expect.anything(), steer: null, pause: null });
  });

  it('offers a free person a task, and opens their profile to edit', async () => {
    // Arrange
    const { user } = renderCard(aSnapshot());

    // Act
    await user.click(screen.getByRole('button', { name: 'Give a task' }));
    const giving = await screen.findByRole('dialog', { name: 'Give Ada a task' });
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Edit profile and look' }));

    // Assert
    expect({ giving, editing: await screen.findByRole('dialog', { name: 'Edit Ada' }) }).toEqual({
      giving: expect.anything(),
      editing: expect.anything(),
    });
  });

  it.each([
    ['starting', ['Pause']],
    ['working', ['Pause']],
    ['waiting', ['Pause']],
    ['queued', ['Close task']],
    ['idle', ['Close task']],
    ['stopped', ['Restart', 'Close task']],
    ['failed', ['Restart', 'Close task']],
  ] as const)('offers what their %s task can do', (status, actions) => {
    // Act
    renderCard(aSnapshot({ tasks: [aTask({ status })] }));

    // Assert
    const current = within(screen.getByRole('region', { name: 'On now' }));
    const offered = ['Pause', 'Restart', 'Close task'].filter((name) =>
      current.queryByRole('button', { name }),
    );
    expect(offered).toEqual(actions);
  });

  it.each([
    ['working', []],
    ['idle', []],
    ['stopped', ['Restart']],
  ] as const)(
    'offers the floor director’s %s desk no pause or close, only a restart',
    (status, actions) => {
      // Act
      renderCard(aSnapshot({ tasks: [aTask({ status, desk: true })] }));

      // Assert
      const current = within(screen.getByRole('region', { name: 'On now' }));
      const offered = ['Pause', 'Restart', 'Close task'].filter((name) =>
        current.queryByRole('button', { name }),
      );
      expect(offered).toEqual(actions);
    },
  );

  it('writes to the floor director, without a desk open, as a message to them', async () => {
    // Arrange
    const snapshot = aSnapshot({ floors: [aFloor({ lead: { staffId: 'staff-1', since: NOW } })] });
    const { user, client } = renderCard(snapshot);
    const box = screen.getByRole('textbox', { name: 'Message the floor director' });

    // Act
    await user.type(box, 'Add a VAT report{Enter}');
    await user.click(screen.getByRole('button', { name: 'Message the floor director' }));

    // Assert
    expect({
      sent: client.commands
        .filter(({ name }) => name === 'tasks.create')
        .map(({ name, input }) => [name, input]),
      hint: screen.queryByText('Ada starts on it as a new task, and can change things.'),
      giving: await screen.findByRole('dialog', { name: 'Message Ada, the floor director' }),
    }).toEqual({
      sent: [
        [
          'tasks.create',
          expect.objectContaining({
            prompt: 'Add a VAT report',
            target: { kind: 'person', staffId: 'staff-1' },
          }),
        ],
      ],
      hint: null,
      giving: expect.anything(),
    });
  });

  it('closes the task they are on without opening it', async () => {
    // Arrange
    const { user, client } = renderCard(aSnapshot({ tasks: [aTask({ status: 'idle' })] }));

    // Act
    await user.click(
      within(screen.getByRole('region', { name: 'On now' })).getByRole('button', {
        name: 'Close task',
      }),
    );

    // Assert
    expect({ commands: client.commands, url: locationSpy.current }).toEqual({
      commands: [{ name: 'tasks.close', input: { taskId: 'task-1' } }],
      url: '/',
    });
  });

  it('asks before closing the task of someone hired for it alone, then closes it', async () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [aTask({ status: 'idle' })],
      agentTypes: [anAgentType({ temporary: true })],
    });
    const { user, client } = renderCard(snapshot);

    // Act
    await user.click(
      within(screen.getByRole('region', { name: 'On now' })).getByRole('button', {
        name: 'Close task',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Close “Fix the VAT rounding”?' });
    const asked = { sent: client.commands.length, said: dialog.textContent };
    await user.click(screen.getByRole('button', { name: 'Close the task' }));

    // Assert
    expect({ asked, sent: client.commands }).toEqual({
      asked: {
        sent: 0,
        said: expect.stringContaining('Ada was hired for this task alone and leaves with it'),
      },
      sent: [{ name: 'tasks.close', input: { taskId: 'task-1' } }],
    });
  });

  it('sends one close for a double-click, with the button off until the office answers', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.heldCommands.add('tasks.close');
    const { user } = renderCard(aSnapshot({ tasks: [aTask({ status: 'idle' })] }), client);
    const button = within(screen.getByRole('region', { name: 'On now' })).getByRole('button', {
      name: 'Close task',
    });

    // Act
    await user.dblClick(button);

    // Assert
    expect({ sent: client.commands, disabled: button.hasAttribute('disabled') }).toEqual({
      sent: [{ name: 'tasks.close', input: { taskId: 'task-1' } }],
      disabled: true,
    });
  });

  it('keeps a state of more than one word whole beside each task’s title, in Portuguese too', async () => {
    // Arrange
    await act(() => i18n.changeLanguage('pt-PT'));
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'task-1', status: 'working' }),
        aTask({ id: 'task-2', title: 'Write the docs', status: 'stopped' }),
      ],
    });

    // Act
    renderCard(snapshot);

    // Assert
    const badges = within(screen.getByRole('navigation', { name: 'Tarefas' }))
      .getAllByRole('button')
      .map((tab) => tab.querySelector('[data-state]'));
    expect(
      badges.map((badge) => [badge?.textContent, badge?.classList.contains('shrink-0')]),
    ).toEqual([
      ['A trabalhar', true],
      ['Parado', true],
    ]);
    await act(() => i18n.changeLanguage('en'));
  });

  it('closes the task picked among their open tasks', async () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'task-1', status: 'working' }),
        aTask({ id: 'task-2', title: 'Write the docs', status: 'idle' }),
      ],
    });
    const { user, client } = renderCard(snapshot);

    // Act
    await user.click(
      within(screen.getByRole('navigation', { name: 'Tasks' })).getByRole('button', {
        name: /Write the docs/,
      }),
    );
    await user.click(
      within(screen.getByRole('region', { name: 'On now' })).getByRole('button', {
        name: 'Close task',
      }),
    );

    // Assert
    expect(client.commands).toEqual([{ name: 'tasks.close', input: { taskId: 'task-2' } }]);
  });

  it('shows their tokens today and how their last tasks ended', () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [aPerson({ tokensToday: 340_000 })],
      tasks: [
        aTask({
          id: 'a',
          title: 'Shipped',
          status: 'closed',
          outcome: 'delivered',
          closedAt: '2026-12-11T12:00:00.000Z',
        }),
        aTask({
          id: 'b',
          title: 'Broke',
          status: 'closed',
          failure: { reason: 'turn', message: 'x' },
          closedAt: '2026-12-11T11:00:00.000Z',
        }),
        aTask({ id: 'c', title: 'Closed', status: 'closed', closedAt: '2026-12-11T10:00:00.000Z' }),
      ],
    });

    // Act
    renderCard(snapshot);

    // Assert
    expect({
      tokens: screen.getByText('Tokens today').nextSibling?.textContent,
      recent: within(screen.getByRole('region', { name: 'Recent tasks' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    }).toEqual({ tokens: '340K', recent: ['ShippedDelivered', 'BrokeFailed', 'ClosedClosed'] });
  });

  it('says when someone has finished nothing yet', () => {
    // Act
    renderCard(aSnapshot());

    // Assert
    expect({
      tokens: screen.getByText('Tokens today').nextSibling?.textContent,
      none: screen.getByText('No finished tasks yet.'),
    }).toEqual({ tokens: '0', none: expect.anything() });
  });
});

describe('PersonAsk', () => {
  it('starts a chat with the person from the first question', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['chats.start'] = Ok({ id: 'chat-9' });
    const { user } = renderAsk(aSnapshot(), client);
    const hint = screen.getByText('Questions start no task and change nothing.');

    // Act
    await user.type(
      screen.getByRole('textbox', { name: 'Ask Ada anything…' }),
      'Why is VAT off?{Enter}',
    );

    // Assert
    expect({
      hint,
      command: client.commands.at(-1),
      box: screen.getByRole('textbox', { name: 'Ask Ada anything…' }),
    }).toEqual({
      hint: expect.anything(),
      command: {
        name: 'chats.start',
        input: { floorId: 'floor-1', text: 'Why is VAT off?', staffId: 'staff-1' },
      },
      box: expect.objectContaining({ value: '' }),
    });
  });

  it.each([
    ['refused', Fail(new OfficeFailure({ name: 'NoHarness' }))],
    ['answered strangely', Ok({ nope: true })],
  ])('keeps the question when the chat is %s', async (_, result) => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['chats.start'] = result;
    const { user } = renderAsk(aSnapshot(), client);

    // Act
    await user.type(screen.getByRole('textbox', { name: 'Ask Ada anything…' }), 'Hi{Enter}');

    // Assert
    expect(screen.getByRole('textbox', { name: 'Ask Ada anything…' })).toHaveValue('Hi');
  });

  it('carries on the last chat, showing only what each side said, and makes it a task', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.transcripts['chat-1'] = [
      { kind: 'user', id: '1', text: 'Why is VAT off?', at: NOW },
      {
        kind: 'tool',
        id: '2',
        title: 'Read vat.ts',
        toolKind: 'read',
        status: 'completed',
        diffs: [],
        locations: [],
        at: NOW,
      },
      { kind: 'agent', id: '3', text: 'Rounding happens twice.', at: NOW },
    ];
    const { user } = renderAsk(aSnapshot({ floorChats: [CHAT] }), client);
    await screen.findByText('Rounding happens twice.');

    // Act
    await user.type(screen.getByRole('textbox', { name: 'Ask Ada anything…' }), 'Where?{Enter}');
    await user.click(screen.getByRole('button', { name: 'Make it a task' }));

    // Assert
    expect({
      tool: screen.queryByText('Read vat.ts'),
      sent: client.commands.find((command) => command.name === 'chats.send'),
      prompt: await screen.findByRole('textbox', { name: 'What should be done?' }),
    }).toEqual({
      tool: null,
      sent: { name: 'chats.send', input: { chatId: 'chat-1', text: 'Where?' } },
      prompt: expect.objectContaining({
        value: 'You: Why is VAT off?\n\nAda: Rounding happens twice.',
      }),
    });
  });

  it('writes the chat to the floor director at their desk instead of making a new task of it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.transcripts['chat-1'] = [
      { kind: 'user', id: '1', text: 'Who takes the VAT bug?', at: NOW },
      { kind: 'agent', id: '2', text: 'I will pass it to a lead.', at: NOW },
    ];
    const { user } = renderAsk(
      aSnapshot({
        floors: [aFloor({ lead: { staffId: 'staff-1', since: NOW } })],
        floorChats: [CHAT],
      }),
      client,
    );
    await screen.findByText('I will pass it to a lead.');

    // Act
    await user.click(screen.getByRole('button', { name: 'Make it a task' }));

    // Assert
    expect({
      dialog: (await screen.findByRole('dialog', { name: 'Message Ada, the floor director' }))
        .isConnected,
      message: screen.getByRole('textbox', { name: 'Message' }),
    }).toEqual({
      dialog: true,
      message: expect.objectContaining({
        value: 'You: Who takes the VAT bug?\n\nAda: I will pass it to a lead.',
      }),
    });
  });

  it('keeps a message the chat refused, and makes a task of a chat it could not read', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['chats.send'] = Fail(new OfficeFailure({ name: 'ChatBusy' }));
    const { user } = renderAsk(aSnapshot({ floorChats: [CHAT] }), client);

    // Act
    await user.type(screen.getByRole('textbox', { name: 'Ask Ada anything…' }), 'Again{Enter}');
    const kept = screen.getByRole('textbox', { name: 'Ask Ada anything…' });
    await user.click(screen.getByRole('button', { name: 'Make it a task' }));

    // Assert
    expect({
      kept,
      prompt: await screen.findByRole('textbox', { name: 'What should be done?' }),
    }).toEqual({
      kept: expect.objectContaining({ value: 'Again' }),
      prompt: expect.objectContaining({ value: '' }),
    });
  });

  it('stops an answer on its way, and starts a new question', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['chats.start'] = Ok({ id: 'chat-1' });
    const { user } = renderAsk(aSnapshot({ floorChats: [{ ...CHAT, working: true }] }), client);
    const thinking = screen.getByText('Thinking…');
    const makeTask = screen.queryByRole('button', { name: 'Make it a task' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Stop the answer' }));
    await user.click(screen.getByRole('button', { name: 'New question' }));
    const hint = screen.getByText('Questions start no task and change nothing.');
    await user.type(screen.getByRole('textbox', { name: 'Ask Ada anything…' }), 'Other{Enter}');

    // Assert
    expect({ thinking, makeTask, hint, commands: client.commands }).toEqual({
      thinking: expect.anything(),
      makeTask: null,
      hint: expect.anything(),
      commands: [
        { name: 'chats.stop', input: { chatId: 'chat-1' } },
        { name: 'chats.start', input: { floorId: 'floor-1', text: 'Other', staffId: 'staff-1' } },
      ],
    });
  });
});

describe('PersonMiniCard', () => {
  it.each([
    [{ cancelledAt: minutesAgo(1) }, 'Stopped', 'Cancelled'],
    [{}, 'Stopped', 'Done'],
  ])('says a person whose task stopped %j is %s, never %s', (fields, said, notSaid) => {
    // Arrange
    const snapshot = aSnapshot({ tasks: [aTask({ status: 'stopped', ...fields })] });

    // Act
    renderWithOffice(<PersonMiniCard person={snapshot.staff[0]!} />, { snapshot });

    // Assert
    expect({ said: screen.getByText(said), notSaid: screen.queryByText(notSaid) }).toEqual({
      said: expect.anything(),
      notSaid: null,
    });
  });

  it('shows who they are, what they are on and their tokens today', () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [aPerson({ tokensToday: 1200 })],
      tasks: [aTask({ plan: PLAN })],
    });

    // Act
    renderWithOffice(<PersonMiniCard person={snapshot.staff[0]!} />, { snapshot });

    // Assert
    expect({
      task: screen.getByText('Fix the VAT rounding'),
      step: screen.getByText('Step: Write the fix'),
      tokens: screen.getByText('1.2K tokens today'),
    }).toEqual({ task: expect.anything(), step: expect.anything(), tokens: expect.anything() });
  });

  it('shows how full the context of their work is, how often the office compacted it and the cache share', () => {
    // Arrange
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const compactions = [
      { at: ago(90), reason: 'between-turns', before: 300_000, after: 100_000 },
      { at: ago(40), reason: 'mid-turn', before: 210_000 },
      { at: ago(12), reason: 'mid-turn', before: 220_000, after: 110_000 },
    ] as const;
    const task = aTask({
      usage: { used: 352_000, size: 1_000_000 },
      compactions,
      cache: { read: 90, input: 100 },
    });
    const snapshot = aSnapshot({ tasks: [task] });

    // Act
    renderWithOffice(<PersonMiniCard person={snapshot.staff[0]!} />, { snapshot });

    // Assert
    expect({
      size: screen.getByText('352K / 1M context'),
      compacted: screen.getByText('Compacted 3 times · last 12 minutes ago · freed 310K'),
      cache: screen.getByText('90% from the cache'),
      bar: screen.getByRole('progressbar', { name: 'Context' }).getAttribute('aria-valuenow'),
    }).toEqual({
      size: expect.anything(),
      compacted: expect.anything(),
      cache: expect.anything(),
      bar: '35',
    });
  });

  it('says the office has not compacted their context yet when it never did', () => {
    // Arrange
    const snapshot = aSnapshot({ tasks: [aTask({ usage: { used: 197_700, size: 1_000_000 } })] });

    // Act
    renderWithOffice(<PersonMiniCard person={snapshot.staff[0]!} />, { snapshot });

    // Assert
    expect(screen.getByText('Not compacted yet').textContent).toBe('Not compacted yet');
  });

  it('says when someone is here for one task', () => {
    // Arrange
    const snapshot = aSnapshot({ agentTypes: [anAgentType({ temporary: true })] });

    // Act
    renderWithOffice(<PersonMiniCard person={snapshot.staff[0]!} />, { snapshot });

    // Assert
    expect(screen.getByText(/here for one task/).textContent).toBe(
      'Software Engineer · Engineering (here for one task)',
    );
  });

  it('leaves out the task and tokens of someone free', () => {
    // Arrange
    const snapshot = aSnapshot({ agentTypes: [] });

    // Act
    const { container } = renderWithOffice(<PersonMiniCard person={snapshot.staff[0]!} />, {
      snapshot,
    });

    // Assert
    expect(container.textContent).toBe('AdaNo tasksoftware-engineer · Engineering');
  });
});
