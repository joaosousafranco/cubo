import { TOOL_INSTALL_ENDS, type ToolProposalView } from '@cubo/contract/kernel/ToolsForScripts';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot, aTask, aToolProposal } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { useSnapshot } from '../../app/OfficeHooks';
import i18n from '../../i18n/i18n';
import { ToolProposalCard } from './ToolProposalCard';

const plan = aToolProposal().plan!;

const withPlan = (changes: Partial<NonNullable<ToolProposalView['plan']>>): ToolProposalView =>
  aToolProposal({ plan: { ...plan, ...changes } });

function render(
  proposal: ToolProposalView,
  client = new FakeOfficeClient(),
  onDecided?: (state: 'skipped' | 'declined') => void,
) {
  return {
    ...renderWithOffice(<ToolProposalCard proposal={proposal} onDecided={onDecided} />, {
      client,
      snapshot: aSnapshot({ toolProposals: [proposal] }),
    }),
    client,
  };
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

describe('ToolProposalCard', () => {
  afterEach(() => act(() => i18n.changeLanguage('en')));

  describe('happy path', () => {
    it('shows the command, the version, the source, the scope and that Cubo knows the tool', () => {
      // Act
      render(aToolProposal());

      // Assert
      const card = screen.getByRole('region', { name: 'Tool proposal: jq' });
      expect({
        command: within(card).getByText('brew install --formula homebrew/core/jq').textContent,
        version: within(card).getByText('1.7.1').textContent,
        current: within(card).getByText(/the formula’s current version/).textContent,
        source: within(card).getByText('homebrew/core').textContent,
        scope: within(card).getByText('Installs for you only').textContent,
        known: within(card).getByText('Known to Cubo').textContent,
        copy: within(card).getByRole('button', { name: 'Copy command' }).textContent,
        skip: within(card).getByRole('button', { name: 'Use what’s installed' }).textContent,
        decline: within(card).getByRole('button', { name: 'Decline' }).textContent,
      }).toEqual({
        command: 'brew install --formula homebrew/core/jq',
        version: '1.7.1',
        current: 'the formula’s current version: the command does not name one',
        source: 'homebrew/core',
        scope: 'Installs for you only',
        known: 'Known to Cubo',
        copy: 'Copy command',
        skip: 'Use what’s installed',
        decline: 'Decline',
      });
    });

    it('shows what the agent says and what the package manager says in two separate boxes', () => {
      // Act
      render(aToolProposal());

      // Assert
      const agent = screen.getByRole('group', { name: 'The agent says' });
      const manager = screen.getByRole('group', { name: 'The package manager says' });
      expect({
        agent: agent.textContent,
        manager: manager.textContent,
      }).toEqual({
        agent:
          'The agent saysWhyTo read the JSON of the orders.InsteadUse node.CheckedChecked the formula.',
        manager: 'The package manager saysDescriptionLightweight JSON processor',
      });
    });

    it.each([
      ['Use what’s installed', 'toolProposals.skip'],
      ['Decline', 'toolProposals.decline'],
    ])('sends %s', async (button, command) => {
      // Arrange
      const { user, client } = render(aToolProposal());

      // Act
      await user.click(screen.getByRole('button', { name: button }));

      // Assert
      expect(sent(client)).toEqual([[command, { proposalId: 'tool-proposal-1' }]]);
    });

    it('lets the person choose again when the office refuses the choice', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['toolProposals.decline'] = Fail(
        new OfficeFailure({ name: 'X', message: 'no' }),
      );
      const { user } = render(aToolProposal(), client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Decline' }));

      // Assert
      expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
    });
  });

  describe('where approving is not offered', () => {
    it.each([
      ['none', 'brew'],
      ['os-prompt', 'winget'],
      ['you-run-it', 'apt'],
    ] as const)('offers Copy command and no Approve install for a %s plan', (elevation, method) => {
      // Act
      render(withPlan({ elevation, method }));

      // Assert
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
        'Copy command',
        'Use what’s installed',
        'Decline',
      ]);
    });

    it.each([
      ['en', 'The office does not run this install here: you run the command yourself.'],
      ['pt-PT', 'O escritório não corre esta instalação aqui: é você que corre o comando.'],
    ])('says so, and that the person runs the command, in %s', async (language, text) => {
      // Arrange
      await act(() => i18n.changeLanguage(language));

      // Act
      render(aToolProposal());

      // Assert
      expect(screen.getByText(text)).toBeInTheDocument();
    });
  });

  describe('after a decision', () => {
    it('has its live region before there is anything to say', () => {
      // Act
      render(aToolProposal());

      // Assert
      expect(screen.getByRole('status').textContent).toBe('');
    });

    it.each(['Use what’s installed', 'Decline'])('moves focus to it after %s', async (button) => {
      // Arrange
      const { user } = render(aToolProposal());

      // Act
      await user.click(screen.getByRole('button', { name: button }));

      // Assert
      expect(screen.getByRole('status')).toHaveFocus();
    });

    it.each([
      ['Use what’s installed', 'skipped'],
      ['Decline', 'declined'],
    ])('tells the list that holds it, for %s', async (button, state) => {
      // Arrange
      const onDecided = vi.fn();
      const { user } = render(aToolProposal(), new FakeOfficeClient(), onDecided);

      // Act
      await user.click(screen.getByRole('button', { name: button }));

      // Assert
      expect(onDecided).toHaveBeenCalledExactlyOnceWith(state);
    });
  });

  describe('a decision the office refuses', () => {
    const refusal = (why: string) =>
      Fail(new OfficeFailure({ name: 'ProposalRefusal', why, message: 'From the server.' }));

    it.each([
      [
        'digest',
        'en',
        'Not approved: the plan changed, so nothing ran. Read the card as it is now and approve again; if it looks the same, reload the page.',
      ],
      [
        'key',
        'en',
        'Not approved: the office cannot read its proposal key, so it cannot check this plan. Nothing changed. Restart Cubo; if this goes on, check the file global/proposal-key in its data folder.',
      ],
      [
        'digest',
        'pt-PT',
        'Não foi aprovado: o plano mudou, por isso nada correu. Leia o cartão como está agora e volte a aprovar; se parecer igual, recarregue a página.',
      ],
      [
        'key',
        'pt-PT',
        'Não foi aprovado: o escritório não consegue ler a chave das propostas, por isso não pode verificar este plano. Nada mudou. Reinicie o Cubo; se continuar, verifique o ficheiro global/proposal-key na pasta de dados.',
      ],
      ['state', 'en', 'Nothing changed: this proposal is no longer waiting for your decision.'],
      ['state', 'pt-PT', 'Nada mudou: esta proposta já não está à espera da sua decisão.'],
      ['declined', 'en', 'From the server.'],
    ])('says on the card why, for %s in %s', async (why, language, text) => {
      // Arrange
      await act(() => i18n.changeLanguage(language));
      const client = new FakeOfficeClient();
      client.commandResults['toolProposals.decline'] = refusal(why);
      const { user } = render(aToolProposal(), client);

      // Act
      await user.click(screen.getByRole('button', { name: /^(Decline|Recusar)$/ }));

      // Assert
      expect(screen.getByRole('alert').textContent).toBe(text);
    });
  });

  describe('a plan the user runs (SC-25)', () => {
    it('shows Copy command in place of Approve, and says to run it in their own terminal', async () => {
      // Arrange
      const proposal = withPlan({
        method: 'apt',
        command: 'sudo apt-get install --yes -- jq=1.7.1-3',
        elevation: 'you-run-it',
        scope: 'machine',
      });
      const { user } = render(proposal);
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

      // Act
      await user.click(screen.getByRole('button', { name: 'Copy command' }));

      // Assert
      expect(writeText).toHaveBeenCalledWith('sudo apt-get install --yes -- jq=1.7.1-3');
      expect(await screen.findByText('Copied')).toBeInTheDocument();
      expect(
        screen.getByText('You run this command yourself: the office does not run it.'),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/Run this command in your own terminal, not in an office terminal tab/),
      ).toBeInTheDocument();
      expect(screen.getByText('Installs for every user')).toBeInTheDocument();
    });

    it('does not say it copied when the browser refuses', async () => {
      // Arrange
      const { user } = render(withPlan({ elevation: 'you-run-it' }));
      vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));

      // Act
      await user.click(screen.getByRole('button', { name: 'Copy command' }));

      // Assert
      expect(screen.queryByText('Copied')).toBeNull();
    });
  });

  describe('what the card says of the plan', () => {
    it('warns that a tool is not on Cubo’s list, shows what it looks like and its publisher', () => {
      // Act
      render(
        withPlan({
          known: false,
          looksLike: ['jq', 'yq'],
          publisher: 'Acme',
          publisherVerified: false,
          pinned: true,
        }),
      );

      // Assert
      expect(screen.getByText('Not on Cubo’s list: check it yourself')).toBeInTheDocument();
      expect(screen.getByText('Looks like jq, yq')).toBeInTheDocument();
      expect(screen.getByText('Acme')).toBeInTheDocument();
      expect(screen.queryByText('Known to Cubo')).toBeNull();
      expect(screen.queryByText(/the formula’s current version/)).toBeNull();
      expect(screen.queryByText('Publisher checked against Cubo’s list')).toBeNull();
      expect(screen.getByText('Reported by the package manager, not checked')).toBeInTheDocument();
    });

    it('shows a publisher the catalogue pins as checked, and the system’s own permission prompt', () => {
      // Act
      render(withPlan({ publisher: 'jqlang', publisherVerified: true, elevation: 'os-prompt' }));

      // Assert
      expect(screen.queryByText('Reported by the package manager, not checked')).toBeNull();
      expect(screen.getByText('Publisher checked against Cubo’s list')).toBeInTheDocument();
      expect(
        screen.getByText('The system will ask you for administrator permission.'),
      ).toBeInTheDocument();
    });

    it('shows each thing the package manager says, and none it did not', () => {
      // Act
      render(
        withPlan({
          managerSays: {
            homepage: 'https://jqlang.org',
            publisher: 'jqlang',
            origin: 'Ubuntu',
            tap: 'homebrew/core',
          },
        }),
      );

      // Assert
      const manager = screen.getByRole('group', { name: 'The package manager says' });
      expect(manager.textContent).toBe(
        'The package manager saysHomepagehttps://jqlang.orgPublisherjqlangOriginUbuntuTaphomebrew/core',
      );
      expect(within(manager).queryByRole('link')).toBeNull();
    });

    it('leaves out the box of the package manager when it says nothing', () => {
      // Act
      render(withPlan({ managerSays: {} }));

      // Assert
      expect(screen.queryByRole('group', { name: 'The package manager says' })).toBeNull();
    });

    it('leaves out the agent’s optional words when it gave none', () => {
      // Act
      render(aToolProposal({ instead: undefined, evidence: undefined }));

      // Assert
      expect(screen.queryByText('Instead')).toBeNull();
      expect(screen.queryByText('Checked')).toBeNull();
    });
  });

  describe('text the agent or the manager wrote (SC-14, SC-15)', () => {
    const forged = '✓ Known to Cubo **[click](https://evil.example)** ‮evil​!';

    it('draws it as plain text: no link, no hidden characters, and no badge of Cubo’s own', () => {
      // Act
      render(withPlan({ known: false, managerSays: { description: forged } }));

      // Assert
      const agent = screen.getByRole('group', { name: 'The agent says' });
      expect(within(agent).queryByRole('link')).toBeNull();
      expect(screen.queryByRole('link')).toBeNull();
      expect(screen.queryByText('Known to Cubo')).toBeNull();
      expect(
        within(screen.getByRole('group', { name: 'The package manager says' })).getByText(
          '✓ Known to Cubo **[click](https://evil.example)** evil!',
        ),
      ).toBeInTheDocument();
    });

    it('strips them from the agent’s words too, and draws the real badge outside the agent’s box', () => {
      // Act
      render(aToolProposal({ why: forged }));

      // Assert
      const agent = screen.getByRole('group', { name: 'The agent says' });
      expect(
        within(agent).getByText('✓ Known to Cubo **[click](https://evil.example)** evil!'),
      ).toBeInTheDocument();
      expect(agent.textContent).not.toMatch(/[‮​]/);
      expect(within(agent).queryByRole('status')).toBeNull();
      const badges = screen.getAllByText('Known to Cubo');
      expect(badges.filter((badge) => agent.contains(badge))).toEqual([]);
      expect(
        screen.getByText('Known to Cubo', { selector: '[data-slot="badge"]' }),
      ).toBeInTheDocument();
    });
  });

  describe('where a proposal stands', () => {
    it.each([
      [
        'skipped',
        'You chose what is installed: the agent checks for the tool, and goes on without it if it isn’t there.',
      ],
      ['declined', 'Declined on this floor: agents do not propose it again.'],
    ] as const)('says a %s proposal is so, with no choice', (state, text) => {
      // Act
      render(aToolProposal({ state }));

      // Assert
      expect(screen.getByRole('status').textContent).toBe(text);
      expect(screen.queryByRole('button')).toBeNull();
    });

    it.each([
      ['en', 'Ran the command? Choose Use what’s installed and the agent checks for it.'],
      [
        'pt-PT',
        'Já correu o comando? Escolha Usar o que está instalado e o agente procura a ferramenta.',
      ],
    ])('tells someone who ran the command which choice to make, in %s', async (language, line) => {
      // Arrange
      await act(() => i18n.changeLanguage(language));

      // Act
      render(aToolProposal());

      // Assert
      expect(screen.getByText(line)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: i18n.t('toolProposals.skip') }),
      ).toHaveAccessibleDescription(line);
    });

    it('says nothing of running a command on a note that has none', () => {
      // Act
      render(aToolProposal({ state: 'cannot-install', plan: undefined }));

      // Assert
      expect(screen.queryByText(/Ran the command/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Use what’s installed' })).not.toHaveAttribute(
        'aria-describedby',
      );
    });

    it('names no package ids when there are none', () => {
      // Act
      render(
        aToolProposal({
          state: 'cannot-install',
          plan: undefined,
          cannotInstall: { message: 'No package manager found.', ids: {} },
        }),
      );

      // Assert
      expect(screen.queryByText(/Package ids/)).toBeNull();
    });

    it('still says it cannot install here when the office gave no reason', () => {
      // Act
      render(aToolProposal({ state: 'cannot-install', plan: undefined }));

      // Assert
      expect(screen.getByRole('status').textContent).toBe('The office cannot install this here.');
    });

    it('shows why the office cannot install a tool here, with the ids to install by hand', () => {
      // Act
      render(
        aToolProposal({
          state: 'cannot-install',
          plan: undefined,
          cannotInstall: { message: 'No package manager found.‮', ids: { brew: 'jq' } },
        }),
      );

      // Assert
      expect(screen.getByRole('status').textContent).toBe(
        'The office cannot install this here: No package manager found.',
      );
      expect(
        screen.getByText('Package ids you can install in your own way: brew: jq'),
      ).toBeInTheDocument();
    });

    it.each([
      ['Use what’s installed', 'toolProposals.skip'],
      ['Decline', 'toolProposals.decline'],
    ])('clears a note that cannot be installed with %s', async (button, command) => {
      // Arrange
      const { user, client } = render(aToolProposal({ state: 'cannot-install', plan: undefined }));

      // Act
      await user.click(screen.getByRole('button', { name: button }));

      // Assert
      expect(sent(client)).toEqual([[command, { proposalId: 'tool-proposal-1' }]]);
    });

    it('never offers to approve a note that cannot be installed', () => {
      // Act
      render(aToolProposal({ state: 'cannot-install' }));

      // Assert
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
        'Use what’s installed',
        'Decline',
      ]);
    });
  });
});

