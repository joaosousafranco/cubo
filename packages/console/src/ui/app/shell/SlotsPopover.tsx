import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import type { SlotsView } from '@cubo/contract/contract/Usage';
import { useInjection } from '@jsfsi-core/ts-react';
import { ChartColumn, ChevronDown, Minus, Plus } from 'lucide-react';
import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { type QueuedTask, TokenUsage } from '../../../domain/models/TokenUsage';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { IconButton } from '../../components/IconButton';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/primitives/popover';
import { NativeSelect } from '../../components/primitives/select';
import { Switch } from '../../components/primitives/switch';
import { cn } from '../../components/primitives/utils';
import { useOfficeState, useSnapshot } from '../OfficeHooks';
import { useCurrentFloor } from '../useCurrentFloor';

/** The bounds the office keeps: slots and the hours a person stays after their last task. */
export const MAX_SLOTS = 20;
const MIN_KEEP_HOURS = 2;
const MAX_KEEP_HOURS = 2160;
const DEFAULT_KEEP_HOURS = 48;

type FloorAutoHire = 'office' | 'on' | 'off';

const AUTO_HIRE_VALUE: Record<FloorAutoHire, boolean | null> = {
  office: null,
  on: true,
  off: false,
};

const isAutoHireChoice = (value: string): value is FloorAutoHire =>
  Object.hasOwn(AUTO_HIRE_VALUE, value);

const autoHireChoice = (autoHire: boolean | undefined): FloorAutoHire =>
  autoHire === undefined ? 'office' : autoHire ? 'on' : 'off';

/** The slots as punched holes: one per slot, filled while someone works in it. */
function SlotHoles({ busy, slots }: { busy: number; slots: number }) {
  return (
    <div className="flex flex-wrap gap-1" aria-hidden>
      {Array.from({ length: slots }, (_, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: the holes are positions, nothing else tells them apart
          key={index}
          className={cn(
            'h-4 w-2.5 rounded-[3px] border',
            index < busy ? 'border-primary bg-primary' : 'border-border',
          )}
        />
      ))}
    </div>
  );
}

/** The count the office suggests, why, and the computer behind it; accepting it is the user's call. */
function Suggestion({ view, slots }: { view: SlotsView; slots: number }) {
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const reason =
    view.reason === 'waits'
      ? t('slots.reason.waits', {
          share: tokenUsage.formatShare(view.waitedShare ?? 0, i18n.language),
        })
      : view.reason === 'quiet'
        ? t('slots.reason.quiet', { count: view.usualBusy ?? 0 })
        : t(`slots.reason.${view.reason}`);
  return (
    <div className="flex flex-col gap-2 rounded-md bg-muted/60 p-3 text-sm">
      <p className="font-medium">
        {view.reason === 'learning'
          ? t('slots.noSuggestion')
          : view.suggested === slots
            ? t('slots.suggestedSame')
            : t('slots.suggested', { count: view.suggested })}
      </p>
      <p className="text-xs text-pretty text-muted-foreground">{reason}</p>
      {view.suggested !== slots && view.reason !== 'learning' && (
        <Button
          size="sm"
          className="self-start"
          onClick={() => void run('settings.update', { maxWorking: view.suggested })}
        >
          {t('slots.accept', { count: view.suggested })}
        </Button>
      )}
      <p className="text-xs text-muted-foreground tabular-nums">
        {t('slots.machine', {
          cores: view.machine.cores,
          memory: Math.round(view.machine.memoryGb),
          load: view.machine.load.toFixed(1),
        })}
      </p>
    </div>
  );
}

