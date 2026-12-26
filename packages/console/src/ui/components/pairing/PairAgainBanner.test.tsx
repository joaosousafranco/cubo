import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, screen } from '@testing-library/react';

import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { PairAgainBanner } from './PairAgainBanner';

describe('PairAgainBanner', () => {
  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  describe('Render', () => {
    it('shows nothing while the office holds this browser’s key', () => {
      // Act
      renderWithOffice(<PairAgainBanner />);

      // Assert
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('says approvals need this browser paired again, and how, once the office lost its key', async () => {
      // Arrange
      const { client } = renderWithOffice(<PairAgainBanner />);
      client.keyHeld = false;

      // Act
      await act(async () => {
        client.status('offline');
        client.status('online');
      });

      // Assert
      expect(screen.getByRole('status').textContent).toBe(
        'Approvals need this browser paired again·Open Cubo from the tray menu, or press Enter in the terminal where Cubo runs.',
      );
    });

    it('says it in Portuguese', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));
      const { client } = renderWithOffice(<PairAgainBanner />);
      client.keyHeld = false;

      // Act
      await act(async () => {
        client.status('offline');
        client.status('online');
      });

      // Assert
      expect(screen.getByRole('status').textContent).toBe(
        'As aprovações precisam que este navegador seja emparelhado de novo·Abra o Cubo a partir do menu do ícone do Cubo, ou prima Enter no terminal onde o Cubo está a correr.',
      );
    });

    it('goes when another tab brings a key', async () => {
      // Arrange
      const { client, store } = renderWithOffice(<PairAgainBanner />);
      client.commandResults['rules.remove'] = Fail(
        new OfficeFailure({ name: 'ConsoleKeyRequiredFailure' }),
      );
      await act(() => store.run('rules.remove', { ruleId: 'r-1' }));
      const shown = screen.queryByRole('status') !== null;

      // Act
      act(() => client.giveKey());

      // Assert
      expect({ shown, after: screen.queryByRole('status') }).toEqual({ shown: true, after: null });
    });
  });
});
