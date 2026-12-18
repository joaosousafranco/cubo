import { LoaderCircle, Plus, Settings } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';

import { AttentionCenter } from '../../components/attention/AttentionCenter';
import { CuboMark } from '../../components/brand/CuboMark';
import { CuboWordmark } from '../../components/brand/CuboWordmark';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { CommandPalette } from '../../components/palette/CommandPalette';
import { Button } from '../../components/primitives/button';
import { useOfficeState } from '../OfficeHooks';
import { useCurrentFloor } from '../useCurrentFloor';
import { useTheme } from '../useTheme';
import { MainNav } from './MainNav';
import { MenuSheet } from './MenuSheet';
import { ProfileMenu } from './ProfileMenu';
import { SlotsPopover } from './SlotsPopover';

export function AppBar() {
  const { t } = useTranslation();
  const { starting } = useOfficeState();
  const { openDialog } = useDialogs();
  const { theme, choose } = useTheme();
  const floor = useCurrentFloor();
  const [searching, setSearching] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-2 backdrop-blur sm:gap-3 sm:px-4">
      <MenuSheet
        theme={theme}
        chooseTheme={choose}
        openSearch={() => setSearching(true)}
        triggerRef={menuButton}
      />
      <NavLink to="/" className="flex shrink-0 items-center gap-2 pr-2" aria-label={t('app.name')}>
        <CuboMark className="size-7" />
        <CuboWordmark className="hidden h-[1.15rem] w-auto sm:block" />
      </NavLink>
      <MainNav compact className="hidden min-w-0 items-center gap-1 lg:flex" />
      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
        <CommandPalette
          chooseTheme={choose}
          open={searching}
          onOpenChange={setSearching}
          returnFocusTo={menuButton}
        />
        {/* Always on the page so a screen reader announces the words when they come; sr-only keeps it out of the row. */}
        <span role="status" className="sr-only">
          {starting.length > 0 && t('app.starting', { count: starting.length })}
        </span>
        {starting.length > 0 && (
          // What the eyes see, read above. The words take room the bar has only on the widest screens; below them the
          // spinner says it with a tooltip.
          <span
            aria-hidden
            title={t('app.starting', { count: starting.length })}
            className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground"
          >
            <LoaderCircle className="size-3.5 animate-spin" />
            <span className="hidden 2xl:inline">
              {t('app.starting', { count: starting.length })}
            </span>
          </span>
        )}
        <SlotsPopover />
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
          className="max-sm:hidden"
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
