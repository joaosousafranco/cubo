import { useInjection } from '@jsfsi-core/ts-react';
import { LoaderCircle, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router-dom';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';

import { AttentionProvider } from '../../components/attention/AttentionCenter';
import { Dialogs } from '../../components/dialogs/Dialogs';
import { Dock } from '../../components/dock/Dock';
import { PersonDrawer } from '../../components/drawer/PersonDrawer';
import { NoticeToasts } from '../../components/notices/NoticeToasts';
import { Toaster } from '../../components/primitives/sonner';
import { restoreLanguage } from '../../i18n/i18n';
import { RememberFloor } from '../LastFloor';
import { useOfficeState } from '../OfficeHooks';
import { useRememberLeaving } from '../useRememberLeaving';
import { AppBar } from './AppBar';
import { Elevator } from './Elevator';
import { FloorDoors, FloorDoorsProvider } from './FloorDoors';
import { InterruptedTasks } from './InterruptedTasks';

export function CenteredMessage({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid h-dvh place-items-center p-8 text-center text-muted-foreground">
      {children}
    </div>
  );
}

/** The frame around every page; it waits for the first snapshot before showing the office. */
export function AppShell() {
  const { t } = useTranslation();
  const { snapshot, connection } = useOfficeState();
  const preferences = useInjection(PreferencesService);
  useRememberLeaving();
  if (!snapshot) {
    return (
      <CenteredMessage>
        <p role="status" className="flex items-center gap-2">
          {connection === 'offline' ? (
            <WifiOff className="size-4" />
          ) : (
            <LoaderCircle className="size-4 animate-spin" />
          )}
          {connection === 'offline' ? t('app.offline') : t('app.loading')}
        </p>
      </CenteredMessage>
    );
  }
  const filled = preferences.seed(snapshot.settings.preferences);
  if (filled.includes('language')) restoreLanguage(preferences.kept('language'));
  return (
    <AttentionProvider>
      <FloorDoorsProvider>
        <RememberFloor />
        <div className="flex h-dvh flex-col bg-background text-foreground">
          <AppBar />
          {connection === 'offline' && (
            <p
              role="alert"
              className="flex items-center justify-center gap-2 bg-warning/20 py-1 text-xs"
            >
              <WifiOff className="size-3" />
              {t('app.offline')}
            </p>
          )}
          <div className="relative flex min-h-0 flex-1">
            {snapshot.floors.length > 0 && <Elevator collapsible className="hidden lg:flex" />}
            <div className="relative flex min-w-0 flex-1 overflow-hidden">
              <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
                <Outlet />
              </main>
              {snapshot.floors.length > 0 && <Dock />}
              <FloorDoors />
            </div>
          </div>
          <PersonDrawer />
          <Dialogs />
          <InterruptedTasks />
          <NoticeToasts />
          <Toaster toastOptions={{ closeButtonAriaLabel: t('toast.dismiss') }} />
        </div>
      </FloorDoorsProvider>
    </AttentionProvider>
  );
}
