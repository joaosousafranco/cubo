import { act, render, screen } from '@testing-library/react';

import i18n from '../../i18n/i18n';
import { PairThisBrowserPage } from './PairThisBrowserPage';

describe('PairThisBrowserPage', () => {
  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  describe('Render', () => {
    it.each([
      [
        'unpaired',
        /Open Cubo from the tray menu, or press Enter in the terminal where Cubo runs\./,
      ],
      ['used', /This link was already used\./],
      ['expired', /This link has expired\./],
    ] as const)('says what to do when the browser is %s', (outcome, text) => {
      // Act
      render(<PairThisBrowserPage outcome={outcome} />);

      // Assert
      expect({
        title: screen.getByRole('heading', { name: 'Pair this browser' }) !== null,
        text: screen.getByText(text) !== null,
      }).toEqual({ title: true, text: true });
    });

    it.each([
      ['unpaired', /Abra o Cubo a partir do menu do ícone do Cubo, ou prima Enter/],
      ['used', /Esta ligação já foi usada\./],
      ['expired', /Esta ligação expirou\./],
    ] as const)('says it in Portuguese when the browser is %s', async (outcome, text) => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      render(<PairThisBrowserPage outcome={outcome} />);

      // Assert
      expect({
        title: screen.getByRole('heading', { name: 'Emparelhar este navegador' }) !== null,
        text: screen.getByText(text) !== null,
      }).toEqual({ title: true, text: true });
    });
  });
});
