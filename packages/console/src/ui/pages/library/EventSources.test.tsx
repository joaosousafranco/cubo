import type { ConnectorView } from '@cubo/contract/contract/OfficeSnapshot';
import type { EventSourceView } from '@cubo/contract/kernel/EventSources';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { LibraryPage } from './LibraryPage';

const TRACKER: ConnectorView = {
  id: 'c-1',
  name: 'Tracker',
  kind: 'openapi',
  address: 'https://tracker.example.com/openapi.json',
  signIn: { kind: 'none' },
  writes: 'off',
  operations: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  signedIn: false,
};

const DEPLOYS: EventSourceView = {
  id: 'abc123abc123abc123abc123',
  connectorId: 'c-1',
  name: 'Deploys',
  createdAt: '2026-12-01T10:00:00.000Z',
  lastEventAt: '2026-12-12T10:00:00.000Z',
  today: { accepted: 3, refused: 1 },
};

const FLOODED: EventSourceView = {
  id: 'def456def456def456def456',
  connectorId: 'c-1',
  name: 'Alerts',
  createdAt: '2026-12-01T10:00:00.000Z',
  pausedAt: '2026-12-12T10:00:00.000Z',
  today: { accepted: 0, refused: 0 },
};

const SECRET = 'evs_0123456789abcdef';

/** The event sources are loaded on demand: waits until they are on screen. */
const panelLoaded = () =>
  screen.findByRole('region', { name: i18n.t('connections.events.list', { name: 'Tracker' }) });

