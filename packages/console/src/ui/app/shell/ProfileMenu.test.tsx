import { Ok } from '@jsfsi-core/ts-crossplatform';
import { screen, within } from '@testing-library/react';
import { toast } from 'sonner';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aHarness, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { ProfileMenu } from './ProfileMenu';

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

const HARNESSES = [
  aHarness(),
  aHarness({ id: 'goose', name: 'Goose' }),
  aHarness({ id: 'pair', name: 'Pair' }),
  aHarness({ id: 'gone', name: 'Gone' }),
  aHarness({ id: 'keyed', name: 'Keyed' }),
];

const SIGN_INS = [
  {
    harnessId: 'claude-code',
    state: 'signedIn',
    accounts: [
      { label: 'Plan', name: 'Ada', active: true },
      { label: 'Key', active: false },
    ],
    canSignOut: true,
  },
  { harnessId: 'goose', state: 'notNeeded', accounts: [], canSignOut: false },
  {
    harnessId: 'pair',
    state: 'signedIn',
    accounts: [{ label: 'Team key', active: false }],
    canSignOut: false,
  },
  {
    harnessId: 'gone',
    state: 'unknown',
    accounts: [],
    canSignOut: false,
    problem: 'spawn gone ENOENT',
  },
  { harnessId: 'keyed', state: 'signedIn', accounts: [], canSignOut: false },
  { harnessId: 'removed', state: 'signedOut', accounts: [], canSignOut: true },
];

function renderMenu(client = new FakeOfficeClient(), maxWorking = 3) {
  const snapshot = aSnapshot({ harnesses: HARNESSES });
  return renderWithOffice(<ProfileMenu theme="system" chooseTheme={() => undefined} />, {
    client,
    snapshot: { ...snapshot, settings: { ...snapshot.settings, maxWorking } },
  });
}

describe('ProfileMenu', () => {
  beforeEach(() => {
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
  });

  it('asks each harness who it is signed in as when it opens', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['harnesses.signIns'] = Ok(SIGN_INS);
    const { user } = renderMenu(client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Your profile' }));
    const list = await screen.findByRole('list', { name: 'Who each harness is signed in as' });

    // Assert
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Claude CodeSigned in as Ada (Plan)Sign out',
      'GooseNeeds no sign-in',
      'PairSigned in as Team key',
      'GoneCould not ask it',
      'KeyedSigned in',
      'removedSigned out',
    ]);
  });

  it('signs out of one harness and asks again', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['harnesses.signIns'] = Ok(SIGN_INS);
    client.commandResults['harnesses.signOut'] = Ok({ signedOut: ['claude-code'], failed: [] });
    const { user } = renderMenu(client);
    await user.click(screen.getByRole('button', { name: 'Your profile' }));

    // Act
    await user.click(await screen.findByRole('button', { name: 'Sign out of Claude Code' }));
    await screen.findByRole('list', { name: 'Who each harness is signed in as' });

    // Assert
    expect({
      commands: client.commands.map((command) => command.name),
      toast: vi.mocked(toast.success).mock.calls,
    }).toEqual({
      commands: ['harnesses.signIns', 'harnesses.signOut', 'harnesses.signIns'],
      toast: [['Signed out of 1 harness.']],
    });
  });

  it('signs out of every harness, says which could not, and ignores an answer it does not read', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['harnesses.signIns'] = Ok(SIGN_INS);
    client.commandResults['harnesses.signOut'] = Ok({ signedOut: [], failed: ['claude-code'] });
    const { user } = renderMenu(client);
    await user.click(screen.getByRole('button', { name: 'Your profile' }));
    const all = await screen.findByRole('button', { name: 'Sign out of every harness' });

    // Act
    await user.click(all);
    await screen.findByRole('list', { name: 'Who each harness is signed in as' });
    client.commandResults['harnesses.signOut'] = Ok({ nope: true });
    await user.click(screen.getByRole('button', { name: 'Sign out of every harness' }));

    // Assert
    expect({
      inputs: client.commands
        .filter((command) => command.name === 'harnesses.signOut')
        .map((c) => c.input),
      toast: vi.mocked(toast.error).mock.calls,
    }).toEqual({ inputs: [{}, {}], toast: [['1 harness could not sign out.']] });
  });

  it('says it is asking, and offers no sign-out when the answer does not read', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.heldCommands.add('harnesses.signIns');
    const { user } = renderMenu(client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Your profile' }));
    const asking = screen.getByText('Asking the harnesses…').getAttribute('role');
    client.releaseCommands();
    const none = await screen.findByText(/No harness has started yet/);

    // Assert
    expect({
      asking,
      rows: none.isConnected ? 0 : 1,
      all: screen
        .getByRole('button', { name: 'Sign out of every harness' })
        .hasAttribute('disabled'),
    }).toEqual({ asking: 'status', rows: 0, all: true });
  });

  it('changes how many people work at once, within the bounds', async () => {
    // Arrange
    const one = renderMenu(new FakeOfficeClient(), 1);
    await one.user.click(screen.getByRole('button', { name: 'Your profile' }));
    const fewerAtOne = screen
      .getByRole('button', { name: 'One slot fewer' })
      .hasAttribute('disabled');
    await one.user.click(screen.getByRole('button', { name: 'One slot more' }));
    const added = one.client.commands.at(-1);
    one.unmount();
    const client = new FakeOfficeClient();
    const { user } = renderMenu(client, 20);
    await user.click(screen.getByRole('button', { name: 'Your profile' }));

    // Act
    const moreAtMax = screen
      .getByRole('button', { name: 'One slot more' })
      .hasAttribute('disabled');
    await user.click(screen.getByRole('button', { name: 'One slot fewer' }));

    // Assert
    expect({ fewerAtOne, added, moreAtMax, sent: client.commands.at(-1) }).toEqual({
      fewerAtOne: true,
      added: { name: 'settings.update', input: { maxWorking: 2 } },
      moreAtMax: true,
      sent: { name: 'settings.update', input: { maxWorking: 19 } },
    });
  });

  it('keeps the language and theme when their choice is clicked again', async () => {
    // Arrange
    const chooseTheme = vi.fn();
    const { user } = renderWithOffice(<ProfileMenu theme="dark" chooseTheme={chooseTheme} />);
    await user.click(screen.getByRole('button', { name: 'Your profile' }));

    // Act
    await user.click(screen.getByRole('radio', { name: 'English' }));
    await user.click(screen.getByRole('radio', { name: 'Dark' }));

    // Assert
    expect({ language: i18n.language, chosen: chooseTheme.mock.calls }).toEqual({
      language: 'en',
      chosen: [],
    });
  });
});
