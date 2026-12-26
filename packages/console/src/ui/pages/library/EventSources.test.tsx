import type { ConnectorView } from '@cubo/contract/contract/OfficeSnapshot';
import type { EventSourceView } from '@cubo/contract/kernel/EventSources';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { fireEvent, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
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
};

const FLOODED: EventSourceView = {
  id: 'def456def456def456def456',
  connectorId: 'c-1',
  name: 'Alerts',
  createdAt: '2026-12-01T10:00:00.000Z',
  pausedAt: '2026-12-12T10:00:00.000Z',
};

const SECRET = 'evs_0123456789abcdef';

function renderTab(sources: EventSourceView[], client = new FakeOfficeClient()) {
  return renderWithOffice(<LibraryPage />, {
    client,
    snapshot: aSnapshot({ connectors: [TRACKER], eventSources: sources }),
    route: '/library?tab=connections',
    path: '/library',
  });
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

describe('the event sources of a connection', () => {
  it('lists each source with its address and when it last heard, and says when a flood paused one', () => {
    // Act
    renderTab([DEPLOYS, FLOODED]);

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

  it('says there are none, until one is added', () => {
    // Act
    renderTab([]);

    // Assert
    expect(screen.getByText('No event sources yet.')).toBeInTheDocument();
  });

  it('makes a source, shows its secret once with examples that never hold it, and lets go of it when done', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['eventSources.create'] = Ok({ id: DEPLOYS.id, secret: SECRET });
    const { user } = renderTab([], client);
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
    const { user } = renderTab([], client);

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
    const { user } = renderTab([], client);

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
    const { user } = renderTab([DEPLOYS], client);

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
    const { user } = renderTab([DEPLOYS], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'New secret for Deploys' }));
    await user.click(screen.getByRole('button', { name: 'New secret' }));

    // Assert
    expect(screen.queryByRole('region', { name: /^Secret for/ })).toBeNull();
  });

  it('sends a test event and says so, and says nothing when it is refused', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderTab([DEPLOYS], client);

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
    const { user } = renderTab([DEPLOYS, FLOODED], client);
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
    const { user } = renderTab([DEPLOYS], client);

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
      const { user } = renderTab([], client);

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
        names: within(panel)
          .getAllByRole('heading')
          .map((heading) => heading.textContent),
      }).toEqual({
        sent: [['eventSources.create', { connectorId: 'c-1', name: 'Deploys', signing: true }]],
        keyShown: true,
        examples: 2,
        holdsAKey: false,
        names: ['Secret for Deploys', 'Signing key for Deploys'],
      });
    });

    it('says a source signs, and offers to renew its key or turn signing off, not to turn it on', () => {
      // Act
      renderTab([SIGNED]);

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

    it('turns signing on at once, and shows the new signing key alone, once', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['eventSources.setSigning'] = Ok({
        id: DEPLOYS.id,
        signingKey: SIGNING_KEY,
      });
      const { user } = renderTab([DEPLOYS], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Turn on signing for Deploys' }));

      // Assert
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
      const { user } = renderTab([SIGNED], client);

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
      const { user } = renderTab([SIGNED], client);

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
      const { user } = renderTab([DEPLOYS], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Turn on signing for Deploys' }));

      // Assert
      expect(screen.queryByRole('region', { name: /^Signing key for/ })).toBeNull();
    });
  });
});