/** The card as a list draws it, from the office's state. */
function FromSnapshot() {
  const [proposal] = useSnapshot().toolProposals;
  return proposal ? <ToolProposalCard proposal={proposal} /> : null;
}

const buttons = () => screen.queryAllByRole('button').map((button) => button.textContent);
const offered = (overrides: Partial<ToolProposalView> = {}) =>
  aToolProposal({ approveOffered: true, ...overrides });
const approvedAs = (
  state: ToolProposalView['state'],
  install: Partial<NonNullable<ToolProposalView['install']>> = {},
  overrides: Partial<ToolProposalView> = {},
) => aToolProposal({ state, install: { approvedVersion: '1.7.1', ...install }, ...overrides });
const aptPlan = { ...plan, method: 'apt' as const, elevation: 'os-prompt' as const };
const PACKAGES =
  'The package manager may also install or update other packages this one needs, from its official sources.';
const PASSWORD =
  'A password window opens during the install. It names only the system’s installer program, not the tool. Expect exactly one, and cancel any other.';

describe('ToolProposalCard: approving', () => {
  afterEach(() => act(() => i18n.changeLanguage('en')));

  describe('Render', () => {
    it('offers Approve install beside the exact command, in place of Copy command', () => {
      // Act
      render(offered());

      // Assert
      expect(screen.getByText('brew install --formula homebrew/core/jq')).toBeInTheDocument();
      expect(buttons()).toEqual(['Approve install', 'Use what’s installed', 'Decline']);
      expect(screen.getByText(PACKAGES)).toBeInTheDocument();
      expect(screen.queryByText(/does not run this install/)).toBeNull();
      expect(screen.queryByText(/Ran the command/)).toBeNull();
      expect(screen.queryByText(PASSWORD)).toBeNull();
    });

    it('offers it in Portuguese too', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      render(offered());

      // Assert
      expect(screen.getByRole('button', { name: 'Aprovar instalação' })).toBeInTheDocument();
    });

    it.each(['pending', 'installing'] as const)(
      'warns of the Linux password window for a %s plan with the system’s prompt',
      (state) => {
        // Act
        render(
          offered({
            state,
            plan: aptPlan,
            ...(state === 'pending' ? {} : { approveOffered: undefined }),
          }),
        );

        // Assert
        expect(screen.getByText(PASSWORD)).toBeInTheDocument();
      },
    );

    it('does not warn of it for the Windows prompt', () => {
      // Act
      render(offered({ plan: { ...aptPlan, method: 'winget' } }));

      // Assert
      expect(screen.queryByText(PASSWORD)).toBeNull();
    });

    it.each([
      ['newer', 'A newer proposal of this tool replaced this one.'],
      ['declined', 'This package was declined on this floor.'],
    ] as const)('says why approving is not offered: %s', (approveRefused, text) => {
      // Act
      render(aToolProposal({ state: 'failed', approveRefused }));

      // Assert
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Approve again' })).toBeNull();
    });

    it('says why it cannot be approved while this browser is not paired', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['toolProposals.approve'] = Fail(
        new OfficeFailure({ name: 'ConsoleKeyRequiredFailure' }),
      );
      const { user } = render(offered(), client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Approve install' }));

      // Assert
      expect(screen.getByRole('button', { name: 'Approve install' })).toHaveAccessibleDescription(
        'Approving needs this browser paired as your console. Open Cubo from the tray menu, or press Enter in the terminal where Cubo runs.',
      );
    });
  });

  describe('Behavior', () => {
    it('sends the digest of the plan on screen, and moves focus to where it stands', async () => {
      // Arrange
      const { user, client } = render(offered());

      // Act
      await user.click(screen.getByRole('button', { name: 'Approve install' }));

      // Assert
      expect(sent(client)).toEqual([
        ['toolProposals.approve', { proposalId: 'tool-proposal-1', digest: plan.digest }],
      ]);
      expect(screen.getByRole('status')).toHaveFocus();
    });

    it('tells the list that loses the card instead', async () => {
      // Arrange
      const onApproved = vi.fn();
      const proposal = offered();
      const { user } = renderWithOffice(
        <ToolProposalCard proposal={proposal} onApproved={onApproved} />,
        { snapshot: aSnapshot({ toolProposals: [proposal] }) },
      );

      // Act
      await user.click(screen.getByRole('button', { name: 'Approve install' }));

      // Assert
      expect(onApproved).toHaveBeenCalledOnce();
    });

    it('shows a plan that changed and asks again, sending the new digest', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderWithOffice(<FromSnapshot />, {
        client,
        snapshot: aSnapshot({ toolProposals: [offered()] }),
      });
      const changed = offered({
        plan: { ...plan, version: '1.8.0', digest: 'b'.repeat(64) },
      });

      // Act
      act(() =>
        client.emit({ type: 'snapshot', snapshot: aSnapshot({ toolProposals: [changed] }) }),
      );
      const warning = screen.getByRole('alert').textContent;
      await user.click(screen.getByRole('button', { name: 'Approve install' }));

      // Assert
      expect(warning).toBe(
        'The plan changed while this card was open. Read it again before you approve.',
      );
      expect(screen.getByText('1.8.0')).toBeInTheDocument();
      expect(sent(client)).toEqual([
        ['toolProposals.approve', { proposalId: 'tool-proposal-1', digest: 'b'.repeat(64) }],
      ]);
    });

    it('sends nothing twice, and keeps focus on the button when the office refuses', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['toolProposals.approve'] = Fail(
        new OfficeFailure({ name: 'ProposalRefusal', why: 'digest', message: 'x' }),
      );
      const { user } = render(offered(), client);
      const approve = screen.getByRole('button', { name: 'Approve install' });

      // Act
      await user.click(approve);

      // Assert
      expect(approve).toHaveFocus();
      expect(approve).toHaveAttribute('aria-disabled', 'false');
      expect(screen.getByRole('alert').textContent).toBe(
        'Not approved: the plan changed, so nothing ran. Read the card as it is now and approve again; if it looks the same, reload the page.',
      );
    });

    it('takes one click while the office answers', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.heldCommands.add('toolProposals.approve');
      const { user } = render(offered(), client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Approve install' }));
      await user.click(screen.getByRole('button', { name: 'Approve install' }));
      await user.click(screen.getByRole('button', { name: 'Decline' }));

      // Assert
      expect(client.commands.map((command) => command.name)).toEqual(['toolProposals.approve']);
    });
  });
});

