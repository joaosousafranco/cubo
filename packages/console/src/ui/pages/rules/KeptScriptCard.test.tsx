import type { KeptScriptView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aKeptScript, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { useSnapshot } from '../../app/OfficeHooks';
import { KeptScriptCard } from './KeptScriptCard';

function renderCard(script: KeptScriptView = aKeptScript(), client = new FakeOfficeClient()) {
  return {
    ...renderWithOffice(
      <ul>
        <KeptScriptCard script={script} />
      </ul>,
      { client, snapshot: aSnapshot({ scripts: [script] }) },
    ),
    client,
  };
}

/** The card of the snapshot's first script, as the snapshot changes. */
function LiveCard() {
  const snapshot = useSnapshot();
  return (
    <ul>
      <KeptScriptCard script={snapshot.scripts[0]!} />
    </ul>
  );
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

describe('KeptScriptCard', () => {
  describe('Behavior', () => {
    it('names the floor script a proposal is a new version of', () => {
      // Arrange
      const proposal = aKeptScript({ id: 'version', kept: false, replaces: 'script-1' });

      // Act
      renderWithOffice(
        <ul>
          <KeptScriptCard script={proposal} />
        </ul>,
        { snapshot: aSnapshot({ scripts: [aKeptScript(), proposal] }) },
      );

      // Assert
      expect(screen.getByText('New version of db-report').textContent).toBe(
        'New version of db-report',
      );
    });

    it('shows what a proposal saves and the tools it uses, and nothing when it says none', () => {
      // Arrange
      const proposal = aKeptScript({
        kept: false,
        saves: 'Runs in a second.',
        uses: ['node', 'jq'],
      });

      // Act
      const { unmount } = renderCard(proposal);
      const shown = [
        screen.queryByText('Proposed saving: Runs in a second.') !== null,
        screen.queryByText('Uses: node, jq') !== null,
      ];
      unmount();
      renderCard(aKeptScript());

      // Assert
      expect({
        shown,
        plain: [screen.queryByText(/^Proposed saving:/), screen.queryByText(/^Uses:/)],
      }).toEqual({ shown: [true, true], plain: [null, null] });
    });

    it.each([
      [
        'only what it saves',
        { saves: 'Runs in a second.' },
        ['Proposed saving: Runs in a second.'],
        /^Uses:/,
      ],
      ['only the tools it uses', { uses: ['node'] }, ['Uses: node'], /^Proposed saving:/],
    ])('shows %s when the proposal gives just that', (_case, extra, shown, hidden) => {
      // Arrange
      const proposal = aKeptScript({ kept: false, ...extra });

      // Act
      renderCard(proposal);

      // Assert
      expect({
        shown: shown.map((text) => screen.queryByText(text) !== null),
        hidden: screen.queryByText(hidden),
      }).toEqual({ shown: [true], hidden: null });
    });

    it('shows its code once asked, and hides it again', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.scriptTexts = { 'script-1': 'console.log(1);' };
      const { user } = renderCard(aKeptScript(), client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Show code' }));
      const code = (await screen.findByText('console.log(1);')).tagName;
      await user.click(screen.getByRole('button', { name: 'Hide code' }));

      // Assert
      expect({ code, hidden: screen.queryByText('console.log(1);') }).toEqual({
        code: 'CODE',
        hidden: null,
      });
    });

    it('shows the new code once a new version is kept', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.scriptTexts = { 'script-1': 'old code' };
      const { user } = renderWithOffice(<LiveCard />, {
        client,
        snapshot: aSnapshot({ scripts: [aKeptScript()] }),
      });
      await user.click(screen.getByRole('button', { name: 'Show code' }));
      await screen.findByText('old code');
      client.scriptTexts = { 'script-1': 'new code' };

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: aSnapshot({
            scripts: [aKeptScript({ updatedAt: '2026-12-19T10:00:00.000Z' })],
          }),
        }),
      );
      await user.click(screen.getByRole('button', { name: 'Show code' }));

      // Assert
      expect({
        code: (await screen.findByText('new code')).textContent,
        old: screen.queryByText('old code'),
      }).toEqual({ code: 'new code', old: null });
    });

    it('edits its name, what it does and how it runs in place, and leaves it as it was on cancel', async () => {
      // Arrange
      const { user, client } = renderCard();
      await user.click(screen.getByRole('button', { name: 'Edit' }));
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(screen.getByRole('button', { name: 'Edit' }));
      const form = screen.getByRole('form', { name: 'Edit the script' });

      // Act
      const name = within(form).getByRole('textbox', { name: 'Name' });
      await user.clear(name);
      await user.type(name, 'orders-report');
      await user.type(within(form).getByRole('textbox', { name: 'What it does' }), ' Fast.');
      await user.clear(within(form).getByRole('textbox', { name: /How to run it/ }));
      await user.type(within(form).getByRole('textbox', { name: /How to run it/ }), 'node {{path}');
      await user.click(within(form).getByRole('button', { name: 'Save' }));

      // Assert
      expect({ sent: sent(client), form: screen.queryByRole('form') }).toEqual({
        sent: [
          [
            'scripts.update',
            {
              scriptId: 'script-1',
              name: 'orders-report',
              description: 'Counts the orders per day. Fast.',
              usage: 'node {path}',
            },
          ],
        ],
        form: null,
      });
    });
  });

  describe('Error handling', () => {
    it('says when its code cannot be read', async () => {
      // Arrange
      const { user } = renderCard();

      // Act
      await user.click(screen.getByRole('button', { name: 'Show code' }));

      // Assert
      expect((await screen.findByText('The code could not be read.')).textContent).toBe(
        'The code could not be read.',
      );
    });

    it('keeps the form open when the change is refused', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['scripts.update'] = Fail(
        new OfficeFailure({ name: 'InvalidKeptScriptFailure', message: 'Bad name.' }),
      );
      const { user } = renderCard(aKeptScript(), client);
      await user.click(screen.getByRole('button', { name: 'Edit' }));

      // Act
      await user.click(screen.getByRole('button', { name: 'Save' }));

      // Assert
      expect(screen.getByRole('form', { name: 'Edit the script' })).toBeDefined();
    });
  });
});
