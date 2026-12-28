import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { TaskOutcome } from '@cubo/contract/kernel/Review';
import type { DisplayState } from '@cubo/contract/kernel/TaskStates';
import { useInjection } from '@jsfsi-core/ts-react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  OfficeSelectors,
  type PersonState,
  type QueuedFor,
} from '../../../domain/models/OfficeSelectors';
import { type StateDetail, TaskTree } from '../../../domain/models/TaskTree';
import { useOfficeView } from '../../app/OfficeHooks';
import { cutText, oneLine } from '../drawer/cutText';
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
    ? t('need.approve', { title: oneLine(cutText(t, display.title, display.titleCut)) })
    : t(`need.${display.need}`);
}

/** The few words after a state, in the user's language: whom it is with, or that it is starting, finishing or merging. */
export function detailText(t: TFunction, detail: StateDetail): string {
  switch (detail.kind) {
    case 'with':
      return detail.more > 0
        ? t('state.withMore', { name: detail.name, more: detail.more })
        : t('state.with', { name: detail.name });
    case 'starting':
      return t('state.starting');
    case 'finishing':
      return t('state.finishing');
    case 'merging':
      return t('state.merging');
    case 'monitoring':
      return t('state.monitoring');
  }
}

/** Whom a queued task waits for, in words: its person, after their current work, or its type, when a slot opens. */
export function queuedDetail(t: TFunction, queuedFor: QueuedFor): string {
  return 'person' in queuedFor
    ? t('state.queuedPerson', { name: queuedFor.person })
    : t('state.queuedType', { type: queuedFor.type });
}

/**
 * A queued task in words, as every view says it: "Queued · for Grace, after their current work", or "Queued · goes to
 * Software Engineer when a slot opens".
 */
export function queuedText(t: TFunction, queuedFor: QueuedFor): string {
  return `${t('state.queued')} · ${queuedDetail(t, queuedFor)}`;
}

/** What follows a task's state in words: what a task that needs the user waits for, else its detail, when it has one. */
export function moreText(
  t: TFunction,
  display: DisplayState,
  detail?: StateDetail,
): string | undefined {
  if (display.state === 'needsYou') return needText(t, display);
  return detail ? detailText(t, detail) : undefined;
}

/**
 * Where a task stands in words, as every view says it: one that needs the user also says what for ("Needs you · a
 * question"), and one with a detail says it ("Working · with Rui +1").
 */
export function stateText(t: TFunction, display: DisplayState, detail?: StateDetail): string {
  const words = t(stateWords(display));
  const more = moreText(t, display, detail);
  return more ? `${words} · ${more}` : words;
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
  /**
   * A few words after the state, said in the badge: whom a working task is with, what a task needs. They wrap onto more
   * lines rather than being cut off, so they read in full without hovering.
   */
  detail?: string;
}) {
  const { t } = useTranslation();
  return (
    <span
      title={title}
      data-state={status}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium',
        detail && 'flex-wrap gap-y-0 rounded-lg',
        TONE[status],
        className,
      )}
    >
      <i className="size-1.5 shrink-0 rounded-full" aria-hidden />
      <span className="shrink-0">{t(keyOf(status))}</span>
      {detail && (
        <span className="min-w-0 font-normal break-words text-muted-foreground">· {detail}</span>
      )}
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
 * A task's state, or closed work's ending, as every view names it, with what follows it in every view: what a task that
 * needs the user waits for, whom a working one is with, or that it is starting, finishing or merging. As a tooltip, or,
 * `detailed` (the task view and the Tasks list), in the badge.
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
  const { display, detail, queuedFor } = useOfficeView((snapshot) => ({
    display: selectors.displayStateOf(snapshot, task),
    detail: taskTree.stateDetailOf(snapshot, task),
    queuedFor: selectors.queuedForOf(snapshot, task),
  }));
  // A queued task not yet starting says whom it waits for, as the queue on the board does.
  const words =
    display.state === 'queued' && !detail
      ? queuedDetail(t, queuedFor)
      : moreText(t, display, detail);
  return (
    <StatusBadge
      status={shownOf(display)}
      className={className}
      title={words}
      detail={detailed ? words : undefined}
    />
  );
}