/** How long the floor keeps people after their last task: committed on leaving the field or Enter, within the bounds. */
function FloorStaffing({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const release = floor.staffing?.release ?? true;
  const saved = floor.staffing?.releaseAfterHours ?? DEFAULT_KEEP_HOURS;
  const [hours, setHours] = useState(String(saved));
  const commit = () => {
    const typed = Math.round(Number(hours)) || saved;
    const next = Math.min(MAX_KEEP_HOURS, Math.max(MIN_KEEP_HOURS, typed));
    setHours(String(next));
    if (next !== saved)
      void run('floors.setStaffing', { floorId: floor.id, releaseAfterHours: next });
  };
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-xs font-medium text-muted-foreground">
        {t('slots.floor', { name: floor.name })}
      </legend>
      <label className="flex items-center justify-between gap-3 text-sm">
        {t('slots.floorAutoHire')}
        <NativeSelect
          className="h-8 w-auto"
          value={autoHireChoice(floor.staffing?.autoHire)}
          onChange={(event) => {
            const choice = event.target.value;
            if (isAutoHireChoice(choice)) {
              void run('floors.setStaffing', {
                floorId: floor.id,
                autoHire: AUTO_HIRE_VALUE[choice],
              });
            }
          }}
        >
          <option value="office">{t('slots.autoHireOffice')}</option>
          <option value="on">{t('slots.autoHireOn')}</option>
          <option value="off">{t('slots.autoHireOff')}</option>
        </NativeSelect>
      </label>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="slots-release" className="text-sm">
          {t('slots.release')}
        </label>
        <Switch
          id="slots-release"
          checked={release}
          onCheckedChange={(on) =>
            void run('floors.setStaffing', { floorId: floor.id, release: on })
          }
        />
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span className={cn(!release && 'text-muted-foreground')}>{t('slots.keepHours')}</span>
        <Input
          type="number"
          min={MIN_KEEP_HOURS}
          max={MAX_KEEP_HOURS}
          disabled={!release}
          value={hours}
          onChange={(event) => setHours(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
          }}
          className="h-8 w-20 tabular-nums"
        />
      </label>
      <p className="text-xs text-pretty text-muted-foreground">{t('slots.releaseHint')}</p>
    </fieldset>
  );
}

function QueueRow({ entry }: { entry: QueuedTask }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { reason } = entry;
  const why =
    reason.kind === 'type'
      ? t('slots.why.type', {
          type: selectors.agentTypeById(snapshot, reason.agentTypeId)?.title ?? reason.agentTypeId,
        })
      : t(`slots.why.${reason.kind}`, {
          name: selectors.personById(snapshot, reason.staffId)?.name ?? t('toast.someone'),
        });
  return (
    <li className="flex flex-col gap-0.5 py-1.5">
      <span className="flex items-center gap-2 text-sm">
        <span className="min-w-0 flex-1 truncate">{entry.task.title}</span>
        {entry.next && <Badge>{t('slots.next')}</Badge>}
      </span>
      <span className="text-xs text-muted-foreground">{why}</span>
    </li>
  );
}

/** Everything about how many work at once, in one place; it scrolls on its own only where `className` says so. */
function SlotsPanel({
  panel,
  className,
}: {
  panel: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const selectors = useInjection(OfficeSelectors);
  const tokenUsage = useInjection(TokenUsage);
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const { run } = useInjection(OfficeStore);
  const floor = useCurrentFloor();
  const slots = snapshot.settings.maxWorking;
  const busy = selectors.peopleWorking(snapshot);
  const queue = tokenUsage.slotQueue(snapshot);
  const [view, setView] = useState<SlotsView | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void store.usage.slots().then(([answer]) => {
      if (live) setView(answer);
    });
    return () => {
      live = false;
    };
  }, [store, slots]);
  const setSlots = (count: number) => void run('settings.update', { maxWorking: count });

  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-labelledby="slots-title"
      className={cn('flex flex-col outline-none', className)}
    >
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="slots-title" className="font-display text-base font-semibold">
            {t('slots.title')}
          </h2>
          <p className="text-xs text-muted-foreground tabular-nums">
            {t('slots.busy', { count: busy })} · {t('slots.waiting', { count: queue.length })}
          </p>
        </div>
        <SlotHoles busy={busy} slots={slots} />
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">{t('slots.count')}</span>
          <span className="flex items-center gap-1">
            <IconButton
              label={t('slots.fewer')}
              disabled={slots <= 1}
              onClick={() => setSlots(slots - 1)}
            >
              <Minus aria-hidden />
            </IconButton>
            <output
              aria-label={t('slots.count')}
              className="w-8 text-center font-semibold tabular-nums"
            >
              {slots}
            </output>
            <IconButton
              label={t('slots.more')}
              disabled={slots >= MAX_SLOTS}
              onClick={() => setSlots(slots + 1)}
            >
              <Plus aria-hidden />
            </IconButton>
          </span>
        </div>
        {view && <Suggestion view={view} slots={slots} />}
      </div>
      <div className="flex flex-col gap-4 border-t p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <label htmlFor="slots-auto-hire" className="text-sm">
              {t('slots.autoHire')}
            </label>
            <p className="text-xs text-pretty text-muted-foreground">{t('slots.autoHireHint')}</p>
          </div>
          <Switch
            id="slots-auto-hire"
            checked={snapshot.settings.autoHire}
            onCheckedChange={(on) => void run('settings.update', { autoHire: on })}
          />
        </div>
        {floor && <FloorStaffing key={floor.id} floor={floor} />}
      </div>
      {queue.length > 0 && (
        <div className="border-t p-4">
          <h3 className="text-xs font-medium text-muted-foreground">{t('slots.queue')}</h3>
          <ol aria-label={t('slots.queue')} className="divide-y">
            {queue.map((entry) => (
              <QueueRow key={entry.task.id} entry={entry} />
            ))}
          </ol>
        </div>
      )}
      <div className="border-t px-4 py-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to="/usage">
            <ChartColumn />
            {t('slots.usage')}
          </Link>
        </Button>
      </div>
    </section>
  );
}

