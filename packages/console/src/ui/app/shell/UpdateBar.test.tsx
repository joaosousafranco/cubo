import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen } from '@testing-library/react';
import type { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import type { BrowserTab } from '../../../domain/ports/BrowserTab';
import { BuildWatch } from '../../../domain/services/build-watch/BuildWatch';
import i18n from '../../i18n/i18n';
import { UpdateBar } from './UpdateBar';

function renderBar(typing: boolean, dialogOpen = false) {
  const tab = {
    loadedBuild: () => 'build-1',
    typing: () => typing,
    dialogOpen: () => dialogOpen,
    reload: vi.fn(),
  } satisfies BrowserTab;
  const rendered = renderWithOffice(<UpdateBar />, {
    snapshot: aSnapshot({ buildId: 'build-1' }),
    overrides: [{ type: BuildWatch, instance: new BuildWatch(tab) }],
  });
  return { ...rendered, tab };
}

const send = (client: FakeOfficeClient, snapshot: OfficeSnapshot) =>
  act(() => client.emit({ type: 'snapshot', snapshot }));

describe('UpdateBar', () => {
  describe('Render', () => {
    it('shows nothing while the office serves the build the tab loaded', () => {
      // Act
      renderBar(false);

      // Assert
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('says in Portuguese that Cubo was updated', () => {
      // Arrange
      const { client } = renderBar(true);
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });

      // Act
      send(client, aSnapshot({ buildId: 'build-2' }));

      // Assert
      expect(screen.getByRole('status').textContent).toBe('O Cubo foi atualizado·Recarregar');
    });
  });

  describe('Behavior', () => {
    it('reloads the tab at once when the office was updated and nobody is writing', () => {
      // Arrange
      const { client, tab } = renderBar(false);

      // Act
      send(client, aSnapshot({ buildId: 'build-2' }));

      // Assert
      expect({ reloads: tab.reload.mock.calls.length, bar: screen.queryByRole('status') }).toEqual({
        reloads: 1,
        bar: null,
      });
    });

    it.each([
      ['writes in a box', true, false],
      ['has a dialog open', false, true],
    ])(
      'offers to reload while the person %s, and reloads when they ask',
      async (_, typing, dialog) => {
        // Arrange
        const { client, tab, user } = renderBar(typing, dialog);
        send(client, aSnapshot({ buildId: 'build-2' }));
        const offered = {
          text: screen.getByRole('status').textContent,
          reloads: tab.reload.mock.calls.length,
        };

        // Act
        await user.click(screen.getByRole('button', { name: 'Reload' }));

        // Assert
        expect({ offered, reloads: tab.reload.mock.calls.length }).toEqual({
          offered: { text: 'Cubo was updated·Reload', reloads: 0 },
          reloads: 1,
        });
      },
    );
  });
});