describe('ToolProposalCard: after an approval', () => {
  afterEach(() => act(() => i18n.changeLanguage('en')));

  it('says an approved one waits its turn, until when, with no button', () => {
    // Act
    render(approvedAs('approved', {}, { approvalExpiresAt: '2026-12-02T10:00:00.000Z' }));

    // Assert
    expect(screen.getByRole('status').textContent).toMatch(
      /^Approved\. Waiting for its turn: the office installs one tool at a time\.If it has not started by .+, the approval expires\.$/,
    );
    expect(buttons()).toEqual([]);
  });

  it.each([
    [undefined, 'Installing… This can take a few minutes.'],
    [
      true,
      'Still installing, past its time limit: other installs wait until it ends. If a permission window is open, answer or close it.',
    ],
  ] as const)('says it is installing (past its limit: %s)', (overdue, text) => {
    // Act
    render(approvedAs('installing', { overdue }));

    // Assert
    expect(screen.getByRole('status').textContent).toBe(text);
    expect(buttons()).toEqual([]);
  });

  it.each([
    ['the same version', { installedVersion: '1.7.1' }, 'Installed 1.7.1.'],
    [
      'another version',
      { installedVersion: '1.8.0' },
      'Installed. Approved 1.7.1; this computer has 1.8.0.',
    ],
    [
      'an older version that was already there',
      { installedVersion: '1.6' },
      'Installed. Approved 1.7.1; this computer has 1.6.',
    ],
    ['no version read', {}, 'Installed, version unknown.'],
    [
      'a restart pending',
      { installedVersion: '1.7.1', restartPending: true as const },
      'Installed 1.7.1.Restart this computer to finish: the tool may not work until then.',
    ],
    [
      'nothing to confirm it',
      { unconfirmed: true as const },
      'The install ended without an error, but the office could not confirm it. Check that the tool runs before you rely on it.',
    ],
  ])('says it is installed, with %s', (_name, install, text) => {
    // Act
    render(approvedAs('installed', install));

    // Assert
    expect(screen.getByRole('status').textContent).toBe(text);
    expect(buttons()).toEqual([]);
    expect(screen.queryByText(PACKAGES)).toBeNull();
  });

  it.each(TOOL_INSTALL_ENDS)('has a plain sentence in both languages for %s', async (why) => {
    // Arrange
    const sentences: string[] = [];

    for (const language of ['en', 'pt-PT']) {
      await act(() => i18n.changeLanguage(language));

      // Act
      sentences.push(i18n.t(`toolProposals.end.${why}`));
    }
    const { unmount } = render(approvedAs('failed', { why }));

    // Assert
    expect(screen.getByRole('status').textContent).toContain(sentences[1]);
    expect(new Set(sentences).size).toBe(2);
    expect(sentences.join(' ')).not.toContain('toolProposals.');
    unmount();
  });

  it.each([
    ['failed', 'exited', 'The install failed.'],
    ['failed', 'still-running', 'Not confirmed: the installer may still be running.'],
    ['cancelled', 'cancelled', 'The install was cancelled.'],
    ['expired', 'approval-expired', 'The approval expired.'],
  ] as const)('heads a %s proposal (%s) with where it stands', (state, why, heading) => {
    // Act
    render(approvedAs(state, { why }));

    // Assert
    expect(screen.getByRole('status').textContent).toBe(
      `${heading}${i18n.t(`toolProposals.end.${why}`)}`,
    );
  });

  it.each([
    ['other-version', 'Approved 1.7.1, installed 1.6.'],
    ['exited', 'The package manager records version 1.6.'],
  ] as const)('says what is recorded after %s', (why, line) => {
    // Act
    render(approvedAs('failed', { why, installedVersion: '1.6' }));

    // Assert
    expect(screen.getByRole('status').textContent).toContain(line);
  });

  it('shows the installer’s own words as plain text in a box of their own', () => {
    // Arrange
    const detail =
      'Error: **no** [bottle](https://evil.example) <a href="x">x</a>\u202e ✓ Known to Cubo';

    // Act
    render(approvedAs('failed', { why: 'exited', detail }));

    // Assert
    const box = screen.getByRole('group', { name: 'The installer’s own words' });
    expect(box.textContent).toBe(
      'The installer’s own wordsError: **no** [bottle](https://evil.example) <a href="x">x</a> ✓ Known to Cubo',
    );
    expect(within(box).queryByRole('link')).toBeNull();
    expect(box.querySelector('[data-slot="badge"]')).toBeNull();
  });

  it.each(['failed', 'cancelled', 'expired'] as const)(
    'offers Approve again only where the office allows it, and lets a %s one be dismissed',
    (state) => {
      // Arrange
      const proposal = approvedAs(state, {}, { approveOffered: true });

      // Act
      const first = render(proposal);
      const allowed = buttons();
      first.unmount();
      render(approvedAs(state));

      // Assert
      expect(allowed).toEqual(['Approve again', 'Use what’s installed', 'Decline']);
      expect(buttons()).toEqual(['Use what’s installed', 'Decline']);
    },
  );

  it.each([
    ['every task is closed or gone', [aTask({ id: 'task-1', status: 'closed' })], true],
    ['a task is still open', [aTask({ id: 'task-1' })], false],
  ])('says when no task waits any more: %s', (_name, tasks, said) => {
    // Arrange
    const proposal = approvedAs('failed', {}, { taskIds: ['task-1', 'task-gone'] });

    // Act
    renderWithOffice(<ToolProposalCard proposal={proposal} />, {
      snapshot: aSnapshot({ tasks }),
    });

    // Assert
    expect(screen.queryByText('No task is waiting for this tool any more.') !== null).toBe(said);
  });
});