async function renderTab(sources: EventSourceView[], client = new FakeOfficeClient()) {
  const rendered = renderWithOffice(<LibraryPage />, {
    client,
    snapshot: aSnapshot({ connectors: [TRACKER], eventSources: sources }),
    route: '/library?tab=connections',
    path: '/library',
  });
  await panelLoaded();
  return rendered;
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

describe('the event sources of a connection', () => {
  it('lists each source with its address and when it last heard, and says when a flood paused one', async () => {
    // Act
    await renderTab([DEPLOYS, FLOODED]);

    // Assert
    const panel = screen.getByRole('region', { name: 'Event sources of Tracker' });
    expect([
      within(panel).getAllByRole('listitem').length,
      within(panel).getByText(/^Last event /) !== null,
      within(panel).getByText('No event yet').textContent,
      within(panel).getByText('Paused').textContent,
      within(panel).getByText(/\/events\/abc123abc123abc123abc123$/).textContent,
    ]).toEqual([
      2,
      true,
      'No event yet',
      'Paused',
      'http://127.0.0.1:3000/events/abc123abc123abc123abc123',
    ]);
  });

  it('says there are none, until one is added', async () => {
    // Act
    await renderTab([]);

    // Assert
    expect(screen.getByText('No event sources yet.')).toBeInTheDocument();
  });

  it('makes a source, shows its secret once with examples that never hold it, and lets go of it when done', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['eventSources.create'] = Ok({ id: DEPLOYS.id, secret: SECRET });
    const { user } = await renderTab([], client);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

    // Act
    await user.click(screen.getByRole('button', { name: 'Add an event source' }));
    const form = screen.getByRole('form', { name: 'New event source' });
    const blocked = within(form).getByRole('button', { name: 'Create' }).hasAttribute('disabled');
    await user.type(within(form).getByRole('textbox', { name: 'Name' }), ' Deploys ');
    await user.click(within(form).getByRole('button', { name: 'Create' }));
    const secret = screen.getByRole('region', { name: 'Secret for Deploys' });
    const examples = within(secret)
      .getAllByText(/CUBO_EVENT_SECRET/)
      .map((example) => example.textContent);
    await user.click(within(secret).getByRole('button', { name: 'Copy' }));
    const copied = within(secret).getByRole('button', { name: 'Copied' }) !== null;
    await user.click(within(secret).getByRole('button', { name: 'Done' }));

    // Assert
    expect({
      blocked,
      sent: sent(client),
      secretShown: within(secret).getByText(SECRET) !== null,
      examplesHoldSecret: examples.some((example) => example?.includes(SECRET)),
      examples: examples.length,
      copied,
      writeText: writeText.mock.calls,
      gone: screen.queryByRole('region', { name: 'Secret for Deploys' }),
      secretAfter: screen.queryByText(SECRET),
    }).toEqual({
      blocked: true,
      sent: [['eventSources.create', { connectorId: 'c-1', name: 'Deploys' }]],
      secretShown: true,
      examplesHoldSecret: false,
      examples: 2,
      copied: true,
      writeText: [[SECRET]],
      gone: null,
      secretAfter: null,
    });
  });

  it('keeps the form when the office refuses a source, and shows no secret', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['eventSources.create'] = Fail(
      new OfficeFailure({ name: 'InvalidEventSourceFailure', message: 'Taken' }),
    );
    const { user } = await renderTab([], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Add an event source' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Deploys');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect([
      screen.queryByRole('form', { name: 'New event source' }) !== null,
      screen.queryByRole('region', { name: /^Secret for/ }),
    ]).toEqual([true, null]);
  });

  it('leaves the form without making a source', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = await renderTab([], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Add an event source' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    expect([screen.queryByRole('form', { name: 'New event source' }), sent(client)]).toEqual([
      null,
      [],
    ]);
  });

  it('makes a new secret only after the user confirms, and shows it once', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['eventSources.newSecret'] = Ok({ id: DEPLOYS.id, secret: SECRET });
    const { user } = await renderTab([DEPLOYS], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'New secret for Deploys' }));
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    const kept = sent(client);
    await user.click(screen.getByRole('button', { name: 'New secret for Deploys' }));
    await user.click(screen.getByRole('button', { name: 'New secret' }));

    // Assert
    expect({
      kept,
      sent: sent(client),
      shown: screen.getByText(SECRET) !== null,
    }).toEqual({
      kept: [],
      sent: [['eventSources.newSecret', { sourceId: DEPLOYS.id }]],
      shown: true,
    });
  });

  it('shows no secret when the office refuses a new one or answers with something else', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['eventSources.newSecret'] = Ok({ nothing: true });
    const { user } = await renderTab([DEPLOYS], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'New secret for Deploys' }));
    await user.click(screen.getByRole('button', { name: 'New secret' }));

    // Assert
    expect(screen.queryByRole('region', { name: /^Secret for/ })).toBeNull();
  });

  it('sends a test event and says so, and says nothing when it is refused', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = await renderTab([DEPLOYS], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Send test event' }));
    const told = await screen.findByRole('status');
    client.commandResults['eventSources.test'] = Fail(
      new OfficeFailure({ name: 'EventSourcePausedFailure', message: 'Paused' }),
    );
    await user.click(screen.getByRole('button', { name: 'Send test event' }));

    // Assert
    expect({
      told: told.textContent,
      sent: sent(client),
      after: screen.queryByRole('status'),
    }).toEqual({
      told: 'Test event sent',
      sent: [
        ['eventSources.test', { sourceId: DEPLOYS.id }],
        ['eventSources.test', { sourceId: DEPLOYS.id }],
      ],
      after: null,
    });
  });

  it('lets the user resume a source that paused itself, and offers it for no other', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = await renderTab([DEPLOYS, FLOODED], client);
    const offered = screen.getAllByRole('button', { name: /^Resume / }).map((b) => b.ariaLabel);
    const why = screen.getByText(/more than 600 events in ten minutes/).textContent;

    // Act
    await user.click(screen.getByRole('button', { name: 'Resume Alerts' }));

    // Assert
    expect({ offered, why, sent: sent(client) }).toEqual({
      offered: ['Resume Alerts'],
      why: 'Paused after more than 600 events in ten minutes. Resume it once what sends to it is fixed.',
      sent: [['eventSources.resume', { sourceId: FLOODED.id }]],
    });
  });

  it('removes a source only after the user confirms', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = await renderTab([DEPLOYS], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove Deploys' }));
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    const kept = sent(client);
    await user.click(screen.getByRole('button', { name: 'Remove Deploys' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    // Assert
    expect({ kept, sent: sent(client) }).toEqual({
      kept: [],
      sent: [['eventSources.remove', { sourceId: DEPLOYS.id }]],
    });
  });

  describe('signing', () => {
    const SIGNING_KEY = 'evk_0123456789abcdef';
    const SIGNED: EventSourceView = { ...DEPLOYS, signing: true };

    it('makes a source that signs, and shows its signing key once beside the secret, in examples that never hold either', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['eventSources.create'] = Ok({
        id: DEPLOYS.id,
        secret: SECRET,
        signingKey: SIGNING_KEY,
      });
      const { user } = await renderTab([], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Add an event source' }));
      await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Deploys');
      await user.click(screen.getByRole('checkbox', { name: 'Sign events' }));
      await user.click(screen.getByRole('button', { name: 'Create' }));
      const panel = screen.getByRole('region', { name: 'Secret for Deploys' });
      const examples = within(panel)
        .getAllByText(/CUBO_EVENT_SIGNING_KEY/)
        .map((example) => example.textContent);

      // Assert
      expect({
        sent: sent(client),
        keyShown: within(panel).getByText(SIGNING_KEY) !== null,
        examples: examples.length,
        holdsAKey: examples.some(
          (example) => example?.includes(SIGNING_KEY) || example?.includes(SECRET),
        ),
        // A key given to a program as an argument shows in the list of processes.
        keyAsArgument: examples.some((example) => example?.includes('-hmac')),
        names: within(panel)
          .getAllByRole('heading')
          .map((heading) => heading.textContent),
      }).toEqual({
        sent: [['eventSources.create', { connectorId: 'c-1', name: 'Deploys', signing: true }]],
        keyShown: true,
        examples: 2,
        holdsAKey: false,
        keyAsArgument: false,
        names: ['Secret for Deploys', 'Signing key for Deploys'],
      });
    });

    it('hands the secret’s header over on the input, not as an argument, and says to export both variables', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['eventSources.create'] = Ok({
        id: DEPLOYS.id,
        secret: SECRET,
        signingKey: SIGNING_KEY,
      });
      const { user } = await renderTab([], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Add an event source' }));
      await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Deploys');
      await user.click(screen.getByRole('checkbox', { name: 'Sign events' }));
      await user.click(screen.getByRole('button', { name: 'Create' }));

      // Assert
      const bash = screen.getByText(/python3/, { selector: 'pre' }).textContent;
      expect(bash).toMatch(/^# Export CUBO_EVENT_SECRET and CUBO_EVENT_SIGNING_KEY first/);
      expect(bash).toContain(`printf 'Authorization: Bearer %s\\n' "$CUBO_EVENT_SECRET" |`);
      expect(bash).toContain('-H @- ');
      expect(bash).not.toContain('-H "Authorization');
    });

    it('says a source signs, and offers to renew its key or turn signing off, not to turn it on', async () => {
      // Act
      await renderTab([SIGNED]);

      // Assert
      expect({
        badge: screen.getByText('Signed').textContent,
        offered: screen
          .getAllByRole('button', { name: /signing/i })
          .map((button) => button.ariaLabel),
      }).toEqual({
        badge: 'Signed',
        offered: ['New signing key for Deploys', 'Turn off signing for Deploys'],
      });
    });

    it('turns signing on only after the user confirms, and shows the new signing key alone, once', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['eventSources.setSigning'] = Ok({
        id: DEPLOYS.id,
        signingKey: SIGNING_KEY,
      });
      const { user } = await renderTab([DEPLOYS], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Turn on signing for Deploys' }));
      const asked = sent(client).length;
      await user.click(screen.getByRole('button', { name: 'Turn on' }));

      // Assert
      expect(asked).toBe(0);
      const panel = screen.getByRole('region', { name: 'Signing key for Deploys' });
      expect({
        sent: sent(client),
        keyShown: within(panel).getByText(SIGNING_KEY) !== null,
        headings: within(panel)
          .getAllByRole('heading')
          .map((heading) => heading.textContent),
      }).toEqual({
        sent: [['eventSources.setSigning', { sourceId: DEPLOYS.id, signing: true }]],
        keyShown: true,
        headings: ['Signing key for Deploys'],
      });
    });

    it('makes a new signing key only after the user confirms', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['eventSources.setSigning'] = Ok({
        id: DEPLOYS.id,
        signingKey: SIGNING_KEY,
      });
      const { user } = await renderTab([SIGNED], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'New signing key for Deploys' }));
      await user.click(screen.getByRole('button', { name: 'Keep' }));
      const kept = sent(client);
      await user.click(screen.getByRole('button', { name: 'New signing key for Deploys' }));
      await user.click(screen.getByRole('button', { name: 'New key' }));

      // Assert
      expect({ kept, sent: sent(client), shown: screen.getByText(SIGNING_KEY) !== null }).toEqual({
        kept: [],
        sent: [['eventSources.setSigning', { sourceId: DEPLOYS.id, signing: true }]],
        shown: true,
      });
    });

    it('turns signing off only after the user confirms', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = await renderTab([SIGNED], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Turn off signing for Deploys' }));
      await user.click(screen.getByRole('button', { name: 'Keep' }));
      const kept = sent(client);
      await user.click(screen.getByRole('button', { name: 'Turn off signing for Deploys' }));
      await user.click(screen.getByRole('button', { name: 'Turn off' }));

      // Assert
      expect({ kept, sent: sent(client) }).toEqual({
        kept: [],
        sent: [['eventSources.setSigning', { sourceId: DEPLOYS.id, signing: false }]],
      });
    });

    it('shows no key when the office refuses to turn signing on or answers with something else', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['eventSources.setSigning'] = Ok({ nothing: true });
      const { user } = await renderTab([DEPLOYS], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Turn on signing for Deploys' }));
      await user.click(screen.getByRole('button', { name: 'Turn on' }));

      // Assert
      expect(screen.queryByRole('region', { name: /^Signing key for/ })).toBeNull();
    });
  });
});

