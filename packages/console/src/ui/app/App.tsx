import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter } from 'react-router-dom';

import { OfficeStore } from '../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../domain/services/preferences-service/PreferencesService';
import { DialogsProvider } from '../components/dialogs/DialogsContext';
import { DockProvider } from '../components/dock/DockControl';
import { restoreLanguage } from '../i18n/i18n';
import { applyTheme, themeOf } from '../theme/Theme';
import { useThemeEnvironment } from '../theme/ThemeContext';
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
  /** Reloads the page, the way back from the crash screen. */
  readonly reload: () => void;
};

/**
 * The whole web app, painted in the theme and language this browser keeps before it is first shown. Without a key to
 * the office it explains how to get one; with one it connects. When something breaks while the page draws, the crash
 * screen says what and offers to reload.
 */
export function App({ reload }: AppProps) {
  const office = useInjection(OfficeStore);
  const preferences = useInjection(PreferencesService);
  const theme = useThemeEnvironment();
  const access = office.hasAccess();

  useLayoutEffect(() => {
    applyTheme(themeOf(preferences.kept('theme')), theme);
    restoreLanguage(preferences.kept('language'));
  }, [preferences, theme]);

  useEffect(() => (access ? office.connect() : undefined), [office, access]);

  if (!access) return <NoAccess />;
  return (
    <CrashBoundary reload={reload}>
      <BrowserRouter>
        <DialogsProvider>
          <DockProvider>
            <AppRoutes />
          </DockProvider>
        </DialogsProvider>
      </BrowserRouter>
    </CrashBoundary>
  );
}