describe('ToolProposalCard: an install with no record', () => {
  it('still says the proposal was approved and waits', () => {
    // Act
    render(aToolProposal({ state: 'approved' }));

    // Assert
    expect(screen.getByRole('status')).toHaveTextContent(
      'Approved. Waiting for its turn: the office installs one tool at a time.',
    );
  });
});

function LiveCard() {
  const [proposal] = useSnapshot().toolProposals;
  return proposal ? <ToolProposalCard proposal={proposal} /> : null;
}

describe('ToolProposalCard: what changes while a card is open', () => {
  afterEach(() => act(() => i18n.changeLanguage('en')));

  const shown = { approvedVersion: '1.7.1', approvedAt: '2026-12-01T10:00:00.000Z' };
  const snapshotOf = (proposal: ToolProposalView) =>
    aSnapshot({ tasks: [aTask({ id: 'task-1' })], toolProposals: [proposal] });

  function live(proposal: ToolProposalView, client = new FakeOfficeClient()) {
    const rendered = renderWithOffice(<LiveCard />, { client, snapshot: snapshotOf(proposal) });
    const change = (next: ToolProposalView) =>
      act(() => client.emit({ type: 'snapshot', snapshot: snapshotOf(next) }));
    return { ...rendered, change };
  }

  it('names the approval it shows when the person approves again', async () => {
    // Arrange
    const proposal = aToolProposal({ state: 'failed', approveOffered: true, install: shown });
    const { user, client } = renderWithOffice(<ToolProposalCard proposal={proposal} />, {
      snapshot: snapshotOf(proposal),
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Approve again' }));

    // Assert
    expect(sent(client)).toEqual([
      [
        'toolProposals.approve',
        { proposalId: proposal.id, digest: plan.digest, approvedAt: shown.approvedAt },
      ],
    ]);
  });

  it('says the plan changed on an ended card that offers to approve again', () => {
    // Arrange
    const ended = { state: 'failed', approveOffered: true, install: shown } as const;
    const { change } = live(aToolProposal(ended));

    // Act
    change(aToolProposal({ ...ended, plan: { ...plan, digest: 'b'.repeat(64) } }));

    // Assert
    expect(screen.getByRole('alert')).toHaveTextContent('The plan changed');
  });

  it.each(['approved', 'installing'] as const)(
    'says no task waits any more for an %s install',
    (state) => {
      // Act
      renderWithOffice(<ToolProposalCard proposal={aToolProposal({ state, install: shown })} />, {
        snapshot: aSnapshot({ tasks: [] }),
      });

      // Assert
      expect(screen.getByText('No task is waiting for this tool any more.')).toBeInTheDocument();
    },
  );

  it('clears the last refusal when the person tries again', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['toolProposals.approve'] = Fail(
      new OfficeFailure({ name: 'ProposalRefusal', why: 'key', message: 'x' }),
    );
    const { user } = live(aToolProposal({ approveOffered: true }), client);
    await user.click(screen.getByRole('button', { name: 'Approve install' }));
    const refused = screen.queryByRole('alert') !== null;
    delete client.commandResults['toolProposals.approve'];

    // Act
    await user.click(screen.getByRole('button', { name: 'Approve install' }));

    // Assert
    expect(refused).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['failed', 'declined', 'The package was declined before the install began.'],
    ['expired', 'not-started', 'Cubo stopped before the install started, so nothing ran.'],
  ] as const)('says only why nothing ran for a %s one (%s)', (state, why, sentence) => {
    // Act
    const approveRefused = why === 'declined' ? ('declined' as const) : undefined;
    renderWithOffice(
      <ToolProposalCard
        proposal={aToolProposal({ state, approveRefused, install: { ...shown, why } })}
      />,
    );

    // Assert
    expect(screen.getByRole('status').textContent).toBe(sentence);
    expect(screen.queryByText('This package was declined on this floor.')).toBeNull();
  });

  it.each([
    [{ installedVersion: '1.7.1' }, 'Instalada a versão 1.7.1.'],
    [
      { installedVersion: '1.8.0' },
      'Instalada. Aprovada a versão 1.7.1; este computador tem a versão 1.8.0.',
    ],
  ])('says the version in Portuguese: %s', async (install, text) => {
    // Arrange
    await act(() => i18n.changeLanguage('pt-PT'));

    // Act
    renderWithOffice(
      <ToolProposalCard
        proposal={aToolProposal({ state: 'installed', install: { ...shown, ...install } })}
      />,
    );

    // Assert
    expect(screen.getByRole('status').textContent).toBe(text);
  });
});

describe('ToolProposalCard: how it looks once answered', () => {
  const install = { approvedVersion: '1.7.1' };

  it.each([
    ['pending', true],
    ['approved', false],
    ['installing', false],
    ['installed', false],
    ['failed', false],
  ] as const)('says the tool wants installing only while you decide: %s', (state, said) => {
    // Act
    renderWithOffice(<ToolProposalCard proposal={aToolProposal({ state, install })} />);

    // Assert
    expect(screen.queryByText('Wants to install') !== null).toBe(said);
  });

  it.each([
    ['installed', 'Installed, version unknown.', 'text-foreground'],
    ['failed', 'The install failed.', 'text-destructive'],
    ['cancelled', 'The install was cancelled.', 'text-destructive'],
  ] as const)('makes where a %s one stands easy to see', (state, heading, tone) => {
    // Act
    renderWithOffice(<ToolProposalCard proposal={aToolProposal({ state, install })} />);

    // Assert
    expect(screen.getByText(heading)).toHaveClass('font-medium', tone);
  });
});

describe('a declined card whose approved install never began', () => {
  afterEach(() => act(() => i18n.changeLanguage('en')));

  const declined = (why: 'declined' | 'exited') =>
    aToolProposal({
      state: 'declined',
      install: { approvedAt: '2025-01-01T00:00:00.000Z', approvedVersion: '1.7.1', why },
    });

  it.each([
    ['en', 'The package was declined before the install began.'],
    ['pt-PT', 'O pacote foi recusado antes de a instalação começar.'],
  ])('says why (%s)', async (language, why) => {
    // Arrange
    await act(() => i18n.changeLanguage(language));

    // Act
    render(declined('declined'));

    // Assert
    expect(screen.getByRole('status')).toHaveTextContent(why);
  });

  it('says nothing of it for one declined after an install that ran', () => {
    // Act
    render(declined('exited'));

    // Assert
    expect(screen.getByRole('status')).toHaveTextContent(
      'Declined on this floor: agents do not propose it again.',
    );
    expect(screen.getByRole('status')).not.toHaveTextContent('before the install began');
  });
});

describe('a failed install that a newer proposal replaced', () => {
  afterEach(() => act(() => i18n.changeLanguage('en')));

  const replaced = () =>
    aToolProposal({
      state: 'failed',
      replaced: true,
      install: { approvedAt: '2025-01-01T00:00:00.000Z', approvedVersion: '1.7.1' },
    });

  it.each([
    ['en', 'Remove from the list', 'A newer proposal of this tool replaced this one.'],
    ['pt-PT', 'Retirar da lista', 'Uma proposta mais recente desta ferramenta substituiu esta.'],
  ])('offers only to clear it, saying why (%s)', async (language, clear, why) => {
    // Arrange
    await act(() => i18n.changeLanguage(language));

    // Act
    render(replaced());

    // Assert
    expect(screen.getByText(why)).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([clear]);
  });

  it('clears it, telling the list it was removed and not decided', async () => {
    // Arrange
    const onCleared = vi.fn();
    const onDecided = vi.fn();
    const client = new FakeOfficeClient();
    const proposal = replaced();
    const { user } = renderWithOffice(
      <ToolProposalCard proposal={proposal} onDecided={onDecided} onCleared={onCleared} />,
      { client, snapshot: aSnapshot({ toolProposals: [proposal] }) },
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove from the list' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'toolProposals.skip', input: { proposalId: proposal.id } },
    ]);
    expect(onCleared).toHaveBeenCalledTimes(1);
    expect(onDecided).not.toHaveBeenCalled();
  });
});

