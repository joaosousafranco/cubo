import type { StaffMemberView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { Usage } from '@cubo/contract/kernel/AgentActivity';
import {
  Compaction,
  type CompactionLimit,
  type CompactionReason,
  type CompactionRecord,
  type CompactionSettings,
} from '@cubo/contract/kernel/Compaction';
import { type PromptCache, Tokens } from '@cubo/contract/kernel/Tokens';
import { useInjection } from '@jsfsi-core/ts-react';
import { ClipboardCheck, ExternalLink, Flag, GitPullRequest } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { FINISH_MESSAGE, TaskRoom } from '../../../domain/models/TaskRoom';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useDrawer } from '../../app/useDrawer';
import { NoChecksNote } from '../NoChecksNote';
import { Avatar } from '../people/Avatar';
import { TaskStatusBadge } from '../people/StatusBadge';
import { Button } from '../primitives/button';
import { Popover, PopoverContent, PopoverTrigger } from '../primitives/popover';
import { Switch } from '../primitives/switch';
import { cn } from '../primitives/utils';

/** Who does what on the task now: its lead, and each colleague on a sub-task, live. */
export function OnItNow({ task, person }: { task: TaskView; person: StaffMemberView }) {
  const taskRoom = useInjection(TaskRoom);
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const drawer = useDrawer();
  const subTasks = taskRoom.onItNow(snapshot, task);
  if (subTasks.length === 0) return null;
  return (
    <section aria-label={t('room.onItNow')} className="flex flex-col gap-1.5">
      <h4 className="text-xs font-medium text-muted-foreground">{t('room.onItNow')}</h4>
      <ul className="flex flex-wrap gap-2">
        <li className="flex items-center gap-2 rounded-full border px-2 py-1 text-xs">
          <Avatar look={person.look} name={person.name} size={20} />
          {t('room.leads', { name: person.name })}
        </li>
        {subTasks.map((sub) => {
          const colleague = selectors.personById(snapshot, sub.staffId);
          return (
            <li key={sub.id}>
              <button
                type="button"
                aria-label={t('room.openSub', {
                  task: sub.title,
                  name: colleague?.name ?? t('toast.someone'),
                })}
                onClick={() => drawer.open({ staffId: sub.staffId, taskId: sub.id })}
                className="flex max-w-72 cursor-pointer items-center gap-2 rounded-full border px-2 py-1 text-xs hover:bg-accent"
              >
                {colleague && <Avatar look={colleague.look} name={colleague.name} size={20} />}
                <span className="truncate">
                  {colleague?.name ?? t('toast.someone')} · {sub.title}
                </span>
                <TaskStatusBadge task={sub} className="bg-transparent px-0" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Below this share of input read from the prompt cache, a task with enough input is marked: its turns cost more. */
const LOW_CACHE = 0.5;
const CACHE_MARK_FROM = 20_000;

/** How much of the task's input came from the prompt cache, which costs less; marked when low. */
export function CacheRate({ cache }: { cache: PromptCache | undefined }) {
  const promptCache = useInjection(Tokens);
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const rate = promptCache.cacheHitRate(cache);
  if (rate === undefined) return null;
  const share = tokenUsage.formatShare(rate, i18n.language);
  return (
    <span
      className={cn(
        'tabular-nums',
        rate < LOW_CACHE && cache!.input >= CACHE_MARK_FROM && 'text-warning',
      )}
      title={t('room.cacheHint', {
        share,
        tokens: tokenUsage.formatTokens(cache!.input, i18n.language),
      })}
    >
      {t('room.cache', { share })}
    </span>
  );
}

/** What the context meter shows: a session's context, its compactions and cache, and for a task its tokens. */
export type ContextMeterProps = {
  readonly usage?: Usage;
  readonly compactions?: readonly CompactionRecord[] | undefined;
  readonly cache?: PromptCache;
  /** A task's tokens, against what a finished task of its type usually took. */
  readonly tokens?: number;
  readonly agentTypeId?: string;
};

/** The meter's view of a task. */
export function taskMeter(task: TaskView): ContextMeterProps {
  return {
    ...(task.usage ? { usage: task.usage } : {}),
    ...(task.compactions ? { compactions: task.compactions } : {}),
    ...(task.cache ? { cache: task.cache } : {}),
    ...(task.tokens !== undefined ? { tokens: task.tokens } : {}),
    agentTypeId: task.agentTypeId,
  };
}

const LIMITS: readonly {
  readonly reason: CompactionReason;
  readonly limit: (settings: CompactionSettings) => CompactionLimit;
}[] = [
  { reason: 'between-turns', limit: (settings) => settings.betweenTurns },
  { reason: 'mid-turn', limit: (settings) => settings.midTurn },
];

/**
 * How full the conversation's context is, with ticks where the office compacts it, and, for a task, its tokens against
 * what a finished task of its type usually took. Opening the bar lists the office's compactions.
 */
export function ContextMeter({
  usage,
  compactions = [],
  cache,
  tokens: spent,
  agentTypeId,
}: ContextMeterProps) {
  const compaction = useInjection(Compaction);
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const snapshot = useSnapshot();
  const usual = agentTypeId ? tokenUsage.usualRange(snapshot, agentTypeId) : undefined;
  if (!usage && spent === undefined) return null;
  const tokens = (count: number) => tokenUsage.formatTokens(count, i18n.language);
  const full = compaction.contextFill(usage) ?? 0;
  return (
    <span className="ml-auto flex items-center gap-2 tabular-nums">
      {usage && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t('room.contextHistory')}
              className="flex cursor-pointer items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div
                role="progressbar"
                aria-label={t('room.context')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={full}
                className="relative h-1.5 w-16 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className={cn(
                    'h-full',
                    full >= 80 ? 'bg-destructive' : full >= 60 ? 'bg-warning' : 'bg-primary',
                  )}
                  style={{ width: `${full}%` }}
                />
                {usage.size > 0 &&
                  LIMITS.map(({ reason, limit }) => {
                    const at = compaction.effectiveLimit(
                      limit(snapshot.settings.compaction),
                      usage.size,
                    );
                    return at === undefined ? null : (
                      <span
                        key={reason}
                        data-limit={reason}
                        className="absolute top-0 h-full w-px bg-foreground/70"
                        style={{ left: `${Math.round((at / usage.size) * 100)}%` }}
                      />
                    );
                  })}
              </div>
              <span>{t('drawer.usage', { used: usage.used, size: usage.size })}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent aria-label={t('room.contextHistory')} className="w-72 text-xs">
            <CompactionHistory compactions={compactions} />
            <CacheRate cache={cache} />
          </PopoverContent>
        </Popover>
      )}
      {spent !== undefined && (
        <span className={cn(usual && spent > usual.high * 2 && 'text-warning')}>
          {t('room.tokens', { tokens: tokens(spent) })}
        </span>
      )}
      {usual && (
        <span className="text-muted-foreground">
          {t('room.usually', { low: tokens(usual.low), high: tokens(usual.high) })}
        </span>
      )}
      <CacheRate cache={cache} />
    </span>
  );
}

/** The office's compactions of a context, newest first: when, why, and how much smaller it got. */
function CompactionHistory({ compactions }: { compactions: readonly CompactionRecord[] }) {
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const tokens = (count: number) => tokenUsage.formatTokens(count, i18n.language);
  const time = new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' });
  if (compactions.length === 0)
    return <p className="mb-2 text-muted-foreground">{t('room.noCompactions')}</p>;
  const outcome = (record: CompactionRecord) => {
    if (record.failed) return t('room.compactionFailed');
    if (record.after === undefined) return t('room.compactionUnknown');
    return `${tokens(record.before)} → ${tokens(record.after)}`;
  };
  return (
    <ul className="mb-2 flex flex-col gap-1">
      {[...compactions].reverse().map((record) => (
        <li key={record.at} className="tabular-nums">
          {[
            time.format(new Date(record.at)),
            t(`room.compactionReason.${record.reason}`),
            outcome(record),
          ].join(' · ')}
        </li>
      ))}
    </ul>
  );
}

/** Asks the lead to wrap up so the work comes to review; once it did, opens its packet. */
export function FinishButton({ task }: { task: TaskView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  // The floor director's desk never finishes into a packet: the director routes the work, and never builds it.
  if (task.parentTaskId || task.desk || task.status === 'closed') return null;
  if (task.review) {
    return (
      <Button size="sm" asChild>
        <Link to={`/review?packet=${task.id}`}>
          <ClipboardCheck />
          {t('room.review')}
        </Link>
      </Button>
    );
  }
  if (task.status !== 'idle' || task.following) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => void run('tasks.send', { taskId: task.id, text: FINISH_MESSAGE })}
    >
      <Flag />
      {t('room.finish')}
    </Button>
  );
}

/** How the task ends: its packet in review, a pull request followed until it merges, or how it ended. */
export function HowItEnds({ task, person }: { task: TaskView; person: StaffMemberView }) {
  const { t } = useTranslation();
  if (task.parentTaskId) return null;
  const line = (children: React.ReactNode) => (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span className="font-medium">{t('room.howItEnds')}</span> {children}
    </p>
  );
  if (task.outcome) return line(t(`ending.${task.outcome}`));
  if (task.following) {
    return line(
      <>
        <GitPullRequest className="size-3.5" />
        {t('room.followed')}
        {task.following.url && (
          <a
            href={task.following.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline"
          >
            {t('review.openPullRequest')}
            <ExternalLink className="size-3" />
          </a>
        )}
      </>,
    );
  }
  if (task.review) {
    // A packet the office ran no check on stayed for the user however the task was set to end: say why.
    if (task.finishOnItsOwn && task.review.checks.length === 0) {
      return (
        <div className="flex flex-col gap-1">
          {line(t('state.readyForReview'))}
          <NoChecksNote floorId={task.floorId} force />
        </div>
      );
    }
    return line(t('state.readyForReview'));
  }
  return <WhenDone task={task} person={person} />;
}

/** What happens once the person is done, with the switch that lets the office accept the work on its own. */
function WhenDone({ task, person }: { task: TaskView; person: StaffMemberView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const own = task.finishOnItsOwn === true;
  return (
    <div className="flex items-start gap-2 text-xs text-muted-foreground">
      <Switch
        aria-label={t('finish.label')}
        checked={own}
        onCheckedChange={(on) => void run('tasks.setFinishOnItsOwn', { taskId: task.id, on })}
        className="mt-px scale-90"
      />
      <div className="flex flex-col gap-1">
        <p>
          <span className="font-medium">{t('room.howItEnds')}</span>{' '}
          {t(own ? 'room.whenDoneOwn' : 'room.whenDone', { name: person.name })}
        </p>
        {own && <NoChecksNote floorId={task.floorId} agentTypeId={person.agentTypeId} />}
      </div>
    </div>
  );
}
