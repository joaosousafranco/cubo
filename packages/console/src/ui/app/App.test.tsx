import { act, render, screen } from '@testing-library/react';
import { AppBindingsOverrides } from '../../../test/app-bindings-overrides';
import { FakeBrowserStreams } from '../../../test/FakeBrowserStreams';
import { FakeFramePainter } from '../../../test/FakeFramePainter';
import { FakeOfficeClient } from '../../../test/FakeOfficeClient';
import { FakeThemeEnvironment } from '../../../test/FakeThemeEnvironment';
import { aSnapshot } from '../../../test/fixtures';
import { flushPromises } from '../../../test/flush';
import { LANGUAGE_KEY, THEME_KEY } from '../../../test/kept-keys';
import { OfficeStateChanges } from '../../domain/models/OfficeStateChanges';
import { SnapshotSharing } from '../../domain/models/SnapshotSharing';
import { OfficeStore } from '../../domain/services/office-store/OfficeStore';
import i18n from '../i18n/i18n';
import { App } from './App';
import { AppProviders } from './AppProviders';

function renderApp(client: FakeOfficeClient, theme = new FakeThemeEnvironment()) {
  const bindings = AppBindingsOverrides({
    overrides: [
      {
        type: OfficeStore,
        instance: new OfficeStore(
          client,
          new OfficeStateChanges(new SnapshotSharing()),
          new FakeBrowserStreams(),
          new FakeFramePainter(),
        ),
      },
    ],
  });
  return render(
    <AppProviders bindings={bindings} theme={theme}>
      <App reload={() => undefined} />
    </AppProviders>,
  );
}

describe('App', () => {
  afterEach(async () => {
    localStorage.clear();
    vi.clearAllMocks();
    await act(() => i18n.changeLanguage('en'));
  });

  describe('Render', () => {
    it('explains how to open Cubo when the page is not paired, and does not connect', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.pairing = 'unpaired';

      // Act
      renderApp(client);
      client.emit({ type: 'snapshot', snapshot: aSnapshot() });

      // Assert
      expect(await screen.findByText(/Open Cubo from the tray menu/)).toBeInTheDocument();
    });

    it('says a link that was already used cannot open the office', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.pairing = 'used';

      // Act
      renderApp(client);

      // Assert
      expect(await screen.findByText(/This link was already used/)).toBeInTheDocument();
    });

    it('shows nothing until it knows whether the page is paired', async () => {
      // Arrange
      const client = new FakeOfficeClient();

      // Act
      const { container } = renderApp(client);
      const before = container.childElementCount;
      await flushPromises();

      // Assert
      expect({ before, after: container.childElementCount > 0 }).toEqual({
        before: 0,
        after: true,
      });
    });

    it('connects and opens the office with a key', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      renderApp(client);
      await flushPromises();

      // Act
      act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot() }));

      // Assert
      expect(await screen.findByRole('heading', { name: 'orders-api' })).toBeInTheDocument();
    });

    it('paints the theme and shows the language this browser keeps before it opens', async () => {
      // Arrange
      localStorage.setItem(THEME_KEY, 'dark');
      localStorage.setItem(LANGUAGE_KEY, 'pt-PT');
      const client = new FakeOfficeClient();
      const theme = new FakeThemeEnvironment();

      // Act
      renderApp(client, theme);

      // Assert
      expect({
        dark: theme.classes.has('dark'),
        lang: document.documentElement.lang,
        status: (await screen.findByRole('status')).textContent,
      }).toEqual({ dark: true, lang: 'pt-PT', status: 'A abrir o escritório…' });
    });
  });

  describe('Behavior', () => {
    it('lets go of the office when it closes', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { unmount } = renderApp(client);
      await flushPromises();

      // Act
      unmount();

      // Assert
      expect(client.stopped).toBe(1);
    });
  });
});
