import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import type { BindingType } from '@jsfsi-core/ts-react';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { LocalStore } from '../src/adapters/local-store/LocalStore';
import { OfficeStateChanges } from '../src/domain/models/OfficeStateChanges';
import { SnapshotSharing } from '../src/domain/models/SnapshotSharing';
import { OfficeStore } from '../src/domain/services/office-store/OfficeStore';
import { PreferencesService } from '../src/domain/services/preferences-service/PreferencesService';
import { AppProviders } from '../src/ui/app/AppProviders';
import { Dialogs } from '../src/ui/components/dialogs/Dialogs';
import { DialogsProvider } from '../src/ui/components/dialogs/DialogsContext';
import { DockProvider } from '../src/ui/components/dock/DockControl';
import { AppBindingsOverrides } from './app-bindings-overrides';
import { FakeBrowserStreams } from './FakeBrowserStreams';
import { FakeFramePainter } from './FakeFramePainter';
import { FakeOfficeClient } from './FakeOfficeClient';
import { FakeThemeEnvironment } from './FakeThemeEnvironment';
import { aSnapshot } from './fixtures';

export type RenderOptions = {
  readonly snapshot?: OfficeSnapshot | null;
  readonly route?: string;
  readonly path?: string;
  readonly client?: FakeOfficeClient;
  readonly theme?: FakeThemeEnvironment;
  /** The browser tabs' live views and what draws their pictures; fakes unless given. */
  readonly streams?: FakeBrowserStreams;
  readonly painter?: FakeFramePainter;
  /** Pages render the dialogs themselves through the shell; leave them out then. */
  readonly dialogs?: boolean;
  /** Services the test binds itself, over the office and the preferences this render binds. */
  readonly overrides?: readonly BindingType<unknown>[];
};

export const locationSpy = { current: '' };

function LocationSpy() {
  const location = useLocation();
  locationSpy.current = `${location.pathname}${location.search}`;
  return null;
}

/**
 * Renders a part of the console as the app does, through AppProviders: the office over a fake client (its snapshot
 * already in, unless `snapshot` is null) and the preferences over this browser's storage, quiet towards the office.
 */
export function renderWithOffice(ui: ReactNode, options: RenderOptions = {}) {
  const client = options.client ?? new FakeOfficeClient();
  const streams = options.streams ?? new FakeBrowserStreams();
  const painter = options.painter ?? new FakeFramePainter();
  const store = new OfficeStore(
    client,
    new OfficeStateChanges(new SnapshotSharing()),
    streams,
    painter,
  );
  store.connect();
  if (options.snapshot !== null) {
    client.status('online');
    client.emit({ type: 'snapshot', snapshot: options.snapshot ?? aSnapshot() });
  }
  const preferences = new PreferencesService(new LocalStore(localStorage), new FakeOfficeClient());
  const theme = options.theme ?? new FakeThemeEnvironment();
  const user = userEvent.setup();
  const bindings = AppBindingsOverrides({
    overrides: [
      ...(options.overrides ?? []),
      { type: OfficeStore, instance: store },
      { type: PreferencesService, instance: preferences },
    ],
  });
  const rendered = render(
    <AppProviders bindings={bindings} theme={theme}>
      <MemoryRouter initialEntries={[options.route ?? '/']}>
        <DialogsProvider>
          <DockProvider>
            <LocationSpy />
            <Routes>
              <Route path={options.path ?? '*'} element={ui} />
              {options.path !== undefined && <Route path="*" element={null} />}
            </Routes>
            {options.dialogs !== false && <Dialogs />}
          </DockProvider>
        </DialogsProvider>
      </MemoryRouter>
    </AppProviders>,
  );
  return { ...rendered, client, store, user, theme, preferences, streams, painter };
}
