import { ClipboardCheck, ExternalLink, Flag, GitPullRequest } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { StaffMemberView, TaskView } from '#shared/contract/OfficeSnapshot';
import { cacheHitRate } from '#shared/kernel/Tokens';

import { personById } from '../../domain/models/Selectors';
import { FINISH_MESSAGE, onItNow } from '../../domain/models/TaskRoom';
import { formatShare, formatTokens, usualRange } from '../../domain/models/Usage';
import { useCommand, useSnapshot } from '../app/OfficeHooks';
import { useDrawer } from '../app/useDrawer';
import { Avatar } from '../components/people/Avatar';
import { TaskStatusBadge } from '../components/people/StatusBadge';
import { Button } from '../components/primitives/button';
import { Switch } from '../components/primitives/switch';
import { cn } from '../components/primitives/utils';

/** Who does what on the task now: its lead, and each colleague on a sub-task, live. */
export function OnItNow({ task, person }: { task: TaskView; person: StaffMemberView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const drawer = useDrawer();
  const subTasks = onItNow(snapshot, task);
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
          const colleague = personById(snapshot, sub.staffId);
          return (
            <li key={sub.id}>
              <button
                type="button"
                aria-label={t('room.openSub', { task: sub.title, name: colleague?.name ?? t('toast.someone') })}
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
export function CacheRate({ cache }: { cache: TaskView['cache'] }) {
  const { t, i18n } = useTranslation();
  const rate = cacheHitRate(cache);
  if (rate === undefined) return null;
  const share = formatShare(rate, i18n.language);
  return (
    <span
      className={cn('tabular-nums', rate < LOW_CACHE && cache!.input >= CACHE_MARK_FROM && 'text-warning')}
      title={t('room.cacheHint', { share, tokens: formatTokens(cache!.input, i18n.language) })}
    >
      {t('room.cache', { share })}
    </span>
  );
}

/** How full the conversation's context is, and the task's tokens against what a finished task of its type usually took. */
export function ContextMeter({ task }: { task: TaskView }) {
  const { t, i18n } = useTranslation();
  const usual = usualRange(useSnapshot(), task.agentTypeId);
  if (!task.usage && task.tokens === undefined) return null;
  const tokens = (count: number) => formatTokens(count, i18n.language);
  const full =
    task.usage && task.usage.size > 0 ? Math.min(100, Math.round((task.usage.used / task.usage.size) * 100)) : 0;
  return (
    <span className="ml-auto flex items-center gap-2 tabular-nums">
      {task.usage && (
        <>
          <div
            role="progressbar"
            aria-label={t('room.context')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={full}
            className="h-1.5 w-16 overflow-hidden rounded-full bg-muted"
          >
            <div
              className={cn('h-full', full >= 80 ? 'bg-destructive' : full >= 60 ? 'bg-warning' : 'bg-primary')}
              style={{ width: `${full}%` }}
            />
          </div>
          <span>{t('drawer.usage', { used: task.usage.used, size: task.usage.size })}</span>
        </>
      )}
      {task.tokens !== undefined && (
        <span className={cn(usual && task.tokens > usual.high * 2 && 'text-warning')}>
          {t('room.tokens', { tokens: tokens(task.tokens) })}
        </span>
      )}
      {usual && (
        <span className="text-muted-foreground">
          {t('room.usually', { low: tokens(usual.low), high: tokens(usual.high) })}
        </span>
      )}
      <CacheRate cache={task.cache} />
    </span>
  );
}

/** Asks the lead to wrap up so the work comes to review; once it did, opens its packet. */
export function FinishButton({ task }: { task: TaskView }) {
  const { t } = useTranslation();
  const run = useCommand();
  if (task.parentTaskId || task.status === 'closed') return null;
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
  if (task.outcome) return line(t(`room.ended.${task.outcome}`));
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
  if (task.review) return line(t('room.inReview'));
  return <WhenDone task={task} person={person} />;
}

/** What happens once the person is done, with the switch that lets the office accept the work on its own. */
function WhenDone({ task, person }: { task: TaskView; person: StaffMemberView }) {
  const { t } = useTranslation();
  const run = useCommand();
  const own = task.finishOnItsOwn === true;
  return (
    <div className="flex items-start gap-2 text-xs text-muted-foreground">
      <Switch
        aria-label={t('finish.label')}
        checked={own}
        onCheckedChange={(on) => void run('tasks.setFinishOnItsOwn', { taskId: task.id, on })}
        className="mt-px scale-90"
      />
      <p>
        <span className="font-medium">{t('room.howItEnds')}</span>{' '}
        {t(own ? 'room.whenDoneOwn' : 'room.whenDone', { name: person.name })}
      </p>
    </div>
  );
}
