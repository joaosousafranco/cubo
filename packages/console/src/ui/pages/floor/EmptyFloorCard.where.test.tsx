import { act, screen, within } from '@testing-library/react';

import { aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { AppBar } from '../../app/shell/AppBar';
import { Dock } from '../../components/dock/Dock';
import i18n from '../../i18n/i18n';
import { FloorPage } from './FloorPage';

/*
 * Below md (768px) the rail is hidden and the chat is only in the menu; between md and lg (1024px) the rail shows on the
 * right but the chat opens over the whole floor; from lg up it opens in the side pane. The menu button, its dot and its
 * Suggested badge show wherever the menu button does, below lg.
 */
function renderFloor() {
  return renderWithOffice(
    <>
      <AppBar />
      <FloorPage />
      <Dock />
    </>,
    { snapshot: aSnapshot({ staff: [] }), route: '/floors/floor-1', path: '/floors/:floorId' },
  );
}

describe('EmptyFloorCard says where the chat is at each width', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('points at the menu below md, the rail between md and lg and the side pane from lg, with the menu’s hints below lg', async () => {
    // Arrange
    const { user } = renderFloor();
    const menuButton = screen.getByRole('button', { name: 'Open the menu' });
    const dot = within(menuButton).getByTestId('menu-suggestion');

    // Act
    await user.click(menuButton);

    // Assert
    const panes = screen.getByRole('region', { name: 'Dock' });
    expect({
      menuHint: screen.getByText('The chat is in the menu.').className,
      railHint: screen.getByText('The chat is on the bar on the right, and opens over the floor.')
        .className,
      sideHint: screen.getByText('The chat is in the side pane, on the right.').className,
      menuButton: menuButton.className.split(' ').includes('lg:hidden'),
      dot: dot.className
        .split(' ')
        .some((name) => name.startsWith('md:') || name.startsWith('lg:')),
      panes: panes.className.split(' ').includes('lg:hidden'),
      badge: within(panes).getByText('Suggested').isConnected,
    }).toEqual({
      menuHint: 'md:hidden',
      railHint: 'max-md:hidden lg:hidden',
      sideHint: 'max-lg:hidden',
      menuButton: true,
      dot: false,
      panes: true,
      badge: true,
    });
  });

  it('says it in Portuguese too', async () => {
    // Arrange
    renderFloor();

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));

    // Assert
    expect({
      menuHint: screen.getByText('A conversa está no menu.').className,
      railHint: screen.getByText('A conversa está na barra à direita e abre por cima do piso.')
        .className,
      sideHint: screen.getByText('A conversa está no painel lateral, à direita.').className,
    }).toEqual({
      menuHint: 'md:hidden',
      railHint: 'max-md:hidden lg:hidden',
      sideHint: 'max-lg:hidden',
    });
  });
});