/** The office's connection and how many work out of the limit, as the slots meter shows them. */
function useSlotsMeter() {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { connection } = useOfficeState();
  const working = selectors.peopleWorking(snapshot);
  const limit = snapshot.settings.maxWorking;
  const online = connection === 'online';
  // A limit lowered below the slots in use reads as two numbers, not "5 of 2".
  const over = working > limit;
  return {
    working,
    limit,
    online,
    connectionText: t(online ? 'app.online' : 'app.offline'),
    countText: over ? t('app.overLimit', { working, limit }) : t('app.working', { working, limit }),
    hintText: over
      ? t('app.overLimitHint', { working, limit })
      : t('app.workingHint', { count: working, limit }),
  };
}

function ConnectionDot({ online }: { online: boolean }) {
  return (
    <span
      data-connection={online ? 'online' : 'offline'}
      className={cn(
        'size-2 shrink-0 rounded-full',
        online ? 'bg-success' : 'animate-pulse bg-warning',
      )}
      aria-hidden
    />
  );
}

/** The "2 of 4 slots in use" count in the app bar, with the office's connection as a dot; it opens the slots. */
export function SlotsPopover() {
  const { working, limit, online, connectionText, countText, hintText } = useSlotsMeter();
  const panel = useRef<HTMLElement>(null);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="mr-1 inline-flex items-center gap-2 rounded-md px-2 py-1 text-xs whitespace-nowrap text-muted-foreground tabular-nums outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring max-sm:hidden"
          title={`${connectionText} · ${hintText}`}
        >
          <span className="sr-only">{connectionText}</span>
          <ConnectionDot online={online} />
          <span
            className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-muted sm:block"
            aria-hidden
          >
            <span
              className={cn(
                'block h-full rounded-full',
                working >= limit ? 'bg-warning' : 'bg-primary',
              )}
              style={{ width: `${Math.min(100, (working / Math.max(1, limit)) * 100)}%` }}
            />
          </span>
          <span className="hidden sm:inline">{countText}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[22rem] p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          panel.current?.focus();
        }}
      >
        <SlotsPanel panel={panel} className="max-h-[min(80vh,40rem)] overflow-y-auto" />
      </PopoverContent>
    </Popover>
  );
}

/** The slots meter in the menu, for the phones where the bar has no room for it; it opens the slots in place. */
export function SlotsMenuItem() {
  const { t } = useTranslation();
  const { online, connectionText, countText } = useSlotsMeter();
  const panel = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <>
      <Button
        variant="ghost"
        className="h-auto justify-start py-2 text-left whitespace-normal"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((now) => !now)}
      >
        <ChartColumn />
        <span className="flex min-w-0 flex-1 flex-col">
          <span>{t('slots.title')}</span>
          <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground tabular-nums">
            <ConnectionDot online={online} />
            <span>
              {connectionText} · {countText}
            </span>
          </span>
        </span>
        <ChevronDown className={cn('transition-transform', open && 'rotate-180')} aria-hidden />
      </Button>
      {open && (
        <div id={panelId} className="rounded-md border">
          <SlotsPanel panel={panel} />
        </div>
      )}
    </>
  );
}
