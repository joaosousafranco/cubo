import type { ToolProposalView } from '@cubo/contract/kernel/ToolsForScripts';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot, aToolProposal } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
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

  describe('the office does not install yet', () => {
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
      ['en', 'The office does not install tools yet: you run this command yourself.'],
      ['pt-PT', 'O escritório ainda não instala ferramentas: é você que corre este comando.'],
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
        'Not approved: the stored plan no longer matches this card, so nothing changed. Reload the page and review it again.',
      ],
      [
        'key',
        'en',
        'Not approved: the office cannot read its proposal key, so it cannot check this plan. Nothing changed. Restart Cubo; if this goes on, check the file global/proposal-key in its data folder.',
      ],
      [
        'digest',
        'pt-PT',
        'Não foi aprovado: o plano guardado já não corresponde a este cartão, por isso nada mudou. Recarregue a página e reveja-o.',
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
    it('says an approved one is not installed yet, and offers no choice', () => {
      // Act
      render(aToolProposal({ state: 'approved' }));

      // Assert
      expect(screen.getByRole('status').textContent).toBe(
        'Approved. The office does not install yet, so nothing has been installed: that comes in a later version of Cubo.',
      );
      expect(screen.queryByRole('button')).toBeNull();
    });

    it.each([
      [
        'skipped',
        'You chose what is installed: the agent checks for the tool, and goes on without it if it isn’t there.',
      ],
      ['declined', 'Declined on this floor: agents do not propose it again.'],
      ['installing', 'Installing…'],
      ['installed', 'Installed.'],
      ['failed', 'The install failed.'],
      ['cancelled', 'The install was cancelled.'],
      ['expired', 'The approval expired.'],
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
