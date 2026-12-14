import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import type { OfficeSnapshot } from '#shared/contract/OfficeSnapshot';

import { OfficeStore } from '../domain/services/OfficeStore';
import { TooltipProvider } from '../ui/components/primitives/tooltip';
import { Dialogs } from '../ui/dialogs/Dialogs';
import { DialogsProvider } from '../ui/dialogs/DialogsContext';
import { DockProvider } from '../ui/dock/DockControl';
import i18n from '../ui/i18n/i18n';
import { IoCContextProvider } from '../ui/ioc/IoC';
import { ThemeEnvironmentProvider } from '../ui/theme/ThemeContext';
import { FakeOfficeClient } from './FakeOfficeClient';
import { FakeThemeEnvironment } from './FakeThemeEnvironment';
import { aSnapshot } from './fixtures';

export type RenderOptions = {
  readonly snapshot?: OfficeSnapshot | null;
  readonly route?: string;
  readonly path?: string;
  readonly client?: FakeOfficeClient;
  readonly theme?: FakeThemeEnvironment;
  /** Pages render the dialogs themselves through the shell; leave them out then. */
  readonly dialogs?: boolean;
};

export const locationSpy = { current: '' };

function LocationSpy() {
  const location = useLocation();
  locationSpy.current = `${location.pathname}${location.search}`;
  return null;
}

export function renderWithOffice(ui: ReactNode, options: RenderOptions = {}) {
  void i18n.changeLanguage('en');
  const client = options.client ?? new FakeOfficeClient();
  const store = new OfficeStore(client);
  store.connect();
  if (options.snapshot !== null) {
    client.status('online');
    client.emit({ type: 'snapshot', snapshot: options.snapshot ?? aSnapshot() });
  }
  const theme = options.theme ?? new FakeThemeEnvironment();
  const user = userEvent.setup();
  const rendered = render(
    <ThemeEnvironmentProvider environment={theme}>
      <IoCContextProvider bindings={[{ type: OfficeStore, instance: store }]}>
        <I18nextProvider i18n={i18n}>
          <TooltipProvider>
            <MemoryRouter initialEntries={[options.route ?? '/']}>
              <DialogsProvider>
                <DockProvider>
                  <LocationSpy />
                  <Routes>
                    <Route path={options.path ?? '*'} element={ui} />
                  </Routes>
                  {options.dialogs !== false && <Dialogs />}
                </DockProvider>
              </DialogsProvider>
            </MemoryRouter>
          </TooltipProvider>
        </I18nextProvider>
      </IoCContextProvider>
    </ThemeEnvironmentProvider>,
  );
  return { ...rendered, client, store, user, theme };
}
