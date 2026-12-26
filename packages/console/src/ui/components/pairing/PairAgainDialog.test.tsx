import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, screen } from '@testing-library/react';

import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { PairAgainDialog } from './PairAgainDialog';

function renderDialog() {
  const rendered = renderWithOffice(<PairAgainDialog />);
  rendered.client.commandResults['rules.remove'] = Fail(
    new OfficeFailure({ name: 'ConsoleKeyRequiredFailure' }),
  );
  return rendered;
}

describe('PairAgainDialog', () => {
  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  describe('Render', () => {
    it('stays closed until something that needs the paired console is clicked', () => {
      // Act
      renderDialog();

      // Assert
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('says what to do when an approval is refused, keeps the click from being sent again, and closes when read', async () => {
      // Arrange
      const { store, client, user } = renderDialog();

      // Act
      await act(() => store.run('rules.remove', { ruleId: 'r-1' }));
      const dialog = screen.getByRole('dialog', { name: 'Pair this browser to approve' });
      const text = dialog.textContent;
      await user.click(screen.getByRole('button', { name: 'Got it' }));

      // Assert
      expect({
        text,
        sent: client.commands.map((command) => command.name),
        closed: screen.queryByRole('dialog'),
      }).toEqual({
        text: expect.stringContaining(
          'Open Cubo from the tray menu, or press Enter in the terminal where Cubo runs.',
        ),
        sent: ['rules.remove'],
        closed: null,
      });
    });

    it('closes when another tab brings a key, and the click is still not sent again', async () => {
      // Arrange
      const { store, client } = renderDialog();
      await act(() => store.run('rules.remove', { ruleId: 'r-1' }));

      // Act
      act(() => client.giveKey());

      // Assert
      expect({
        dialog: screen.queryByRole('dialog'),
        sent: client.commands.map((command) => command.name),
      }).toEqual({ dialog: null, sent: ['rules.remove'] });
    });

    it('says it in Portuguese', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));
      const { store } = renderDialog();

      // Act
      await act(() => store.run('rules.remove', { ruleId: 'r-1' }));

      // Assert
      expect(
        screen.getByRole('dialog', { name: 'Emparelhe este navegador para aprovar' }) !== null,
      ).toBe(true);
    });

    it('closes with Escape too', async () => {
      // Arrange
      const { store, user } = renderDialog();
      await act(() => store.run('rules.remove', { ruleId: 'r-1' }));

      // Act
      await user.keyboard('{Escape}');

      // Assert
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
