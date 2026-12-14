import { LoaderCircle, Plus, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { AttentionCenter } from '../../attention/AttentionCenter';
import { CuboMark } from '../../components/brand/CuboMark';
import { CuboWordmark } from '../../components/brand/CuboWordmark';
import { Button } from '../../components/primitives/button';
import { cn } from '../../components/primitives/utils';
import { useDialogs } from '../../dialogs/DialogsContext';
import { CommandPalette } from '../../palette/CommandPalette';
import { useOfficeState } from '../OfficeHooks';
import { useCurrentFloor } from '../useCurrentFloor';
import { useTheme } from '../useTheme';
import { MainNav } from './MainNav';
import { MenuSheet } from './MenuSheet';
import { ProfileMenu } from './ProfileMenu';
import { SlotsPopover } from './SlotsPopover';

export function AppBar() {
  const { t } = useTranslation();
  const { connection, starting } = useOfficeState();
  const { openDialog } = useDialogs();
  const { theme, choose } = useTheme();
  const floor = useCurrentFloor();

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-2 backdrop-blur sm:gap-3 sm:px-4">
      <MenuSheet theme={theme} chooseTheme={choose} />
      <NavLink to="/" className="flex shrink-0 items-center gap-2 pr-2" aria-label={t('app.name')}>
        <CuboMark className="size-7" />
        <CuboWordmark className="hidden h-[1.15rem] w-auto sm:block" />
      </NavLink>
      <MainNav compact className="hidden min-w-0 items-center gap-1 lg:flex" />
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <CommandPalette chooseTheme={choose} />
        {starting.length > 0 && (
          <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
            <span className="sr-only sm:not-sr-only">{t('app.starting', { count: starting.length })}</span>
          </span>
        )}
        <SlotsPopover />
        <span
          role="status"
          className={cn('size-2 rounded-full', connection === 'online' ? 'bg-success' : 'animate-pulse bg-warning')}
          title={connection === 'online' ? t('app.online') : t('app.offline')}
          aria-label={connection === 'online' ? t('app.online') : t('app.offline')}
        />
        <AttentionCenter />
        {floor && (
          <Button
            size="sm"
            aria-label={t('nav.newTask')}
            title={t('nav.newTask')}
            onClick={() => openDialog({ kind: 'newTask', floorId: floor.id })}
          >
            <Plus />
            <span className="hidden xl:inline">{t('nav.newTask')}</span>
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('nav.settings')}
          title={t('nav.settings')}
          onClick={() => openDialog({ kind: 'settings' })}
        >
          <Settings />
          <span className="hidden xl:inline">{t('nav.settings')}</span>
        </Button>
        <ProfileMenu theme={theme} chooseTheme={choose} />
      </div>
    </header>
  );
}
