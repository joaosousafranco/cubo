import { useInjection } from '@jsfsi-core/ts-react';
import { Bell } from 'lucide-react';
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Attention, type Decision, type Tone } from '../../../domain/models/Attention';
import { useSnapshot } from '../../app/OfficeHooks';
import { InfoTip } from '../InfoTip';
import { Button } from '../primitives/button';
import { Segmented, SegmentedItem } from '../primitives/segmented';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../primitives/sheet';
import { cn } from '../primitives/utils';
import { DecideList } from './DecideList';
import { NoticeList } from './NoticeList';

const TABS = ['decide', 'updates', 'health'] as const;

type Tab = (typeof TABS)[number];

type AttentionControl = { readonly open: boolean; readonly setOpen: (open: boolean) => void };

const BELL: Record<Tone, { readonly icon: string; readonly badge: string }> = {
  error: { icon: 'text-destructive', badge: 'bg-destructive text-destructive-foreground' },
  warning: { icon: 'text-warning', badge: 'bg-warning text-warning-foreground' },
};

const AttentionContext = createContext<AttentionControl>({ open: false, setOpen: () => undefined });

/** Lets anything in the office open the attention center: the bell, a light over a desk. */
export function AttentionProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const control = useMemo(() => ({ open, setOpen }), [open]);
  return <AttentionContext.Provider value={control}>{children}</AttentionContext.Provider>;
}

export const useAttention = () => useContext(AttentionContext);

/** The Decide tab: what blocks someone, then the work ready for review, worked out only while the tab shows. */
function DecideTab({
  decisions,
  onOpened,
}: {
  decisions: readonly Decision[];
  onOpened: () => void;
}) {
  const attention = useInjection(Attention);
  const snapshot = useSnapshot();
  return (
    <DecideList
      decisions={decisions}
      ready={attention.readyForReview(snapshot)}
      onOpened={onOpened}
    />
  );
}

/**
 * One bell and one queue over whatever you are doing. Decide holds only what blocks someone; Updates are for reading later;
 * Health is the office looking after itself. The bell counts only the decisions waiting, red when a task failed and amber
 * otherwise; each tab keeps its own unread count.
 */
export function AttentionCenter() {
  const attention = useInjection(Attention);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { open, setOpen } = useAttention();
  const [tab, setTab] = useState<Tab>('decide');
  const waiting = attention.decisions(snapshot);
  const updates = snapshot.notices.filter((notice) => !attention.isHealth(notice));
  const health = snapshot.notices.filter((notice) => attention.isHealth(notice));
  const unread = (list: typeof updates) => list.filter((notice) => !notice.read).length;
  const bell = attention.bellOf(waiting);
  const count = bell.decisions;
  const label =
    count > 0
      ? t('attention.open', { what: t('attention.decisions', { count }) })
      : t('attention.openNone');
  const look = bell.tone ? BELL[bell.tone] : undefined;
  const close = () => setOpen(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
        onClick={() => {
          if (waiting.length > 0) setTab('decide');
          setOpen(true);
        }}
        className={cn('relative', look?.icon)}
      >
        <Bell />
        {look && (
          <span
            aria-hidden
            className={cn(
              'absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 text-[10px] leading-4 font-semibold tabular-nums',
              look.badge,
            )}
          >
            {count > 99 ? '99+' : count}
          </span>
        )}
      </Button>
      <SheetContent className="sm:max-w-xl" onOpenAutoFocus={(event) => event.preventDefault()}>
        <div className="flex flex-col gap-3 border-b px-4 pt-4 pb-3">
          <div className="flex items-center gap-1 pr-8">
            <SheetTitle className="text-lg font-semibold">{t('attention.title')}</SheetTitle>
            <InfoTip topic={t('attention.title')}>{t('attention.about')}</InfoTip>
          </div>
          <SheetDescription className="sr-only">{t('attention.about')}</SheetDescription>
          <Segmented
            type="single"
            aria-label={t('attention.tabs')}
            value={tab}
            onValueChange={(value) => {
              const chosen = TABS.find((each) => each === value);
              if (chosen) setTab(chosen);
            }}
            className="self-start"
          >
            <SegmentedItem value="decide">
              {t('attention.decide')}
              {waiting.length > 0 && <span className="tabular-nums">{waiting.length}</span>}
            </SegmentedItem>
            <SegmentedItem value="updates">
              {t('attention.updates')}
              {unread(updates) > 0 && <span className="tabular-nums">{unread(updates)}</span>}
            </SegmentedItem>
            <SegmentedItem value="health">
              {t('attention.health')}
              {unread(health) > 0 && <span className="tabular-nums">{unread(health)}</span>}
            </SegmentedItem>
          </Segmented>
        </div>
        {tab === 'decide' && <DecideTab decisions={waiting} onOpened={close} />}
        {tab === 'updates' && (
          <NoticeList
            notices={updates}
            empty={t('attention.updatesEmpty')}
            label={t('attention.updates')}
            onOpened={close}
          />
        )}
        {tab === 'health' && (
          <NoticeList
            notices={health}
            empty={t('attention.healthEmpty')}
            label={t('attention.health')}
            onOpened={close}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
