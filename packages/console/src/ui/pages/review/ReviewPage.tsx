import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { DeliveryReport } from '@cubo/contract/kernel/Review';
import { useInjection } from '@jsfsi-core/ts-react';
import { ExternalLink, GitPullRequest, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OUTCOMES, Review } from '../../../domain/models/Review';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useDrawer } from '../../app/useDrawer';
import { useNow } from '../../app/useNow';
import { Avatar } from '../../components/people/Avatar';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { cn } from '../../components/primitives/utils';
import { PageHeader } from '../PageHeader';
import { ReviewPacket } from './ReviewPacket';

const QUEUES = ['waiting', 'following'] as const;

type Queue = (typeof QUEUES)[number];

/** How the week's work ended, in one line. */
function WeekLine() {
  const reviews = useInjection(Review);
  const { t } = useTranslation();
  const week = reviews.thisWeek(useSnapshot(), useNow(60_000));
  return (
    <p className="text-sm text-muted-foreground">
      {t('review.week')}{' '}
      {OUTCOMES.map((outcome) => t(`review.outcomes.${outcome}`, { count: week[outcome] })).join(
        ' · ',
      )}
    </p>
  );
}

function PacketItem({
  task,
  selected,
  onSelect,
}: {
  task: TaskView;
  selected: boolean;
  onSelect: () => void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const person = selectors.personById(useSnapshot(), task.staffId);
  const failed = task.review!.checks.filter((check) => !check.passed).length;
  return (
    <li>
      <button
        type="button"
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
        className={cn(
          'flex w-full cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-left',
          selected ? 'border-primary bg-primary/10' : 'bg-card hover:bg-accent',
        )}
      >
        {person && <Avatar look={person.look} name={person.name} size={28} />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{task.title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {t('review.by', { name: person?.name ?? t('toast.someone') })}
            {task.race && (
              <> · {t('review.race.attempt', { attempt: task.race.attempt, of: task.race.of })}</>
            )}
            {failed > 0 && (
              <span className="text-destructive">
                {' '}
                · {t('review.checksFailed', { count: failed })}
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

const REPORT_TONE = {
  open: 'outline',
  merged: 'outline',
  closed: 'outline',
  pending: 'warning',
  passing: 'success',
  failing: 'destructive',
  green: 'success',
  red: 'destructive',
} as const;

/** What the lead last reported of its pull request: its state, its checks and the next run after the merge. */
function ReportBadges({ report }: { report: DeliveryReport }) {
  const { t } = useTranslation();
  return (
    <ul className="flex flex-wrap items-center gap-1" aria-label={t('review.report.label')}>
      <li>
        <Badge variant={REPORT_TONE[report.state]}>
          {t(`review.report.state.${report.state}`)}
        </Badge>
      </li>
      {report.checks && (
        <li>
          <Badge variant={REPORT_TONE[report.checks]}>
            {t(`review.report.checks.${report.checks}`)}
          </Badge>
        </li>
      )}
      {report.nextRun && (
        <li>
          <Badge variant={REPORT_TONE[report.nextRun]}>
            {t(`review.report.nextRun.${report.nextRun}`)}
          </Badge>
        </li>
      )}
    </ul>
  );
}

/** A pull request the office follows until it is merged and its next run is green. */
function FollowedItem({ task }: { task: TaskView }) {
  const selectors = useInjection(OfficeSelectors);
  const { t, i18n } = useTranslation();
  const person = selectors.personById(useSnapshot(), task.staffId);
  const drawer = useDrawer();
  const following = task.following!;
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-4 py-3">
      <GitPullRequest className="size-4 text-muted-foreground" aria-hidden />
      <div className="flex min-w-48 flex-1 flex-col">
        <span className="text-sm font-medium">{task.title}</span>
        <span className="text-xs text-muted-foreground">
          {t('review.followedBy', { name: person?.name ?? t('toast.someone') })} ·{' '}
          {t('review.since', {
            date: new Date(following.since).toLocaleString(i18n.language, {
              dateStyle: 'short',
              timeStyle: 'short',
            }),
          })}
          {task.worktree && <span className="font-mono"> · {task.worktree.branch}</span>}
        </span>
      </div>
      {following.report && <ReportBadges report={following.report} />}
      {following.url ? (
        <Button size="sm" variant="outline" asChild>
          <a href={following.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink />
            {t('review.openPullRequest')}
          </a>
        </Button>
      ) : (
        <span className="text-xs text-muted-foreground">{t('review.noAddressYet')}</span>
      )}
      {task.status !== 'closed' && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => drawer.open({ staffId: task.staffId, taskId: task.id })}
        >
          {t('attention.openTask')}
        </Button>
      )}
    </li>
  );
}

/**
 * The review desk: packets waiting for you, and the pull requests the office follows until they merge. A packet ships,
 * goes back with comments, stays as a branch, or goes.
 */
export function ReviewPage() {
  const reviews = useInjection(Review);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { run } = useInjection(OfficeStore);
  const [params, setParams] = useSearchParams();
  const waiting = reviews.waitingPackets(snapshot);
  const followed = reviews.followedPullRequests(snapshot);
  const queue: Queue = params.get('queue') === 'following' ? 'following' : 'waiting';
  const selected = waiting.find((task) => task.id === params.get('packet')) ?? waiting[0];
  const set = (changes: Record<string, string>) =>
    setParams((now) => {
      const next = new URLSearchParams(now);
      for (const [key, value] of Object.entries(changes)) next.set(key, value);
      return next;
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={t('review.title')}
        subtitle={t('review.subtitle')}
        about={t('review.about')}
      />
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2 sm:px-6">
        <Segmented
          type="single"
          aria-label={t('review.queues')}
          value={queue}
          onValueChange={(value) => {
            const chosen = QUEUES.find((each) => each === value);
            if (chosen) set({ queue: chosen });
          }}
        >
          <SegmentedItem value="waiting">
            {t('review.waiting')} <span className="tabular-nums">{waiting.length}</span>
          </SegmentedItem>
          <SegmentedItem value="following">
            {t('review.following')} <span className="tabular-nums">{followed.length}</span>
          </SegmentedItem>
        </Segmented>
        <WeekLine />
      </div>
      {queue === 'waiting' ? (
        waiting.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">{t('review.waitingEmpty')}</p>
        ) : (
          <div className="grid min-h-0 flex-1 lg:grid-cols-[18rem_1fr]">
            <ul
              aria-label={t('review.waiting')}
              className="flex flex-col gap-2 overflow-y-auto border-b p-4 lg:border-r lg:border-b-0"
            >
              {waiting.map((task) => (
                <PacketItem
                  key={task.id}
                  task={task}
                  selected={task.id === selected?.id}
                  onSelect={() => set({ packet: task.id })}
                />
              ))}
            </ul>
            <div className="min-h-0 overflow-y-auto p-4 sm:p-6">
              {selected && <ReviewPacket key={selected.id} task={selected} />}
            </div>
          </div>
        )
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-6">
          <div className="flex items-center gap-2">
            <p className="flex-1 text-sm text-muted-foreground">{t('review.followingHint')}</p>
            <Button size="sm" variant="outline" onClick={() => void run('reviews.follow', {})}>
              <RefreshCw />
              {t('review.checkNow')}
            </Button>
          </div>
          {followed.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('review.followingEmpty')}</p>
          ) : (
            <ul aria-label={t('review.following')} className="flex flex-col gap-2">
              {followed.map((task) => (
                <FollowedItem key={task.id} task={task} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
