import type { ConnectorView, OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { fireEvent, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anAgentType, aSnapshot, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { type ConnectionDraft, draftOf, signInOf, signInsFor } from './ConnectionsTab';
import { LibraryPage } from './LibraryPage';

const TRACKER: ConnectorView = {
  id: 'c-1',
  name: 'Tracker',
  kind: 'openapi',
  address: 'https://tracker.example.com/openapi.json',
  signIn: { kind: 'bearer' },
  writes: 'off',
  agentTypeIds: ['qa'],
  operations: [
    { name: 'listIssues', description: 'Lists issues', write: false },
    { name: 'createIssue', description: '', write: true },
  ],
  lastUsedAt: '2026-12-12T10:00:00.000Z',
  createdAt: '2026-12-01T10:00:00.000Z',
  signedIn: true,
};

const NOTES: ConnectorView = {
  id: 'c-2',
  name: 'Notes',
  kind: 'mcpStdio',
  address: 'npx notes-server',
  signIn: { kind: 'env', variable: 'NOTES_TOKEN' },
  writes: 'ask',
  operations: [],
  problem: 'spawn npx ENOENT',
  createdAt: '2026-12-01T10:00:00.000Z',
  signedIn: false,
};

const OPEN: ConnectorView = {
  id: 'c-3',
  name: 'Docs',
  kind: 'mcpHttp',
  address: 'https://docs.example.com/mcp',
  signIn: { kind: 'none' },
  writes: 'off',
  operations: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  signedIn: false,
};

const DRAFT: ConnectionDraft = {
  name: 'X',
  kind: 'graphql',
  address: 'https://x.example.com/graphql',
  signIn: 'header',
  signInName: ' X-Key ',
  secret: '',
  writes: 'off',
  types: [],
};

function renderTab(
  connectors: ConnectorView[] = [TRACKER, NOTES, OPEN],
  client = new FakeOfficeClient(),
  overrides: Partial<OfficeSnapshot> = {},
) {
  return renderWithOffice(<LibraryPage />, {
    client,
    snapshot: aSnapshot({
      connectors,
      agentTypes: [anAgentType(), anAgentType({ id: 'qa', title: 'QA' })],
      ...overrides,
    }),
    route: '/library?tab=connections',
    path: '/library',
  });
}

const sent = (client: FakeOfficeClient) =>
  client.commands
    .filter((command) => command.name !== 'skills.folder')
    .map((command) => [command.name, command.input]);

describe('the connection helpers', () => {
  it('signs a server the office starts in through a variable, and the others through headers', () => {
    // Act
    const kinds = [signInsFor('mcpStdio'), signInsFor('openapi')];
    const signIns = [
      signInOf(DRAFT),
      signInOf({ ...DRAFT, signIn: 'env', signInName: ' TOKEN ' }),
      signInOf({ ...DRAFT, signIn: 'bearer' }),
    ];

    // Assert
    expect({ kinds, signIns }).toEqual({
      kinds: [
        ['none', 'env'],
        ['none', 'bearer', 'header'],
      ],
      signIns: [
        { kind: 'header', header: 'X-Key' },
        { kind: 'env', variable: 'TOKEN' },
        { kind: 'bearer' },
      ],
    });
  });

  it('drafts a connection the user edits, without its sign-in', () => {
    // Act
    const drafts = [
      draftOf(TRACKER),
      draftOf(NOTES).signInName,
      draftOf({ ...OPEN, signIn: { kind: 'header', header: 'X-Key' } }).signInName,
      draftOf(OPEN).types,
    ];

    // Assert
    expect(drafts).toEqual([
      {
        name: 'Tracker',
        kind: 'openapi',
        address: 'https://tracker.example.com/openapi.json',
        signIn: 'bearer',
        signInName: '',
        secret: '',
        writes: 'off',
        types: ['qa'],
      },
      'NOTES_TOKEN',
      'X-Key',
      [],
    ]);
  });
});

describe('ConnectionsTab', () => {
  it('lists each connection with its kind, sign-in, what it can do, its writes, who may use it and when it was used', async () => {
    // Arrange
    const { user } = renderTab();
    const [tracker, notes, docs] = screen
      .getAllByRole('listitem')
      .filter((item) => item.parentElement?.closest('li') === null);

    // Act
    await user.click(within(tracker!).getByText('1 that read, 1 that change something'));

    // Assert
    expect({
      tracker: [
        within(tracker!).getByText('REST API (OpenAPI)').textContent,
        within(tracker!).getByText('Signed in').textContent,
        within(tracker!).getByText('Lists issues').textContent,
        within(tracker!).getAllByText('Changes something').length,
        within(tracker!).getByText(/^Read only\. For QA\. Last used /) !== null,
      ],
      notes: [
        within(notes!).getByText('Not signed in').textContent,
        within(notes!).getByRole('status').textContent,
        within(notes!).getByText('Asks before each change. For every agent type. Not used yet')
          .textContent,
        within(notes!).queryByRole('button', { name: 'Sign Notes out' }),
      ],
      docs: [within(docs!).queryByText('Signed in'), within(docs!).queryByText('Not signed in')],
    }).toEqual({
      tracker: ['REST API (OpenAPI)', 'Signed in', 'Lists issues', 1, true],
      notes: [
        'Not signed in',
        'Could not look at what it can do: spawn npx ENOENT',
        'Asks before each change. For every agent type. Not used yet',
        null,
      ],
      docs: [null, null],
    });
  });

  it('shows the event sources of each connection once they load', async () => {
    // Act
    renderTab([TRACKER]);

    // Assert
    expect(
      await screen.findByRole('region', { name: 'Event sources of Tracker' }),
    ).toBeInTheDocument();
  });

  it('says how to start when there are none', () => {
    // Act
    renderTab([]);

    // Assert
    expect(screen.getByText(/^No connections yet\./).textContent).toContain(
      'without ever holding its token',
    );
  });

  it('adds a server the office starts, signed in through a variable, for the types ticked', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['connectors.add'] = Fail(
      new OfficeFailure({ name: 'InvalidConnectorFailure', message: 'Taken' }),
    );
    const { user } = renderTab([], client);
    await user.click(screen.getByRole('button', { name: 'Add connection' }));
    const form = screen.getByRole('form', { name: 'Add connection' });
    await user.type(within(form).getByRole('textbox', { name: 'Name' }), ' Notes ');
    await user.click(within(form).getByRole('radio', { name: 'Header' }));
    await user.selectOptions(within(form).getByRole('combobox', { name: 'Kind' }), 'mcpStdio');
    const reset = within(form).getByRole('radio', { name: 'None' }).getAttribute('aria-checked');
    await user.type(within(form).getByRole('textbox', { name: 'Command' }), 'npx notes-server');
    await user.click(within(form).getByRole('radio', { name: 'Variable' }));
    const blocked = within(form).getByRole('button', { name: 'Add' }).hasAttribute('disabled');
    await user.type(within(form).getByRole('textbox', { name: 'Variable name' }), 'NOTES_TOKEN');
    await user.type(within(form).getByLabelText('Token or key'), ' secret ');
    await user.click(within(form).getByRole('radio', { name: 'Ask before each change' }));
    await user.click(within(form).getByRole('checkbox', { name: 'QA' }));
    await user.click(within(form).getByRole('checkbox', { name: 'Software Engineer' }));
    await user.click(within(form).getByRole('checkbox', { name: 'Software Engineer' }));

    // Act
    await user.click(within(form).getByRole('button', { name: 'Add' }));
    const kept = screen.queryByRole('form', { name: 'Add connection' }) !== null;
    delete client.commandResults['connectors.add'];
    await user.click(within(form).getByRole('button', { name: 'Add' }));

    // Assert
    const added = {
      name: 'Notes',
      kind: 'mcpStdio',
      address: 'npx notes-server',
      signIn: { kind: 'env', variable: 'NOTES_TOKEN' },
      writes: 'ask',
      agentTypeIds: ['qa'],
      secret: 'secret',
    };
    expect({ reset, blocked, kept, sent: sent(client), form: screen.queryByRole('form') }).toEqual({
      reset: 'true',
      blocked: true,
      kept: true,
      sent: [
        ['connectors.add', added],
        ['connectors.add', added],
      ],
      form: null,
    });
  });

  it('adds an open API without a sign-in or types, keeping the sign-in when the kind allows it, and ignores what is not a choice', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderTab([], client);
    await user.click(screen.getByRole('button', { name: 'Add connection' }));
    const form = screen.getByRole('form', { name: 'Add connection' });
    await user.type(within(form).getByRole('textbox', { name: 'Name' }), 'Docs');
    await user.type(
      within(form).getByRole('textbox', { name: 'Address' }),
      'https://docs.example.com/openapi.json',
    );
    await user.click(within(form).getByRole('radio', { name: 'Bearer token' }));
    await user.selectOptions(within(form).getByRole('combobox', { name: 'Kind' }), 'openapi');
    fireEvent.change(within(form).getByRole('combobox', { name: 'Kind' }), {
      target: { value: 'ftp' },
    });
    await user.click(within(form).getByRole('radio', { name: 'None' }));
    await user.click(within(form).getByRole('radio', { name: 'None' }));
    await user.click(within(form).getByRole('radio', { name: 'Read only' }));

    // Act
    await user.click(within(form).getByRole('button', { name: 'Add' }));

    // Assert
    expect(sent(client)).toEqual([
      [
        'connectors.add',
        {
          name: 'Docs',
          kind: 'openapi',
          address: 'https://docs.example.com/openapi.json',
          signIn: { kind: 'none' },
          writes: 'off',
        },
      ],
    ]);
  });

  it('edits a connection, opening it to everyone and signing it in anew, or leaves it as it was', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderTab([TRACKER], client);
    await user.click(screen.getByRole('button', { name: 'Edit Tracker' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit Tracker' }));
    const form = screen.getByRole('form', { name: 'Edit Tracker' });
    await user.click(within(form).getByRole('checkbox', { name: 'QA' }));
    await user.type(within(form).getByLabelText('New token or key'), 'fresh');

    // Act
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect({ sent: sent(client), form: screen.queryByRole('form') }).toEqual({
      sent: [
        [
          'connectors.update',
          {
            connectorId: 'c-1',
            name: 'Tracker',
            kind: 'openapi',
            address: 'https://tracker.example.com/openapi.json',
            signIn: { kind: 'bearer' },
            writes: 'off',
            agentTypeIds: null,
          },
        ],
        ['connectors.signIn', { connectorId: 'c-1', secret: 'fresh' }],
      ],
      form: null,
    });
  });

  it('says a signed-in connection signs out once its address, kind or sign-in changes, and asks for the sign-in anew', async () => {
    // Arrange
    const { user } = renderTab([TRACKER, NOTES]);
    await user.click(screen.getByRole('button', { name: 'Edit Tracker' }));
    const form = screen.getByRole('form', { name: 'Edit Tracker' });
    const hint = () => within(form).queryByText(/signs this connection out/) !== null;
    const before = hint();
    await user.type(within(form).getByLabelText('Address'), 'x');

    // Act
    const moved = {
      hint: hint(),
      secret: within(form).queryByLabelText('Token or key') !== null,
    };
    await user.type(within(form).getByLabelText('Address'), '{Backspace}');
    const back = hint();
    await user.click(within(form).getByRole('radio', { name: 'Header' }));
    const header = hint();
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit Notes' }));
    const signedOut = screen.getByRole('form', { name: 'Edit Notes' });
    await user.type(within(signedOut).getByLabelText('Command'), 'x');

    // Assert
    expect({
      before,
      moved,
      back,
      header,
      notSignedIn: within(signedOut).queryByText(/signs this connection out/),
    }).toEqual({
      before: false,
      moved: { hint: true, secret: true },
      back: false,
      header: true,
      notSignedIn: null,
    });
  });

  it('keeps the edit open when the office refuses it, sending no sign-in, and keeps the types ticked', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['connectors.update'] = Fail(
      new OfficeFailure({ name: 'InvalidConnectorFailure', message: 'Taken' }),
    );
    const { user } = renderTab([TRACKER], client);
    await user.click(screen.getByRole('button', { name: 'Edit Tracker' }));
    const form = screen.getByRole('form', { name: 'Edit Tracker' });
    await user.type(within(form).getByLabelText('New token or key'), 'fresh');

    // Act
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect({ sent: sent(client), open: screen.queryByRole('form') !== null }).toEqual({
      sent: [['connectors.update', expect.objectContaining({ agentTypeIds: ['qa'] })]],
      open: true,
    });
  });

  it('looks again, signs out and removes a connection once confirmed', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderTab([TRACKER], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Look again at what Tracker can do' }));
    await user.click(screen.getByRole('button', { name: 'Sign Tracker out' }));
    await user.click(screen.getByRole('button', { name: 'Remove Tracker' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Remove Tracker' }));
    const asked = screen.getByText('Remove Tracker and its sign-in?').textContent;
    await user.click(screen.getByRole('button', { name: 'Remove' }));

    // Assert
    expect({ asked, sent: sent(client) }).toEqual({
      asked: 'Remove Tracker and its sign-in?',
      sent: [
        ['connectors.refresh', { connectorId: 'c-1' }],
        ['connectors.signIn', { connectorId: 'c-1', secret: null }],
        ['connectors.remove', { connectorId: 'c-1' }],
      ],
    });
  });

  it('says in the removal question that the event sources of the connection go with it, and how many', async () => {
    // Arrange
    const source = (id: string, connectorId: string) => ({
      id,
      connectorId,
      name: id,
      createdAt: '2026-12-01T10:00:00.000Z',
      today: { accepted: 0, refused: 0 },
    });
    const { user } = renderTab([TRACKER], new FakeOfficeClient(), {
      eventSources: [source('a', 'c-1'), source('b', 'c-1'), source('c', 'other')],
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove Tracker' }));

    // Assert
    expect(
      screen.getByText(
        'Remove Tracker and its sign-in? Its 2 event sources go too, and automations that start on them stop starting.',
      ),
    ).toBeInTheDocument();
  });

  it('uses the singular in the removal question when the connection has one event source', async () => {
    // Arrange
    const { user } = renderTab([TRACKER], new FakeOfficeClient(), {
      eventSources: [
        {
          id: 'a',
          connectorId: 'c-1',
          name: 'a',
          createdAt: '2026-12-01T10:00:00.000Z',
          today: { accepted: 0, refused: 0 },
        },
      ],
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove Tracker' }));

    // Assert
    expect(
      screen.getByText(
        'Remove Tracker and its sign-in? Its 1 event source goes too, and automations that start on it stop starting.',
      ),
    ).toBeInTheDocument();
  });

  describe('with an agent', () => {
    it('puts writing a connection with an agent first and highlighted, and adding one by hand after it', () => {
      // Act
      renderTab();

      // Assert
      const agent = screen.getByRole('button', { name: 'Write with an agent' });
      const manual = screen.getByRole('button', { name: 'Add connection' });
      expect({
        first: Boolean(agent.compareDocumentPosition(manual) & Node.DOCUMENT_POSITION_FOLLOWING),
        agent: agent.className.includes('bg-primary'),
        manual: manual.className.includes('bg-background'),
      }).toEqual({ first: true, agent: true, manual: true });
    });

    it('writes a new connection with an agent, and changes a card’s connection with one before its edit', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['workshops.start'] = Ok({});
      const { user } = renderTab([TRACKER], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Write with an agent' }));
      await screen.findByRole('dialog', { name: 'New connection with an agent' });
      await user.type(screen.getByLabelText('What should this connection reach?'), 'Issues{Enter}');
      await user.keyboard('{Escape}');
      const change = screen.getByRole('button', { name: 'Change Tracker with an agent' });
      const before = Boolean(
        change.compareDocumentPosition(screen.getByRole('button', { name: 'Edit Tracker' })) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      );
      await user.click(change);
      await screen.findByRole('dialog', { name: 'Change a connection with an agent' });
      await user.type(screen.getByLabelText('What should change?'), 'Writes ask{Enter}');

      // Assert
      expect({
        before,
        started: client.commands
          .filter((command) => command.name === 'workshops.start')
          .map((command) => command.input),
      }).toEqual({
        before: true,
        started: [
          { kind: 'connection', text: 'Issues', floorId: 'floor-1' },
          { kind: 'connection', text: 'Writes ask', floorId: 'floor-1', targetId: 'c-1' },
        ],
      });
    });

    it('lists the connections being written', () => {
      // Act
      renderTab([], new FakeOfficeClient(), {
        workshops: [
          { id: 'w-1', kind: 'connection', title: 'Issues', startedAt: NOW, working: false },
          { id: 'w-2', kind: 'skill', title: 'lint', startedAt: NOW, working: false },
        ],
      });

      // Assert
      const list = within(screen.getByRole('region', { name: 'Being written' }));
      expect(list.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['IssuesOpen']);
    });
  });

  it('switches between the library’s sections, leaving a form it was filling', async () => {
    // Arrange
    const { user } = renderTab([]);
    await user.click(screen.getByRole('button', { name: 'Add connection' }));

    // Act
    await user.click(screen.getByRole('radio', { name: 'Playbooks' }));
    const onPlaybooks = [
      screen.queryByRole('form'),
      screen.getByRole('button', { name: 'Add playbook' }).textContent,
    ];
    await user.click(screen.getByRole('radio', { name: 'Playbooks' }));
    await user.click(screen.getByRole('radio', { name: 'Connections' }));

    // Assert
    expect({
      onPlaybooks,
      back: screen.queryByRole('form'),
      add: screen.getByRole('button', { name: 'Add connection' }).textContent,
    }).toEqual({
      onPlaybooks: [null, 'Add playbook'],
      back: null,
      add: 'Add connection',
    });
  });
});
