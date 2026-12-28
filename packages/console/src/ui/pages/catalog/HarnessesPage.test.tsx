import type { HarnessProbeView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { toast } from 'sonner';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aHarness, aSnapshot, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { HarnessesPage } from './HarnessesPage';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const PROBE: HarnessProbeView = {
  agentName: 'claude-agent',
  agentVersion: '1.2.0',
  models: [
    { id: 'opus', name: 'Opus' },
    { id: 'sonnet', name: 'Sonnet' },
  ],
  modes: [{ id: 'default', name: 'Default' }],
  authMethods: [
    { id: 'login', name: 'Claude login', description: 'Opens a browser' },
    { id: 'key', name: 'API key' },
  ],
  supportsResume: true,
  needsSignIn: false,
  probedAt: NOW,
};

const CUSTOM = aHarness({
  id: 'gemini',
  name: 'Gemini',
  description: '',
  launch: { kind: 'command', command: 'npx', args: ['gemini', '--acp'] },
  builtIn: false,
});

const card = (name: string) => within(screen.getByRole('generic', { name }));

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('HarnessesPage', () => {
  afterEach(() => vi.clearAllMocks());

  it('creates a new harness', async () => {
    // Arrange
    const { user } = renderWithOffice(<HarnessesPage />);

    // Act
    await user.click(screen.getByRole('button', { name: 'New harness' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'New harness' })).toBeInTheDocument();
  });

  describe('with an agent', () => {
    it('puts writing a harness with an agent first and highlighted, and the manual way after it', () => {
      // Act
      renderWithOffice(<HarnessesPage />);

      // Assert
      const agent = screen.getByRole('button', { name: 'Write with an agent' });
      const manual = screen.getByRole('button', { name: 'New harness' });
      expect({
        first: Boolean(agent.compareDocumentPosition(manual) & Node.DOCUMENT_POSITION_FOLLOWING),
        agent: agent.className.includes('bg-primary'),
        manual: manual.className.includes('bg-background'),
      }).toEqual({ first: true, agent: true, manual: true });
    });

    it('writes a new harness with an agent, and changes a custom one with one before its edit, never a built-in one', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['workshops.start'] = Ok({});
      const { user } = renderWithOffice(<HarnessesPage />, {
        client,
        snapshot: aSnapshot({ harnesses: [aHarness(), CUSTOM] }),
      });
      const changes = screen
        .queryAllByRole('button', { name: /^Change .* with an agent$/ })
        .map((button) => button.getAttribute('aria-label'));

      // Act
      await user.click(screen.getByRole('button', { name: 'Write with an agent' }));
      await screen.findByRole('dialog', { name: 'New harness with an agent' });
      await user.type(
        screen.getByLabelText('Which agent should this harness start?'),
        'Gemini{Enter}',
      );
      await user.keyboard('{Escape}');
      const gemini = card('Gemini');
      const change = gemini.getByRole('button', { name: 'Change Gemini with an agent' });
      const before = Boolean(
        change.compareDocumentPosition(gemini.getByRole('button', { name: 'Edit harness' })) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      );
      await user.click(change);
      await screen.findByRole('dialog', { name: 'Change a harness with an agent' });
      await user.type(screen.getByLabelText('What should change?'), 'Add a mode{Enter}');

      // Assert
      expect({
        changes,
        before,
        started: client.commands
          .filter((command) => command.name === 'workshops.start')
          .map((command) => command.input),
      }).toEqual({
        changes: ['Change Gemini with an agent'],
        before: true,
        started: [
          { kind: 'harness', text: 'Gemini', floorId: 'floor-1' },
          { kind: 'harness', text: 'Add a mode', floorId: 'floor-1', targetId: 'gemini' },
        ],
      });
    });

    it('lists the harnesses being written', () => {
      // Act
      renderWithOffice(<HarnessesPage />, {
        snapshot: aSnapshot({
          workshops: [
            { id: 'w-1', kind: 'harness', title: 'Gemini', startedAt: NOW, working: true },
          ],
        }),
      });

      // Assert
      const list = within(screen.getByRole('region', { name: 'Being written' }));
      expect(list.getByRole('listitem').textContent).toBe('GeminiWriting…Open');
    });
  });

  it('shows a bundled harness that was never probed', () => {
    // Act
    renderWithOffice(<HarnessesPage />);

    // Assert
    expect({
      launch: card('Claude Code').getByTitle('claude-agent-acp').textContent,
      builtIn: card('Claude Code').queryByText('Built in') !== null,
      probe: card('Claude Code').queryByText('Not probed yet.') !== null,
      description: card('Claude Code').queryByText('Claude through ACP.') !== null,
    }).toEqual({ launch: 'Bundled adapter', builtIn: true, probe: true, description: true });
  });

  it('shows the command of a harness it launches, without an empty description', () => {
    // Act
    renderWithOffice(<HarnessesPage />, { snapshot: aSnapshot({ harnesses: [CUSTOM] }) });

    // Assert
    expect({
      launch: card('Gemini').getByText('npx gemini --acp').textContent,
      builtIn: card('Gemini').queryByText('Built in'),
      paragraphs: card('Gemini')
        .getAllByRole('paragraph')
        .map((paragraph) => paragraph.textContent),
    }).toEqual({
      launch: 'npx gemini --acp',
      builtIn: null,
      paragraphs: [
        'Not probed yet.',
        'Probe it to see how its agent signs in.',
        'None: its agent starts with the same environment as Cubo.',
      ],
    });
  });

  it('describes what a probe found', () => {
    // Act
    renderWithOffice(<HarnessesPage />, {
      snapshot: aSnapshot({ harnesses: [aHarness({ probe: PROBE })] }),
    });

    // Assert
    expect({
      ready: card('Claude Code').queryByText('Ready') !== null,
      facts: card('Claude Code')
        .getAllByRole('definition')
        .map((value) => value.textContent),
    }).toEqual({ ready: true, facts: ['claude-agent 1.2.0', 'Default', 'Opus, Sonnet', '✓'] });
  });

  it('marks what a probe did not find', () => {
    // Act
    renderWithOffice(<HarnessesPage />, {
      snapshot: aSnapshot({
        harnesses: [
          aHarness({
            probe: {
              ...PROBE,
              agentVersion: undefined,
              models: [],
              modes: [],
              authMethods: [],
              supportsResume: false,
              needsSignIn: true,
            },
          }),
        ],
      }),
    });

    // Assert
    expect({
      needsSignIn: card('Claude Code').queryByText('Needs sign-in') !== null,
      facts: card('Claude Code')
        .getAllByRole('definition')
        .map((value) => value.textContent),
    }).toEqual({ needsSignIn: true, facts: ['claude-agent', '—', '—', '—'] });
  });

  it('probes a harness and says so when it is done', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderWithOffice(<HarnessesPage />, { client });

    // Act
    await user.click(card('Claude Code').getByRole('button', { name: 'Probe' }));

    // Assert
    expect({
      commands: client.commands,
      success: vi.mocked(toast.success).mock.calls,
      button: card('Claude Code').getByRole('button', { name: 'Probe' }),
    }).toEqual({
      commands: [{ name: 'harnesses.probe', input: { harnessId: 'claude-code' } }],
      success: [['Probed Claude Code.']],
      button: expect.objectContaining({ disabled: false }),
    });
  });

  it('holds the buttons while a probe runs', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const answer = deferred<void>();
    const command = client.command.bind(client);
    client.command = async (name, input) => {
      await answer.promise;
      return command(name, input);
    };
    const { user } = renderWithOffice(<HarnessesPage />, {
      client,
      snapshot: aSnapshot({ harnesses: [aHarness({ probe: PROBE })] }),
    });

    // Act
    await user.click(card('Claude Code').getByRole('button', { name: 'Probe' }));

    // Assert
    expect(
      card('Claude Code')
        .getAllByRole('button')
        .map((button) => [
          button.getAttribute('aria-label') ?? button.textContent,
          button.hasAttribute('disabled'),
        ]),
    ).toEqual([
      ['Sign in: Claude login', true],
      ['Sign in: API key', true],
      ['Add variables', false],
      ['Probing…', true],
      ['Settings', false],
    ]);
    await act(async () => answer.resolve());
  });

  it('stays quiet about a probe the office refused', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['harnesses.probe'] = Fail(
      new OfficeFailure({ name: 'HarnessUnavailableFailure', message: 'no npx' }),
    );
    const { user } = renderWithOffice(<HarnessesPage />, { client });

    // Act
    await user.click(card('Claude Code').getByRole('button', { name: 'Probe' }));

    // Assert
    expect({
      success: vi.mocked(toast.success).mock.calls,
      error: vi.mocked(toast.error).mock.calls,
    }).toEqual({
      success: [],
      error: [
        [
          'The agent could not start: no npx',
          expect.objectContaining({
            id: expect.stringMatching(/^refusal::The agent could not start: no npx:\d+$/),
          }),
        ],
      ],
    });
  });

  it('signs in with a method the agent offers', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderWithOffice(<HarnessesPage />, {
      client,
      snapshot: aSnapshot({ harnesses: [aHarness({ probe: { ...PROBE, needsSignIn: true } })] }),
    });

    // Act
    await user.click(card('Claude Code').getByRole('button', { name: 'Sign in: API key' }));

    // Assert
    expect({
      commands: client.commands,
      info: vi.mocked(toast.info).mock.calls,
      success: vi.mocked(toast.success).mock.calls,
    }).toEqual({
      commands: [
        { name: 'harnesses.authenticate', input: { harnessId: 'claude-code', methodId: 'key' } },
      ],
      info: [['A sign-in window or terminal prompt may open on this computer.']],
      success: [['Signed in.']],
    });
  });

  it('describes each sign-in method', () => {
    // Act
    renderWithOffice(<HarnessesPage />, {
      snapshot: aSnapshot({ harnesses: [aHarness({ probe: PROBE })] }),
    });

    // Assert
    expect(
      card('Claude Code').getByRole('button', { name: 'Sign in: Claude login' }),
    ).toHaveAttribute('title', 'Opens a browser');
  });

  it('shows which sign-in is waiting', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const answer = deferred<void>();
    const command = client.command.bind(client);
    client.command = async (name, input) => {
      await answer.promise;
      return command(name, input);
    };
    const { user } = renderWithOffice(<HarnessesPage />, {
      client,
      snapshot: aSnapshot({ harnesses: [aHarness({ probe: PROBE })] }),
    });

    // Act
    await user.click(card('Claude Code').getByRole('button', { name: 'Sign in: Claude login' }));

    // Assert
    expect(
      card('Claude Code')
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Waiting for sign-in…', 'Sign in: API key', 'Add variables', 'Probe', 'Settings']);
    await act(async () => answer.resolve());
  });

  it('stays quiet about a sign-in the office refused', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['harnesses.authenticate'] = Fail(
      new OfficeFailure({ name: 'HarnessAuthenticationFailure', message: 'denied' }),
    );
    const { user } = renderWithOffice(<HarnessesPage />, {
      client,
      snapshot: aSnapshot({ harnesses: [aHarness({ probe: PROBE })] }),
    });

    // Act
    await user.click(card('Claude Code').getByRole('button', { name: 'Sign in: Claude login' }));

    // Assert
    expect(vi.mocked(toast.success).mock.calls).toEqual([]);
  });

  it('edits a harness', async () => {
    // Arrange
    const { user } = renderWithOffice(<HarnessesPage />, {
      snapshot: aSnapshot({ harnesses: [CUSTOM] }),
    });

    // Act
    await user.click(card('Gemini').getByRole('button', { name: 'Edit harness' }));

    // Assert
    expect(await screen.findByRole('textbox', { name: 'Command' })).toHaveValue('npx');
  });

  it('opens the settings of a built-in harness', async () => {
    // Arrange
    const { user } = renderWithOffice(<HarnessesPage />);

    // Act
    await user.click(card('Claude Code').getByRole('button', { name: 'Settings' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'Claude Code settings' })).toBeInTheDocument();
  });

  it.each([
    [undefined, 'Probe it to see how its agent signs in.'],
    [
      { ...PROBE, authMethods: [] },
      'Its agent offers no sign-in here. If it needs a key or a token, set it as a variable below.',
    ],
    [
      { ...PROBE, needsSignIn: true },
      'Its agent needs you to sign in. Or set the key it needs as a variable below.',
    ],
    [PROBE, 'Sign in again when its sign-in runs out, or to use another account.'],
  ])('says how its agent signs in, beside its variables (%#)', (probe, says) => {
    // Act
    renderWithOffice(<HarnessesPage />, {
      snapshot: aSnapshot({ harnesses: [aHarness({ probe })] }),
    });

    // Assert
    const access = within(
      card('Claude Code').getByRole('region', { name: 'Sign-in and environment' }),
    );
    expect({
      says: access.getByText(says).isConnected,
      variables: access.getByText('Environment variables').tagName,
    }).toEqual({
      says: true,
      variables: 'H4',
    });
  });

  it('lists the variables a harness starts with, not their values', () => {
    // Act
    renderWithOffice(<HarnessesPage />, {
      snapshot: aSnapshot({
        harnesses: [aHarness({ envNames: ['ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY'] })],
      }),
    });

    // Assert
    expect({
      listed: card('Claude Code')
        .getAllByRole('listitem')
        .map((item) => item.textContent),
      edit: card('Claude Code').getByRole('button', { name: 'Edit variables' }).tagName,
    }).toEqual({
      listed: ['ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY'],
      edit: 'BUTTON',
    });
  });

  it('sets the variables a harness starts with beside its sign-in, such as an LLM gateway, leaving out empty rows', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<HarnessesPage />);
    await user.click(card('Claude Code').getByRole('button', { name: 'Add variables' }));

    // Act
    await user.type(card('Claude Code').getByLabelText('Name of variable 1'), 'ANTHROPIC_BASE_URL');
    await user.type(
      card('Claude Code').getByLabelText('Value of variable 1'),
      'http://localhost:1337',
    );
    await user.click(card('Claude Code').getByRole('button', { name: 'Add variable' }));
    await user.type(
      card('Claude Code').getByLabelText('Name of variable 2'),
      ' ANTHROPIC_API_KEY ',
    );
    await user.type(card('Claude Code').getByLabelText('Value of variable 2'), 'gateway-key');
    await user.click(card('Claude Code').getByRole('button', { name: 'Add variable' }));
    await user.click(card('Claude Code').getByRole('button', { name: 'Save' }));

    // Assert
    expect({
      commands: client.commands,
      editing: card('Claude Code').queryByLabelText('Name of variable 1'),
    }).toEqual({
      commands: [
        {
          name: 'harnesses.setEnvironment',
          input: {
            harnessId: 'claude-code',
            env: { ANTHROPIC_BASE_URL: 'http://localhost:1337', ANTHROPIC_API_KEY: 'gateway-key' },
          },
        },
      ],
      editing: null,
    });
  });

  it('edits the variables a harness has, never showing a value, masking the secret ones, and removes one', async () => {
    // Arrange
    const gateway = aHarness({ envNames: ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL'] });
    const { user, client } = renderWithOffice(<HarnessesPage />, {
      snapshot: aSnapshot({ harnesses: [gateway] }),
    });
    await user.click(card('Claude Code').getByRole('button', { name: 'Edit variables' }));
    const values = [1, 2].map((number) =>
      card('Claude Code').getByLabelText(`Value of variable ${number}`),
    );
    const shown = values.map((value) => [
      value.getAttribute('type'),
      value.getAttribute('value'),
      value.getAttribute('placeholder'),
    ]);

    // Act
    await user.click(card('Claude Code').getByRole('button', { name: 'Remove variable 2' }));
    await user.click(card('Claude Code').getByRole('button', { name: 'Save' }));

    // Assert
    expect({ shown, commands: client.commands }).toEqual({
      shown: [
        ['password', '', 'Leave blank to keep'],
        ['text', '', 'Leave blank to keep'],
      ],
      commands: [
        {
          name: 'harnesses.setEnvironment',
          input: { harnessId: 'claude-code', env: { ANTHROPIC_API_KEY: '' } },
        },
      ],
    });
  });

  it.each([
    ['', 'value', 'Give each value a name.'],
    [
      '1BAD',
      'value',
      '"1BAD" is not a valid name: use letters, digits and _, and do not start with a digit.',
    ],
    ['TOKEN', 'other', 'TOKEN is set twice.'],
  ])('says what keeps the variables from being saved (%#)', async (name, value, says) => {
    // Arrange
    const { user } = renderWithOffice(<HarnessesPage />, {
      snapshot: aSnapshot({ harnesses: [aHarness({ envNames: ['TOKEN'] })] }),
    });
    await user.click(card('Claude Code').getByRole('button', { name: 'Edit variables' }));
    await user.click(card('Claude Code').getByRole('button', { name: 'Add variable' }));

    // Act
    if (name) await user.type(card('Claude Code').getByLabelText('Name of variable 2'), name);
    await user.type(card('Claude Code').getByLabelText('Value of variable 2'), value);

    // Assert
    expect({
      says: card('Claude Code').getByRole('alert').textContent,
      wrong: card('Claude Code').getByLabelText('Name of variable 2').getAttribute('aria-invalid'),
      save: card('Claude Code').getByRole('button', { name: 'Save' }),
    }).toEqual({ says, wrong: 'true', save: expect.objectContaining({ disabled: true }) });
  });

  it('cancels the variables without saving, and keeps editing them when the office refuses', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['harnesses.setEnvironment'] = Fail(
      new OfficeFailure({ name: 'InvalidHarnessFailure' }),
    );
    const { user } = renderWithOffice(<HarnessesPage />, { client });
    await user.click(card('Claude Code').getByRole('button', { name: 'Add variables' }));
    await user.type(card('Claude Code').getByLabelText('Name of variable 1'), 'DEBUG');

    // Act
    await user.click(card('Claude Code').getByRole('button', { name: 'Save' }));
    const refused = card('Claude Code').getByLabelText('Name of variable 1').getAttribute('value');
    await user.click(card('Claude Code').getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({
      refused,
      sent: client.commands.map((command) => command.name),
      after: card('Claude Code').getByText(
        'None: its agent starts with the same environment as Cubo.',
      ).isConnected,
    }).toEqual({ refused: 'DEBUG', sent: ['harnesses.setEnvironment'], after: true });
  });

  it('removes a harness that is not built in', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<HarnessesPage />, {
      snapshot: aSnapshot({ harnesses: [CUSTOM] }),
    });

    // Act
    await user.click(card('Gemini').getByRole('button', { name: 'Remove' }));

    // Assert
    expect(client.commands).toEqual([{ name: 'harnesses.remove', input: { harnessId: 'gemini' } }]);
  });
});
