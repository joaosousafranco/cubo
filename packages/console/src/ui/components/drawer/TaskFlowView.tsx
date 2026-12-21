import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDot,
  CirclePause,
  Hand,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import {
  type FlowLine,
  type Station,
  type StationState,
  TaskTree,
} from '../../../domain/models/TaskTree';
import { useOfficeView } from '../../app/OfficeHooks';
import { stateText } from '../people/StatusBadge';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';

const STATE_ICON: Record<StationState, typeof Check> = {
  done: Check,
  current: CircleDot,
  yours: Hand,
  stopped: CirclePause,
  todo: Circle,
};

const STATE_TONE: Record<StationState, string> = {
  done: 'border-success/40 bg-success/10',
  current: 'border-primary/50 bg-primary/10',
  yours: 'border-warning/60 bg-warning/15',
  stopped: 'border-muted-foreground/40 bg-muted',
  todo: 'border-dashed text-muted-foreground',
};

/**
 * Where a station stands, in the words every view uses: finished once done, working while under way, still to come; one that
 * waits on the user or stopped says where its line's task stands ("Needs you · send it a message", "Failed").
 */
function useStationWords(station: Station, task: TaskView): string {
  const selectors = useInjection(OfficeSelectors);
  const taskTree = useInjection(TaskTree);
  const { t } = useTranslation();
  const { display, detail } = useOfficeView((snapshot) => ({
    display: selectors.displayStateOf(snapshot, task),
    detail: taskTree.stateDetailOf(snapshot, task),
  }));
  switch (station.state) {
    case 'done':
      return t('flow.state.done');
    case 'current':
      return t('state.working');
    case 'todo':
      return t('flow.state.todo');
    default:
      return stateText(t, display, detail);
  }
}

function StationChip({ station, task }: { station: Station; task: TaskView }) {
  const { t } = useTranslation();
  const Icon = STATE_ICON[station.state];
  const words = useStationWords(station, task);
  const label =
    station.kind === 'plan'
      ? station.label
      : t(`flow.station.${station.kind}`, { name: station.label, count: station.count ?? 0 });
  return (
    <li
      className={cn(
        'flex max-w-56 items-center gap-1.5 rounded-md border px-2 py-1 text-xs',
        STATE_TONE[station.state],
      )}
      title={`${label} · ${words}`}
    >
      <Icon className="size-3.5 shrink-0" aria-label={words} />
      <span className="truncate">{label}</span>
    </li>
  );
}

/** One line of the flow and, under it, the lines of the sub-tasks it handed out; those can fold away. */
function FlowBranch({
  line,
  onOpen,
  branch = false,
  highlight,
}: {
  line: FlowLine;
  onOpen: (task: TaskView) => void;
  /** Whether it hangs from another line: it then draws the elbow that joins it there. */
  branch?: boolean;
  /** The task whose line stands out: the one of the person the tree is shown for. */
  highlight?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const branches = line.children.length > 0;
  return (
    <li
      className={cn(
        'relative',
        branch &&
          'before:absolute before:top-[1.6rem] before:-left-3 before:h-px before:w-3 before:bg-border',
      )}
    >
      <div className="flex items-start gap-1">
        {branches ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className="mt-2.5 shrink-0"
            aria-expanded={open}
            aria-label={t(open ? 'flow.collapse' : 'flow.expand', { name: line.worker })}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronDown /> : <ChevronRight />}
          </Button>
        ) : (
          <span aria-hidden className="size-8 shrink-0" />
        )}
        <button
          type="button"
          onClick={() => onOpen(line.task)}
          aria-current={line.task.id === highlight || undefined}
          className={cn(
            'flex min-w-0 flex-1 cursor-pointer flex-col gap-2 rounded-lg border bg-card p-3 text-left hover:bg-accent/40',
            line.task.id === highlight && 'border-primary ring-1 ring-primary/40',
          )}
        >
          <span className="flex min-w-0 items-center gap-2 text-sm">
            <span className="font-medium">{line.worker}</span>
            <span className="truncate text-muted-foreground">{line.task.title}</span>
          </span>
          <ol className="flex flex-wrap items-center gap-1.5">
            {line.stations.map((station, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: stations have no identity besides their place
              <StationChip key={index} station={station} task={line.task} />
            ))}
          </ol>
          {line.now && (
            <span className="text-xs text-muted-foreground">
              {t('flow.now', { step: line.now })}
            </span>
          )}
        </button>
      </div>
      {branches && open && (
        <ul className="relative mt-2 ml-4 flex flex-col gap-2 border-l pl-3">
          {line.children.map((child) => (
            <FlowBranch
              key={child.task.id}
              line={child}
              onOpen={onOpen}
              branch
              highlight={highlight}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The task as a tree of assembly lines: its person's line at the root, and each sub-task branching from the line that
 * handed it out, each station done, under way, waiting for the user, stopped or still to come. A line opens its
 * conversation; a line's sub-tasks fold away.
 */
export function TaskFlowView({
  task,
  onOpen,
  embedded = false,
  highlight,
}: {
  task: TaskView;
  onOpen: (task: TaskView) => void;
  /** Inside another panel, which scrolls it and names the task: no title, no scrolling of its own. */
  embedded?: boolean;
  /** The task whose line stands out. */
  highlight?: string;
}) {
  const taskTree = useInjection(TaskTree);
  const { t } = useTranslation();
  const flow = useOfficeView((snapshot) => taskTree.taskFlow(snapshot, task, t('flow.you')));
  // Every line has stations: who gave the work, and the review or the report.
  const percent = Math.round((flow.done / flow.total) * 100);
  return (
    <section
      aria-label={embedded ? t('flow.label') : undefined}
      className={cn(
        'flex flex-col gap-4',
        !embedded && 'min-h-0 flex-1 overflow-y-auto p-4 sm:p-5',
      )}
    >
      {!embedded && (
        <header>
          <h4 className="truncate text-sm font-semibold">{task.title}</h4>
        </header>
      )}
      <div>
        <div
          role="progressbar"
          aria-label={t('flow.progress')}
          aria-valuenow={flow.done}
          aria-valuemin={0}
          aria-valuemax={flow.total}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-success transition-all"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {t('flow.stations', { done: flow.done, total: flow.total })}
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        <FlowBranch line={flow.root} onOpen={onOpen} highlight={highlight} />
      </ul>
    </section>
  );
}