describe('the history of an event source', () => {
  const LINES = [
    {
      at: '2026-12-12T10:05:00.000Z',
      outcome: 'round',
      type: 'deploy.failed',
      id: 'e3',
      size: 52,
      taskId: 'task-1',
    },
    { at: '2026-12-12T10:04:00.000Z', outcome: 'refused', reason: 'shape', size: 9 },
    { at: '2026-12-12T10:03:00.000Z', outcome: 'refused', reason: 'a reason of the future' },
    { at: '2026-12-12T10:02:00.000Z', outcome: 'refused', reason: 'flood' },
    { at: '2026-12-12T10:02:00.000Z', outcome: 'refused', reason: 'flood' },
    { at: '2026-12-12T10:01:00.000Z', outcome: 'noMatch', type: 'a', id: 'e2', taskId: 'gone' },
    {
      at: '2026-12-12T10:00:00.000Z',
      outcome: 'lost',
      taskId: 'task-1',
      lost: [{ type: 'a', id: 'e1' }],
    },
  ];

  async function renderHistory(client = new FakeOfficeClient()) {
    client.commandResults['eventSources.history'] = Ok({ lines: LINES });
    const rendered = renderWithOffice(<LibraryPage />, {
      client,
      snapshot: aSnapshot({
        connectors: [TRACKER],
        eventSources: [DEPLOYS],
        tasks: [aTask({ id: 'task-1', title: 'Triage deploys' })],
      }),
      route: '/library?tab=connections',
      path: '/library',
    });
    await panelLoaded();
    return rendered;
  }

  it('says what the source took today', async () => {
    // Act
    await renderTab([DEPLOYS, FLOODED]);

    // Assert
    expect(screen.getAllByText(/^Today: /).map((element) => element.textContent)).toEqual([
      'Today: 3 accepted, 1 refused',
      'Today: 0 accepted, 0 refused',
    ]);
  });

  it('shows the last events newest first with what became of each and where it went, and hides them again', async () => {
    // Arrange
    const { client, user } = await renderHistory();

    // Act
    await user.click(screen.getByRole('button', { name: 'Show the history of Deploys' }));
    const list = await screen.findByRole('list', { name: 'History of Deploys' });
    const items = within(list).getAllByRole('listitem');
    await user.click(screen.getByRole('button', { name: 'Hide the history of Deploys' }));

    // Assert
    expect({
      sent: sent(client),
      first: ['Started a round', 'deploy.failed', '52 bytes', 'Went to Triage deploys'].map(
        (text) => items[0]?.textContent?.includes(text),
      ),
      shape: items[1]?.textContent?.includes('Not shaped as an event'),
      unknown: items[2]?.textContent?.includes('a reason of the future'),
      flood: items[3]?.textContent?.includes('Too many events: the source paused itself'),
      gone: items[5]?.textContent?.includes('Went to gone'),
      lost: items[6]?.textContent?.includes('1 held event was lost when the office restarted'),
      count: items.length,
      hidden: screen.queryByRole('list', { name: 'History of Deploys' }),
    }).toEqual({
      sent: [['eventSources.history', { sourceId: DEPLOYS.id }]],
      first: [true, true, true, true],
      shape: true,
      unknown: true,
      flood: true,
      gone: true,
      lost: true,
      count: 7,
      hidden: null,
    });
  });

  it('keeps the newer list when an older read answers late', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const answers: ((value: ReturnType<typeof Ok<unknown>>) => void)[] = [];
    vi.spyOn(client, 'command').mockImplementation(
      () => new Promise((resolve) => answers.push(resolve)),
    );
    const { user } = renderWithOffice(<LibraryPage />, {
      client,
      snapshot: aSnapshot({ connectors: [TRACKER], eventSources: [DEPLOYS] }),
      route: '/library?tab=connections',
      path: '/library',
    });
    await panelLoaded();
    await user.click(screen.getByRole('button', { name: 'Show the history of Deploys' }));
    await act(async () =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({
          connectors: [TRACKER],
          eventSources: [{ ...DEPLOYS, today: { accepted: 4, refused: 1 } }],
        }),
      }),
    );

    // Act
    await act(async () => answers[1]?.(Ok({ lines: [LINES[0]] })));
    await act(async () => answers[0]?.(Ok({ lines: [] })));

    // Assert
    expect(await screen.findByRole('list', { name: 'History of Deploys' })).toBeDefined();
  });

  it('says so when nothing came yet, or the office cannot say', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['eventSources.history'] = Ok({ lines: [] });
    const { user } = await renderTab([DEPLOYS], client);
    await user.click(screen.getByRole('button', { name: 'Show the history of Deploys' }));
    const none = await screen.findByText('Nothing has come to this source yet.');
    await user.click(screen.getByRole('button', { name: 'Hide the history of Deploys' }));
    client.commandResults['eventSources.history'] = Fail(
      new OfficeFailure({ name: 'EventSourceNotFoundFailure', message: 'Gone' }),
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'Show the history of Deploys' }));

    // Assert
    expect([
      none !== null,
      await screen.findByText('Nothing has come to this source yet.'),
    ]).toEqual([true, expect.anything()]);
  });

  it('is in Portuguese for a user who reads Portuguese: the counts, the outcomes and the reasons', async () => {
    // Arrange
    await act(() => i18n.changeLanguage('pt-PT'));
    const { user } = await renderHistory();

    try {
      // Act
      await user.click(screen.getByRole('button', { name: 'Mostrar o histórico de Deploys' }));
      const list = await screen.findByRole('list', { name: 'Histórico de Deploys' });

      // Assert
      expect({
        today: screen.getByText('Hoje: 3 aceites, 1 recusados') !== null,
        outcome: within(list).getByText('Começou uma ronda') !== null,
        reason: within(list).getByText('Não tem a forma de um evento') !== null,
        lost: within(list).getByText(/perdeu-se quando o escritório reiniciou/) !== null,
      }).toEqual({ today: true, outcome: true, reason: true, lost: true });
    } finally {
      await act(() => i18n.changeLanguage('en'));
    }
  });
});
