import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { ArrowLeft, ChevronDown, ChevronRight, Plus, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useSearchParams } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { type TaskFilter, TaskTree } from '../../../domain/models/TaskTree';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { TaskPanel } from '../../components/drawer/TaskPanel';
import { Avatar } from '../../components/people/Avatar';
import { StatusDot, TaskStatusBadge } from '../../components/people/StatusBadge';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { Tooltip } from '../../components/primitives/tooltip';
import { cn } from '../../components/primitives/utils';
import { RepeatTag } from '../../components/repeat/RepeatBar';
import { PageHeader } from '../PageHeader';
import { AutomationsView } from './AutomationsView';
import { StartingTasks } from './StartingTasks';

const FILTERS: readonly TaskFilter[] = ['all', 'open', 'closed'];

const isFilter = (value: string): value is TaskFilter => FILTERS.some((filter) => filter === value);

function TaskRow({
  task,
  selected,
  onSelect,
  nested = false,
}: {
  task: TaskView;
  selected: string | undefined;
  onSelect: (task: TaskView) => void;
  nested?: boolean;
}) {
  const selectors = useInjection(OfficeSelectors);
  const taskTree = useInjection(TaskTree);
  const snapshot = useSnapshot();
  const person = selectors.personById(snapshot, task.staffId);
  return (
    <button
      type="button"
      aria-current={task.id === selected ? 'true' : undefined}
      onClick={() => onSelect(task)}
      className={cn(
        'flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-accent/50',
        nested && 'ml-10 w-[calc(100%-2.5rem)] py-1.5',
        task.id === selected && 'bg-accent',
      )}
    >
      {person && <Avatar look={person.look} name={person.name} size={nested ? 20 : 26} />}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate', nested ? 'text-xs' : 'text-sm font-medium')}>
          {task.title}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {taskTree.workerName(snapshot, task)}
        </span>
      </span>
      <RepeatTag task={task} />
      <TaskStatusBadge task={task} className="shrink-0" />
    </button>
  );
}

/** A task the user gave and, under it, its sub-tasks, which fold away behind it. */
function TaskEntry({
  task,
  selected,
  onSelect,
}: {
  task: TaskView;
  selected: string | undefined;
  onSelect: (task: TaskView) => void;
}) {
  const taskTree = useInjection(TaskTree);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const [open, setOpen] = useState(true);
  const subs = taskTree.subTasksListed(snapshot, task.id);
  return (
    <div>
      <div className="flex items-center">
        {subs.length > 0 ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-muted-foreground"
            aria-expanded={open}
            aria-label={t(open ? 'tasks.hideSubTasks' : 'tasks.showSubTasks', {
              count: subs.length,
              title: task.title,
            })}
            title={t(open ? 'tasks.hideSubTasks' : 'tasks.showSubTasks', {
              count: subs.length,
              title: task.title,
            })}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronDown /> : <ChevronRight />}
          </Button>
        ) : (
          <span aria-hidden className="size-8 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <TaskRow task={task} selected={selected} onSelect={onSelect} />
        </div>
      </div>
      {open &&
        subs.map((sub) => (
          <TaskRow key={sub.id} task={sub} selected={selected} onSelect={onSelect} nested />
        ))}
    </div>
  );
}

