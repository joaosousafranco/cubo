import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { ChevronDown, Crown, Settings, SquarePlus, UserX } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FloorLeads } from '../../../domain/models/FloorLeads';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/primitives/dropdown-menu';
import { cn } from '../../components/primitives/utils';

/**
 * The floor's slim bar: its name opens the floor's menu, chips say who waits for you and who has no work, and the view
 * switch sits on the right. New task, settings and the rest of the office's actions live in the top bar.
 */
export function FloorBar({
  floor,
  loungeCount,
  children,
}: {
  readonly floor: FloorView;
  readonly loungeCount: number;
  /** The view switch. */
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-2 py-1.5 sm:px-4">
      <FloorMenu floor={floor} loungeCount={loungeCount} />
      <FloorChips floorId={floor.id} />
      <div className="ml-auto shrink-0">{children}</div>
    </div>
  );
}

/** The floor's name as a menu: where it lives, whether it is git, what a floor is, and the floor's own actions. */
function FloorMenu({
  floor,
  loungeCount,
}: {
  readonly floor: FloorView;
  readonly loungeCount: number;
}) {
  const floorLeads = useInjection(FloorLeads);
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  const snapshot = useSnapshot();
  return (
    <DropdownMenu>
      <h1 className="flex max-w-64 min-w-0 sm:max-w-80">
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="min-w-0 shrink text-sm font-semibold"
            title={floor.name}
          >
            <span className="truncate">{floor.name}</span>
            <ChevronDown aria-hidden className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
      </h1>
      <DropdownMenuContent align="start" className="w-80 max-w-[calc(100vw-1rem)]">
        <div className="flex flex-col gap-1 px-2 py-1.5 text-xs text-muted-foreground">
          <p className="font-mono break-all text-foreground">{floor.path}</p>
          <p>
            <Badge variant="outline" title={t(floor.git ? 'floor.gitHint' : 'floor.notGitHint')}>
              {floor.git?.baseBranch
                ? t('floor.gitBranch', { branch: floor.git.baseBranch })
                : t(floor.git ? 'floor.git' : 'floor.notGit')}
            </Badge>
          </p>
          <p className="text-pretty">{t('floor.about')}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openDialog({ kind: 'department', floorId: floor.id })}>
          <SquarePlus aria-hidden />
          {t('floor.addDepartment')}
        </DropdownMenuItem>
        {!floorLeads.leadOf(snapshot, floor.id) && (
          <DropdownMenuItem
            onSelect={() => openDialog({ kind: 'hireDirector', floorId: floor.id })}
          >
            <Crown aria-hidden />
            {t('floor.hireDirector')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => openDialog({ kind: 'floorSettings', floorId: floor.id })}>
          <Settings aria-hidden />
          {t('elevator.settings')}
        </DropdownMenuItem>
        {loungeCount > 0 && (
          <DropdownMenuItem
            variant="destructive"
            title={t('floor.fireLoungeHint', { count: loungeCount })}
            onSelect={() => openDialog({ kind: 'fireLounge', floorId: floor.id })}
          >
            <UserX aria-hidden />
            {t('floor.fireLounge')}
            <Badge variant="secondary" className="ml-auto">
              {loungeCount}
            </Badge>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Who waits for you, what is queued and who has no work, as the floor list counts them, each shown only when there is some. The chip of who has no work opens the
 * firing of everyone in the lounge, which asks before anyone goes.
 */
function FloorChips({ floorId }: { readonly floorId: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  const activity = selectors.floorActivity(useSnapshot(), floorId);
  if (activity.needsYou === 0 && activity.queued === 0 && activity.idle === 0) return null;
  const chip = 'rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap';
  return (
    <ul
      aria-label={t('floor.counts.label')}
      className="flex min-w-0 flex-wrap items-center gap-1.5"
    >
      {activity.needsYou > 0 && (
        <li className={cn(chip, 'bg-warning/20 text-foreground')}>
          {t('floor.counts.needsYou', { count: activity.needsYou })}
        </li>
      )}
      {activity.queued > 0 && (
        <li className={cn(chip, 'bg-muted text-muted-foreground')}>
          {t('floor.counts.queued', { count: activity.queued })}
        </li>
      )}
      {activity.idle > 0 && (
        <li>
          <button
            type="button"
            aria-label={t('floor.counts.idleFire')}
            title={t('floor.counts.idleFire')}
            onClick={() => openDialog({ kind: 'fireLounge', floorId })}
            className={cn(
              chip,
              'bg-muted text-muted-foreground outline-none hover:bg-destructive/15 hover:text-destructive focus-visible:ring-[3px] focus-visible:ring-ring',
            )}
          >
            {t('floor.counts.idle', { count: activity.idle })}
          </button>
        </li>
      )}
    </ul>
  );
}