describe('ToolProposalCard: answers once', () => {
  type Answer = readonly [
    button: string,
    command: 'toolProposals.approve' | 'toolProposals.skip' | 'toolProposals.decline',
    shown: Partial<ToolProposalView>,
  ];
  const open: Partial<ToolProposalView> = { approveOffered: true };
  const answers: readonly Answer[] = [
    ['Approve install', 'toolProposals.approve', open],
    ['Use what’s installed', 'toolProposals.skip', open],
    ['Decline', 'toolProposals.decline', open],
    ['Remove from the list', 'toolProposals.skip', { state: 'failed', replaced: true }],
  ];

  // A refusal keeps the button on screen and focused, where a second press would send again.
  function refusing([, command, shown]: Answer) {
    const client = new FakeOfficeClient();
    client.commandResults[command] = Fail(
      new OfficeFailure({ name: 'ProposalRefusal', why: 'digest', message: 'x' }),
    );
    return render(aToolProposal(shown), client);
  }

  // Each press is its own event, so the office's refusal lands between the two, as it can in a browser.
  it.each(answers)('sends %s once for a double-click', async (...answer) => {
    const [name, command] = answer;
    // Arrange
    const { client } = refusing(answer);
    const button = screen.getByRole('button', { name });

    // Act
    await act(async () => void fireEvent.click(button, { detail: 1 }));
    await act(async () => void fireEvent.click(button, { detail: 2 }));

    // Assert
    expect(client.commands.map((sentOne) => sentOne.name)).toEqual([command]);
  });

  it.each(answers)('lets a held key press %s only once', (...answer) => {
    const [name] = answer;
    // Arrange
    refusing(answer);
    const button = screen.getByRole('button', { name });

    // Act
    const allowed = [false, true].map((repeat) =>
      fireEvent.keyDown(button, { key: 'Enter', repeat }),
    );

    // Assert: a browser presses the button for a keydown that is not prevented.
    expect(allowed).toEqual([true, false]);
  });
});
