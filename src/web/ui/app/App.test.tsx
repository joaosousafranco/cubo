import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';

import { OfficeStore } from '../../domain/services/OfficeStore';
import { FakeOfficeClient } from '../../test/FakeOfficeClient';
import { FakeThemeEnvironment } from '../../test/FakeThemeEnvironment';
import { aSnapshot } from '../../test/fixtures';
import i18n from '../i18n/i18n';
import { App } from './App';

describe('App', () => {
  beforeAll(() => i18n.changeLanguage('en'));

  it('explains how to get in when the page has no key', () => {
    // Act
    render(
      <I18nextProvider i18n={i18n}>
        <App store={undefined} theme={new FakeThemeEnvironment()} reload={() => undefined} />
      </I18nextProvider>,
    );

    // Assert
    expect(screen.getByText(/Open Cubo from the link it printed/)).toBeInTheDocument();
  });

  it('opens the office with a store', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const store = new OfficeStore(client);
    store.connect();
    client.emit({ type: 'snapshot', snapshot: aSnapshot() });

    // Act
    render(
      <I18nextProvider i18n={i18n}>
        <App store={store} theme={new FakeThemeEnvironment()} reload={() => undefined} />
      </I18nextProvider>,
    );

    // Assert
    expect(await screen.findByRole('heading', { name: 'orders-api' })).toBeInTheDocument();
  });
});
