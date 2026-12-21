import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { TaskOutcome } from '@cubo/contract/kernel/Review';
import type { DisplayState } from '@cubo/contract/kernel/TaskStates';
import { useInjection } from '@jsfsi-core/ts-react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors, type PersonState } from '../../../domain/models/OfficeSelectors';
import { TaskTree } from '../../../domain/models/TaskTree';
import { useOfficeView } from '../../app/OfficeHooks';
import { cn } from '../primitives/utils';

/** What a badge can say: a task's state, a person's (no task too), or closed work's ending. */
type Shown = PersonState | `ending.${TaskOutcome}`;

const TONE: Record<Shown, string> = {
  needsYou: 'bg-warning/20 text-foreground [&>i]:bg-warning',
  working: 'bg-primary/15 text-foreground [&>i]:bg-primary [&>i]:animate-pulse',
  failed: 'bg-destructive/15 text-destructive [&>i]:bg-destructive',
  queued: 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground/60',
  readyForReview: 'bg-success/15 text-foreground [&>i]:bg-success',
  delivered: 'bg-success/15 text-foreground [&>i]:bg-success',
  stopped: 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground',
  closed: 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground/40',
  noTask: 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground/40',
  'ending.delivered': 'bg-muted text-muted-foreground [&>i]:bg-success',
  'ending.kept': 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground',
  'ending.dropped': 'bg-muted text-muted-foreground [&>i]:bg-muted-foreground/40',
};

/** What a display state shows as: its state, or closed work's ending; closed work without one shows as closed. */
function shownOf(display: DisplayState): Shown {
  if (display.state !== 'closed') return display.state;
  return display.ending ? `ending.${display.ending}` : 'closed';
}

/** The text key of a state, a person's included, or of an ending. */
type StateKey = `state.${PersonState}` | `ending.${TaskOutcome}`;

const isEnding = (shown: Shown): shown is `ending.${TaskOutcome}` => shown.startsWith('ending.');

/** The text key of a state or an ending. */
function keyOf(shown: Shown): StateKey {
  return isEnding(shown) ? shown : `state.${shown}`;
}

/** The text key of where a task stands, as every view names it: its state, or closed work's ending. */
export function stateWords(display: DisplayState): StateKey {
  return keyOf(shownOf(display));
}

/** What a task that needs the user waits for, in words: approve a command, a question, their playbook step, or a message. */
export function needText(
  t: TFunction,
  display: Extract<DisplayState, { state: 'needsYou' }>,
): string {
  return display.need === 'approve'
    ? t('need.approve', { title: display.title })
    : t(`need.${display.need}`);
}

/** Where a task stands in words; one that needs the user also says what for ("Needs you · a question"). */
export function stateText(t: TFunction, display: DisplayState): string {
  const words = t(stateWords(display));
  return display.state === 'needsYou' ? `${words} · ${needText(t, display)}` : words;
}

/** A task's state or ending, or a person's state, in its words on a pill of its colour. */
export function StatusBadge({
  status,
  className,
  title,
  detail,
}: {
  status: Shown;
  className?: string;
  title?: string;
  /** A few words after the state, said in the badge: whom a working task is with, or that a queued one is starting. */
  detail?: string;
}) {
  const { t } = useTranslation();
  return (
    <span
      title={title}
      data-state={status}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium',
        TONE[status],
        className,
      )}
    >
      <i className="size-1.5 rounded-full" aria-hidden />
      {t(keyOf(status))}
      {detail && <span className="font-normal text-muted-foreground">· {detail}</span>}
    </span>
  );
}

const DOT: Record<Shown, string> = {
  needsYou: 'bg-warning',
  working: 'bg-primary animate-pulse',
  failed: 'bg-destructive',
  queued: 'bg-muted-foreground/60',
  readyForReview: 'bg-success',
  delivered: 'bg-success',
  stopped: 'bg-muted-foreground',
  closed: 'bg-muted-foreground/40',
  noTask: 'bg-muted-foreground/40',
  'ending.delivered': 'bg-success/60',
  'ending.kept': 'bg-muted-foreground/40',
  'ending.dropped': 'bg-muted-foreground/40',
};

/** A task's state as a small dot in the colour of its badge, beside a name that says the rest. */
export function StatusDot({ task }: { task: TaskView }) {
  const selectors = useInjection(OfficeSelectors);
  const shown = useOfficeView((snapshot) => shownOf(selectors.displayStateOf(snapshot, task)));
  return (
    <i
      aria-hidden
      data-state={shown}
      className={cn('size-1.5 shrink-0 rounded-full', DOT[shown])}
    />
  );
}

/**
 * A task's state, or closed work's ending, as every view names it. A working task that waits for its colleagues or its
 * lead says with whom: as a tooltip, or, `detailed` (the task view), in the badge; so does a queued task that is starting,
 * and a working one that is finishing or waits for its pull request to merge.
 */
export function TaskStatusBadge({
  task,
  className,
  detailed,
}: {
  task: TaskView;
  className?: string;
  detailed?: boolean;
}) {
  const taskTree = useInjection(TaskTree);
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { shown, names, starting, on } = useOfficeView((snapshot) => {
    const display = selectors.displayStateOf(snapshot, task);
    const parent = selectors.taskById(snapshot, task.parentTaskId);
    const on = display.state === 'working' ? display.on : undefined;
    return {
      shown: shownOf(display),
      names:
        on === 'colleagues'
          ? taskTree.colleaguesAwaited(snapshot, task)
          : on === 'lead' && parent
            ? [taskTree.workerName(snapshot, parent)]
            : [],
      starting: display.state === 'queued' && display.starting === true,
      on,
    };
  });
  const words =
    names.length > 0
      ? t('state.with', { names: names.join(', ') })
      : starting
        ? t('state.starting')
        : on === 'finishing'
          ? t('state.finishing')
          : on === 'merge'
            ? t('state.merging')
            : undefined;
  return (
    <StatusBadge
      status={shown}
      className={className}
      title={words}
      detail={detailed ? words : undefined}
    />
  );
}