/** One of who worked on a task, as a pill: status, face, name, and the lead's role or the agent type. */
function WorkerPill({
  task,
  lead,
  selected,
  onSelect,
}: {
  task: TaskView;
  lead: boolean;
  selected: string;
  onSelect: (task: TaskView) => void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const taskTree = useInjection(TaskTree);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const person = selectors.personById(snapshot, task.staffId);
  return (
    <button
      type="button"
      aria-current={task.id === selected ? 'true' : undefined}
      onClick={() => onSelect(task)}
      className={cn(
        'flex cursor-pointer items-center gap-2 rounded-full border px-2.5 py-1 text-xs hover:bg-accent',
        lead && 'border-primary/60 bg-primary/10 font-medium hover:bg-primary/15',
        task.id === selected && 'border-primary bg-primary/10',
        lead && task.id === selected && 'bg-primary/20 ring-1 ring-primary',
      )}
      title={task.title}
    >
      <StatusDot status={task.status} />
      {person && <Avatar look={person.look} name={person.name} size={18} />}
      <span>{taskTree.workerName(snapshot, task)}</span>
      <span className="text-muted-foreground">
        {lead ? t('tasks.lead') : selectors.agentTypeById(snapshot, task.agentTypeId)?.title}
      </span>
    </button>
  );
}

/** A colleague done with their sub-task, as a grey face that names them on hover and opens their conversation. */
function DoneFace({
  task,
  selected,
  onSelect,
}: {
  task: TaskView;
  selected: string;
  onSelect: (task: TaskView) => void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const taskTree = useInjection(TaskTree);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const person = selectors.personById(snapshot, task.staffId);
  const name = taskTree.workerName(snapshot, task);
  const type = selectors.agentTypeById(snapshot, task.agentTypeId)?.title ?? task.agentTypeId;
  const chosen = task.id === selected;
  const face = useRef<HTMLButtonElement>(null);

  // The strip is capped and scrolls, so the chosen face is brought into it; only the strip moves, not the page.
  useEffect(() => {
    if (chosen) face.current?.scrollIntoView?.({ block: 'nearest' });
  }, [chosen]);

  return (
    <Tooltip content={`${name} · ${type}`}>
      <button
        ref={face}
        type="button"
        aria-label={`${name}, ${type}, ${t('status.closed')}`}
        aria-current={chosen ? 'true' : undefined}
        onClick={() => onSelect(task)}
        className={cn(
          'group flex cursor-pointer rounded-full p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring',
          chosen && 'ring-2 ring-primary',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'flex transition',
            !person &&
              'size-6 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground',
            !chosen &&
              'opacity-50 grayscale group-hover:opacity-100 group-hover:grayscale-0 group-focus-visible:opacity-100 group-focus-visible:grayscale-0',
          )}
        >
          {person ? (
            <Avatar look={person.look} name={person.name} size={24} />
          ) : (
            name.charAt(0).toUpperCase()
          )}
        </span>
      </button>
    </Tooltip>
  );
}

/**
 * Who worked on the task: its lead first and strong, whatever its status; then, after a chevron, whoever is still on a
 * sub-task, as pills; then whoever is done, as grey faces. Each opens their conversation.
 */
function WhoWorked({
  root,
  selected,
  onSelect,
}: {
  root: TaskView;
  selected: string;
  onSelect: (task: TaskView) => void;
}) {
  const taskTree = useInjection(TaskTree);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { lead, working, done } = taskTree.taskTeam(snapshot, root);
  if (working.length + done.length === 0) return null;
  return (
    <section className="border-b px-5 py-3">
      <h4 className="mb-2 text-xs font-medium text-muted-foreground">{t('tasks.whoWorked')}</h4>
      <ul className="flex max-h-24 flex-wrap items-center gap-2 overflow-y-auto">
        <li data-worker="lead">
          <WorkerPill task={lead} lead selected={selected} onSelect={onSelect} />
        </li>
        <li aria-hidden="true" className="flex">
          <ChevronRight className="size-4 text-muted-foreground" />
        </li>
        {working.map((task) => (
          <li key={task.id} data-worker="working">
            <WorkerPill task={task} lead={false} selected={selected} onSelect={onSelect} />
          </li>
        ))}
        {done.map((task) => (
          <li key={task.id} data-worker="done">
            <DoneFace task={task} selected={selected} onSelect={onSelect} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function TaskDetail({
  task,
  onSelect,
  onBack,
}: {
  task: TaskView;
  onSelect: (task: TaskView) => void;
  onBack: () => void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const root = selectors.taskById(snapshot, task.parentTaskId) ?? task;
  const person = selectors.personById(snapshot, task.staffId);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b px-2 py-1 md:hidden">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft />
          {t('tasks.backToList')}
        </Button>
      </div>
      <WhoWorked root={root} selected={task.id} onSelect={onSelect} />
      {person ? (
        <TaskPanel key={task.id} task={task} person={person} onOpenTask={onSelect} />
      ) : (
        <div className="flex flex-col gap-3 p-5">
          <h3 className="text-sm font-semibold">{task.title}</h3>
          <p className="text-sm text-muted-foreground">
            {t('tasks.waitingFor', {
              type: selectors.agentTypeById(snapshot, task.agentTypeId)?.title ?? task.agentTypeId,
            })}
          </p>
          <p className="rounded-lg border bg-muted/40 p-3 text-sm whitespace-pre-wrap">
            {task.prompt}
          </p>
        </div>
      )}
    </div>
  );
}

/** The floor's tasks in groups, searchable, with the chosen task's conversation and who worked on it beside the list. */
export function TasksPage() {
  const taskTree = useInjection(TaskTree);
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const floor = useCurrentFloor();
  const { openDialog } = useDialogs();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<TaskFilter>('open');
  const [query, setQuery] = useState('');
  if (!floor) return <Navigate to="/" replace />;
  const groups = taskTree.tasksPageList(snapshot, floor.id, filter, query);
  const counts = taskTree.taskFilterCounts(snapshot, floor.id, query);
  const selected = selectors.taskById(snapshot, params.get('selected') ?? undefined);
  const automations = params.get('view') === 'automations';
  const select = (task: TaskView) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('selected', task.id);
      next.delete('view');
      return next;
    });
  const showView = (view: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (view === 'automations') next.set('view', view);
      else next.delete('view');
      return next;
    });
  const backToList = () =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('selected');
      return next;
    });
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('tasks.title')}
        subtitle={t('tasks.subtitle', { floor: floor.name })}
        about={t('tasks.about')}
        actions={
          <>
            <Segmented
              type="single"
              value={automations ? 'automations' : 'tasks'}
              onValueChange={(view) => view && showView(view)}
              aria-label={t('automations.views')}
            >
              <SegmentedItem value="tasks">{t('automations.tasks')}</SegmentedItem>
              <SegmentedItem value="automations">{t('automations.tab')}</SegmentedItem>
            </Segmented>
            <Button onClick={() => openDialog({ kind: 'newTask', floorId: floor.id })}>
              <Plus />
              {t('floor.newTask')}
            </Button>
          </>
        }
      />
      {automations ? (
        <AutomationsView floorId={floor.id} onOpen={select} />
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside
            className={cn(
              'flex w-full flex-col md:max-w-sm md:min-w-72 md:border-r lg:max-w-md',
              selected && 'max-md:hidden',
            )}
          >
            <div className="flex flex-col gap-2 border-b p-3">
              <label className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('tasks.search')}
                  aria-label={t('tasks.search')}
                  className="pl-8"
                />
              </label>
              <Segmented
                type="single"
                value={filter}
                onValueChange={(next) => isFilter(next) && setFilter(next)}
                aria-label={t('tasks.filter')}
                className="self-start"
              >
                {FILTERS.map((value) => (
                  <SegmentedItem key={value} value={value}>
                    {t(`tasks.filters.${value}`)}
                    <span className="min-w-5 rounded-full bg-muted px-1.5 text-center text-[11px] font-semibold text-muted-foreground tabular-nums">
                      {counts[value]}
                    </span>
                  </SegmentedItem>
                ))}
              </Segmented>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              <StartingTasks floorId={floor.id} />
              {groups.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">
                  {t(query.trim() ? 'tasks.noMatch' : 'tasks.empty')}
                </p>
              ) : (
                groups.map(({ group, tasks }) => (
                  <section key={group} aria-label={t(`tasks.groups.${group}`)} className="mb-3">
                    <h3 className="px-3 py-1 text-xs font-medium text-muted-foreground">
                      {t(`tasks.groups.${group}`)} · {tasks.length}
                    </h3>
                    {tasks.map((task) => (
                      <TaskEntry
                        key={task.id}
                        task={task}
                        selected={selected?.id}
                        onSelect={select}
                      />
                    ))}
                  </section>
                ))
              )}
            </div>
          </aside>
          <section
            aria-label={t('tasks.detail')}
            className={cn('flex min-w-0 flex-1 flex-col', !selected && 'max-md:hidden')}
          >
            {selected ? (
              <TaskDetail task={selected} onSelect={select} onBack={backToList} />
            ) : (
              <p className="grid flex-1 place-items-center p-8 text-sm text-muted-foreground">
                {t('tasks.pick')}
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
