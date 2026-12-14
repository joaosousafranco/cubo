import { Fail } from '@jsfsi-core/ts-crossplatform';
import { screen, within } from '@testing-library/react';
import { toast } from 'sonner';

import type { HarnessProbeView } from '#shared/contract/OfficeSnapshot';

import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { FakeOfficeClient } from '../../../test/FakeOfficeClient';
import { aHarness, aSnapshot, NOW } from '../../../test/fixtures';
import { renderWithOffice } from '../../../test/renderWithOffice';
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
    }).toEqual({ launch: 'npx gemini --acp', builtIn: null, paragraphs: ['Not probed yet.'] });
  });

  it('describes what a probe found', () => {
    // Act
    renderWithOffice(<HarnessesPage />, { snapshot: aSnapshot({ harnesses: [aHarness({ probe: PROBE })] }) });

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
        .map((button) => [button.getAttribute('aria-label') ?? button.textContent, button.hasAttribute('disabled')]),
    ).toEqual([
      ['Probing…', true],
      ['Sign in: Claude login', true],
      ['Sign in: API key', true],
      ['Environment', false],
    ]);
    answer.resolve();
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
    expect({ success: vi.mocked(toast.success).mock.calls, error: vi.mocked(toast.error).mock.calls }).toEqual({
      success: [],
      error: [['The agent could not start: no npx']],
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
      commands: [{ name: 'harnesses.authenticate', input: { harnessId: 'claude-code', methodId: 'key' } }],
      info: [['A sign-in window or terminal prompt may open on this computer.']],
      success: [['Signed in.']],
    });
  });

  it('describes each sign-in method', () => {
    // Act
    renderWithOffice(<HarnessesPage />, { snapshot: aSnapshot({ harnesses: [aHarness({ probe: PROBE })] }) });

    // Assert
    expect(card('Claude Code').getByRole('button', { name: 'Sign in: Claude login' })).toHaveAttribute(
      'title',
      'Opens a browser',
    );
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
    ).toEqual(['Probe', 'Waiting for sign-in…', 'Sign in: API key', 'Environment']);
    answer.resolve();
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
    const { user } = renderWithOffice(<HarnessesPage />, { snapshot: aSnapshot({ harnesses: [CUSTOM] }) });

    // Act
    await user.click(card('Gemini').getByRole('button', { name: 'Edit harness' }));

    // Assert
    expect(await screen.findByRole('textbox', { name: 'Command' })).toHaveValue('npx');
  });

  it('opens the environment of a built-in harness and lists the variables set, not their values', async () => {
    // Arrange
    const gateway = aHarness({
      env: { ANTHROPIC_BASE_URL: 'http://localhost:1337', ANTHROPIC_API_KEY: 'gateway-key' },
    });
    const { user } = renderWithOffice(<HarnessesPage />, { snapshot: aSnapshot({ harnesses: [gateway] }) });
    const listed = card('Claude Code').getByText(/^Environment:/).textContent;
    const secretShown = card('Claude Code').queryByText(/gateway-key/);

    // Act
    await user.click(card('Claude Code').getByRole('button', { name: 'Environment' }));

    // Assert
    expect({
      listed,
      secretShown,
      dialog: (await screen.findByRole('dialog', { name: 'Environment for Claude Code' })).tagName,
    }).toEqual({ listed: 'Environment: ANTHROPIC_BASE_URL, ANTHROPIC_API_KEY', secretShown: null, dialog: 'DIV' });
  });

  it('removes a harness that is not built in', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<HarnessesPage />, { snapshot: aSnapshot({ harnesses: [CUSTOM] }) });

    // Act
    await user.click(card('Gemini').getByRole('button', { name: 'Remove' }));

    // Assert
    expect(client.commands).toEqual([{ name: 'harnesses.remove', input: { harnessId: 'gemini' } }]);
  });
});
