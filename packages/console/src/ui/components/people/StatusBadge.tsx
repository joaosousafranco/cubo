import type { TaskStatusView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors, type PersonStatus } from '../../../domain/models/OfficeSelectors';
import { TaskTree } from '../../../domain/models/TaskTree';
import { useOfficeView } from '../../app/OfficeHooks';
import { cn } from '../primitives/utils';

type Status = PersonStatus | TaskStatusView | 'cancelled' | 'withColleagues';

const TONE: Record<Status, string> = {
  waiting: 'bg-warning/20 text-foreground [&>i]:bg-warning',
  working: 'bg-primary/15 text-foreground [&>i]:bg-primary [&>i]:animate-pulse',
  starting: 'bg-primary/15 text-foreground [&>i]:bg-primary [&>i]:animate-pulse',
  failed: 'bg-destructive/15 text-destructive [&>i]:bg-destructive',
  queued: 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground/60',
  idle: 'bg-success/15 text-foreground [&>i]:bg-success',
  stopped: 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground',
  cancelled: 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground',
  closed: 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground/40',
  free: 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground/40',
  withColleagues: 'bg-primary/10 text-foreground [&>i]:bg-primary/60',
};

export function StatusBadge({
  status,
  className,
  title,
}: {
  status: Status;
  className?: string;
  title?: string;
}) {
  const { t } = useTranslation();
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium',
        TONE[status],
        className,
      )}
    >
      <i className="size-1.5 rounded-full" aria-hidden />
      {t(`status.${status}`)}
    </span>
  );
}

const DOT: Record<TaskStatusView, string> = {
  waiting: 'bg-warning',
  working: 'bg-primary animate-pulse',
  starting: 'bg-primary animate-pulse',
  failed: 'bg-destructive',
  queued: 'bg-muted-foreground/60',
  idle: 'bg-success',
  stopped: 'bg-muted-foreground',
  closed: 'bg-muted-foreground/40',
};

/** A task's status as a small dot in the colour of its badge, beside a name that says the rest. */
export function StatusDot({ status }: { status: TaskStatusView }) {
  return <i aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOT[status])} />;
}

/** A task's status; an idle task whose colleagues still work on its sub-tasks is with them, and says who. */
export function TaskStatusBadge({ task, className }: { task: TaskView; className?: string }) {
  const taskTree = useInjection(TaskTree);
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const names = useOfficeView((snapshot) => taskTree.colleaguesAwaited(snapshot, task));
  if (names.length === 0)
    return <StatusBadge status={selectors.taskChip(task)} className={className} />;
  return (
    <StatusBadge
      status="withColleagues"
      className={className}
      title={t('status.withColleaguesHint', { names: names.join(', ') })}
    />
  );
}

export const STATUS_COLOR: Record<PersonStatus, string> = {
  waiting: 'var(--warning)',
  working: 'var(--primary)',
  failed: 'var(--destructive)',
  queued: 'var(--muted-foreground)',
  idle: 'var(--success)',
  free: 'transparent',
};
