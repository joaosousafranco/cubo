import { useTranslation } from 'react-i18next';
import { BrowserRouter } from 'react-router';

import { OfficeStore } from '../../domain/services/OfficeStore';
import { TooltipProvider } from '../components/primitives/tooltip';
import { DialogsProvider } from '../dialogs/DialogsContext';
import { DockProvider } from '../dock/DockControl';
import { IoCContextProvider } from '../ioc/IoC';
import type { ThemeEnvironment } from '../theme/Theme';
import { ThemeEnvironmentProvider } from '../theme/ThemeContext';
import { AppRoutes } from './AppRoutes';
import { CenteredMessage } from './shell/AppShell';
import { CrashBoundary } from './shell/CrashScreen';

function NoAccess() {
  const { t } = useTranslation();
  return (
    <CenteredMessage>
      <p className="max-w-md">{t('app.noToken')}</p>
    </CenteredMessage>
  );
}

type AppProps = {
  readonly store: OfficeStore | undefined;
  readonly theme: ThemeEnvironment;
  /** Reloads the page, the way back from the crash screen. */
  readonly reload: () => void;
};

/**
 * The whole web app; without a store there is no key to the office, so it explains how to get one. When something breaks
 * while the page draws, the crash screen says what and offers to reload.
 */
export function App({ store, theme, reload }: AppProps) {
  if (!store) return <NoAccess />;
  return (
    <CrashBoundary reload={reload}>
      <ThemeEnvironmentProvider environment={theme}>
        <IoCContextProvider bindings={[{ type: OfficeStore, instance: store }]}>
          <TooltipProvider>
            <BrowserRouter>
              <DialogsProvider>
                <DockProvider>
                  <AppRoutes />
                </DockProvider>
              </DialogsProvider>
            </BrowserRouter>
          </TooltipProvider>
        </IoCContextProvider>
      </ThemeEnvironmentProvider>
    </CrashBoundary>
  );
}
