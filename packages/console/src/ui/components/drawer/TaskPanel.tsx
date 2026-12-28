import type { StaffMemberView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  Archive,
  ArrowUpToLine,
  Copy,
  CornerLeftUp,
  Files,
  FolderOpen,
  GitBranch,
  Globe,
  History,
  Maximize2,
  MessagesSquare,
  RotateCcw,
  Square,
  Workflow,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { Review } from '../../../domain/models/Review';
import { TaskTree } from '../../../domain/models/TaskTree';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useFloor, useOfficeSelector, useOfficeView } from '../../app/OfficeHooks';
import { canClose, useCloseTask } from '../../app/useCloseTask';
import { useDrawer } from '../../app/useDrawer';
import { useDialogs } from '../dialogs/DialogsContext';
import { TaskStatusBadge } from '../people/StatusBadge';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';
import { Segmented, SegmentedItem } from '../primitives/segmented';
import { NativeSelect } from '../primitives/select';
import { EventHold } from '../repeat/EventHold';
import { RepeatBar } from '../repeat/RepeatBar';
import { CheckingRules } from '../rules/CheckingRules';
import { IntendedChange } from '../spec/IntendedChange';
import { Composer } from './Composer';
import { NeedsQuestions } from './NeedsQuestions';
import { PermissionCard } from './PermissionCard';
import { PlanList } from './PlanList';
import { PlaybookSteps } from './PlaybookSteps';
import { QueuedMessages } from './QueuedMessages';
import { RunModeSelect } from './RunModeSelect';
import { TaskBrowser } from './TaskBrowser';
import { TaskFiles } from './TaskFiles';
import { TaskFlowView } from './TaskFlowView';
import { ContextMeter, FinishButton, HowItEnds, OnItNow, taskMeter } from './TaskRoomParts';
import { TaskScriptProposals } from './TaskScriptProposals';
import { TaskToolProposals } from './TaskToolProposals';
import { TaskTurns } from './TaskTurns';
import { TranscriptEntryView } from './TranscriptEntryView';

const ACTIVE = new Set(['starting', 'working', 'waiting']);
const RESTARTABLE = new Set(['stopped', 'failed']);

function Conversation({ task, person }: { task: TaskView; person: StaffMemberView }) {
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  const store = useInjection(OfficeStore);
  const entries = useOfficeSelector((state) => state.transcripts[task.id]);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void store.openTranscript(task.id);
  }, [store, task.id]);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [entries]);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5"
      aria-live="polite"
    >
      {entries === undefined ? (
        <p className="text-sm text-muted-foreground">{t('drawer.loading')}</p>
      ) : entries.length === 0 && !ACTIVE.has(task.status) ? (
        <p className="text-sm text-muted-foreground">{t('drawer.empty', { name: person.name })}</p>
      ) : (
        entries.map((entry) => <TranscriptEntryView key={entry.id} entry={entry} />)
      )}
      {task.status === 'working' && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          {task.compacting ? t('room.compacting') : t('drawer.working', { name: person.name })}
        </p>
      )}
      {task.failure && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"
        >
          <p>{t('drawer.failed', { message: task.failure.message })}</p>
          {task.failure.reason === 'authentication' && (
            <p className="mt-1 text-muted-foreground">{t('drawer.signInNeeded')}</p>
          )}
          {task.failure.reason === 'model' && (
            <Button
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => openDialog({ kind: 'person', staffId: person.id })}
            >
              {t('drawer.chooseModel')}
            </Button>
          )}
        </div>
      )}
      <CheckingRules task={task} />
      {task.pendingPermission && (
        <PermissionCard
          taskId={task.id}
          request={task.pendingPermission}
          personName={person.name}
        />
      )}
      <TaskScriptProposals task={task} />
      <TaskToolProposals task={task} />
      <NeedsQuestions task={task} personName={person.name} />
      <div ref={end} />
    </div>
  );
}

/** Where the task works: its own worktree on a git floor, its own copy on a floor without git, or the floor's folder, shared. */
function WorkspaceMark({ task }: { task: TaskView }) {
  const { t } = useTranslation();
  const git = useFloor(task.floorId)?.git;
  if (task.worktree) {
    return (
      <span className="inline-flex items-center gap-1 font-mono" title={task.worktree.path}>
        <GitBranch className="size-3.5" />
        {t('drawer.worktree', { branch: task.worktree.branch })}
      </span>
    );
  }
  if (task.copy) {
    return (
      <span className="inline-flex items-center gap-1" title={t('drawer.copyHint')}>
        <Copy className="size-3.5" />
        {t('drawer.copy')}
      </span>
    );
  }
  // A git floor's task gets its worktree when it first starts.
  if (git) return null;
  return (
    <span className="inline-flex items-center gap-1" title={t('drawer.noWorktreeHint')}>
      <FolderOpen className="size-3.5" />
      {t('drawer.noWorktree')}
    </span>
  );
}

/** Where a task came from: the task it is part of, or the task that started it, with a way to open that task. */
function OriginLine({
  task,
  onOpenTask,
}: {
  task: TaskView;
  onOpenTask: (task: TaskView) => void;
}) {
  const taskTree = useInjection(TaskTree);
  const { t } = useTranslation();
  const origin = useOfficeView((snapshot) => taskTree.originOf(snapshot, task));
  if (!origin) return null;
  const source = origin.task;
  const text =
    origin.kind === 'givenByDirector'
      ? t('drawer.givenByDirector', { name: origin.by })
      : !source
        ? t(origin.kind === 'subTask' ? 'drawer.subTaskOfGone' : 'drawer.startedFromGone')
        : origin.kind === 'startedFrom'
          ? t('drawer.startedFrom', { title: source.title })
          : origin.by
            ? t('drawer.subTaskOf', { title: source.title, name: origin.by })
            : t('drawer.subTaskOfTask', { title: source.title });
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground">
      <CornerLeftUp className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">{text}</span>
      {source && (
        <Button
          size="sm"
          variant="link"
          className="h-auto p-0 text-xs"
          onClick={() => onOpenTask(source)}
        >
          {t('drawer.openTheTask')}
        </Button>
      )}
    </p>
  );
}

/**
 * A top-level task's intended change to its floor's spec, collapsed under its plan, with the tally and *changed after
 * approval* in its summary, so both show while it is closed.
 */
function TaskSpecChange({ task }: { task: TaskView }) {
  const { t } = useTranslation();
  const selectors = useInjection(OfficeSelectors);
  const review = useInjection(Review);
  const change = useOfficeView((snapshot) => selectors.specChangeOf(snapshot, task.id));
  if (!change || change.deltas.length === 0) return null;
  const tally = review.scenarioTally(change);
  return (
    <details className="rounded-lg border bg-muted/40 px-3 py-2">
      <summary className="cursor-pointer text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {t('spec.change.heading')}
        {tally.total > 0 &&
          ` · ${t('spec.change.tally', { verified: tally.verified, count: tally.total })}`}
        {change.changedAfterApproval && (
          <Badge variant="warning" className="ml-2 normal-case tracking-normal">
            {t('spec.change.changedAfterApproval')}
          </Badge>
        )}
      </summary>
      <div className="mt-2">
        <IntendedChange change={change} summary={false} />
      </div>
    </details>
  );
}

type TaskPanelProps = {
  readonly task: TaskView;
  readonly person: StaffMemberView;
  /** Opens another task of the tree; the drawer opens it by default. */
  readonly onOpenTask?: (task: TaskView) => void;
  /** Shown as the task room's own page, which needs no way to open it as a page. */
  readonly asPage?: boolean;
};

const PANEL_VIEWS = ['flow', 'conversation', 'turns', 'files', 'browser'] as const;

type PanelView = (typeof PANEL_VIEWS)[number];

const isPanelView = (value: string): value is PanelView =>
  PANEL_VIEWS.some((view) => view === value);

/** The task waits on the user in its conversation: a permission to give, or questions left when its turn ended. */
const waitsOnUser = (task: TaskView): boolean =>
  !!task.pendingPermission || (task.status === 'idle' && (task.needsReply?.length ?? 0) > 0);

/** The flow tells most at a glance; the conversation comes first when the task waits on the user or failed, as both show there. */
const startingView = (task: TaskView): PanelView =>
  task.failure || waitsOnUser(task) ? 'conversation' : 'flow';

/** On a tab other than the conversation, tells the user the person waits on them there, with a way to go. */
function WaitsOnYou({ person, onOpen }: { person: StaffMemberView; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-label={t('drawer.waitsOnYouLabel', { name: person.name })}
      className="flex flex-wrap items-center gap-2 border-b border-warning/40 bg-warning/10 px-4 py-2 text-sm sm:px-5"
    >
      <span className="min-w-0 flex-1">{t('drawer.waitsOnYou', { name: person.name })}</span>
      <Button size="sm" variant="outline" onClick={onOpen}>
        <MessagesSquare />
        {t('drawer.openConversation')}
      </Button>
    </div>
  );
}

/** One task: its controls, its flow, or the conversation so far and where to answer. */
export function TaskPanel({ task, person, onOpenTask, asPage = false }: TaskPanelProps) {
  const officeTools = useInjection(OfficeTools);
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const drawer = useDrawer();
  const navigate = useNavigate();
  const [view, setView] = useState<PanelView>(() => startingView(task));
  const agentType = useOfficeView((snapshot) =>
    selectors.agentTypeById(snapshot, task.agentTypeId),
  );
  const testsInBrowser = !!agentType && officeTools.officeToolsOf(agentType).includes('browser');
  const { close, closing } = useCloseTask();
  const open =
    onOpenTask ?? ((other: TaskView) => drawer.open({ staffId: other.staffId, taskId: other.id }));
  const models = task.controls?.models ?? [];
  const efforts = task.controls?.efforts ?? [];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-3 border-b px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <TaskStatusBadge task={task} detailed />
          <h3
            className="min-w-40 flex-1 text-sm font-semibold text-pretty wrap-anywhere"
            title={task.prompt}
          >
            {task.title}
          </h3>
          {/* The floor director's desk does not stop: it only restarts. */}
          {ACTIVE.has(task.status) && !task.desk && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void run('tasks.stop', { taskId: task.id })}
            >
              <Square />
              {t('drawer.stop')}
            </Button>
          )}
          {RESTARTABLE.has(task.status) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void run('tasks.restart', { taskId: task.id })}
            >
              <RotateCcw />
              {t('drawer.restart')}
            </Button>
          )}
          {task.status === 'queued' && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void run('tasks.prioritise', { taskId: task.id })}
            >
              <ArrowUpToLine />
              {t('drawer.makeNext')}
            </Button>
          )}
          {canClose(task) && (
            <Button size="sm" variant="ghost" disabled={closing} onClick={() => close(task)}>
              <Archive />
              {t('drawer.close')}
            </Button>
          )}
          <FinishButton task={task} />
          {!asPage && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('room.openAsPage')}
              title={t('room.openAsPage')}
              onClick={() => void navigate(`/floors/${task.floorId}/tasks/${task.id}`)}
            >
              <Maximize2 />
            </Button>
          )}
        </div>
        <OriginLine task={task} onOpenTask={open} />
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <WorkspaceMark task={task} />
          <RunModeSelect
            value={task.runMode}
            className="h-8 w-auto text-xs"
            onChange={(runMode) => void run('tasks.setRunMode', { taskId: task.id, runMode })}
          />
          {models.length > 0 && (
            <NativeSelect
              aria-label={t('drawer.model')}
              className="h-8 w-auto text-xs"
              value={task.controls?.currentModelId ?? ''}
              onChange={(event) =>
                void run('tasks.setModel', { taskId: task.id, modelId: event.target.value })
              }
            >
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </NativeSelect>
          )}
          {efforts.length > 0 && (
            <NativeSelect
              aria-label={t('drawer.effort')}
              className="h-8 w-auto text-xs"
              value={task.controls?.currentEffortId ?? ''}
              onChange={(event) =>
                void run('tasks.setEffort', { taskId: task.id, effortId: event.target.value })
              }
            >
              {efforts.map((effort) => (
                <option key={effort.id} value={effort.id}>
                  {effort.name}
                </option>
              ))}
            </NativeSelect>
          )}
          {task.queuedMessages.length > 0 && (
            <span>{t('drawer.queued', { count: task.queuedMessages.length })}</span>
          )}
          <ContextMeter {...taskMeter(task)} />
        </div>
        <PlaybookSteps task={task} />
        <PlanList items={task.plan} />
        <TaskSpecChange task={task} />
        <OnItNow task={task} person={person} />
        <HowItEnds task={task} person={person} />
        <RepeatBar task={task} name={person.name} />
        <EventHold task={task} />
        <Segmented
          type="single"
          value={view}
          onValueChange={(next) => isPanelView(next) && setView(next)}
          aria-label={t('drawer.view')}
          className="self-start"
        >
          <SegmentedItem value="flow">
            <Workflow />
            {t('drawer.flowTab')}
          </SegmentedItem>
          <SegmentedItem value="conversation">
            <MessagesSquare />
            {t('drawer.conversation')}
          </SegmentedItem>
          <SegmentedItem value="turns">
            <History />
            {t('turns.tab')}
          </SegmentedItem>
          <SegmentedItem value="files">
            <Files />
            {t('taskFiles.tab')}
          </SegmentedItem>
          {testsInBrowser && (
            <SegmentedItem value="browser">
              <Globe />
              {t('drawer.browser.tab')}
              {task.status === 'working' && (
                <span
                  role="img"
                  aria-label={t('drawer.browser.live')}
                  className="size-1.5 rounded-full bg-success"
                />
              )}
            </SegmentedItem>
          )}
        </Segmented>
      </div>
      {view !== 'conversation' && waitsOnUser(task) && (
        <WaitsOnYou person={person} onOpen={() => setView('conversation')} />
      )}
      {view === 'flow' ? (
        <TaskFlowView task={task} onOpen={open} />
      ) : view === 'turns' ? (
        <TaskTurns task={task} />
      ) : view === 'files' ? (
        <TaskFiles task={task} />
      ) : view === 'browser' && testsInBrowser ? (
        <TaskBrowser task={task} />
      ) : (
        <>
          <Conversation task={task} person={person} />
          <QueuedMessages task={task} personName={person.name} />
          <Composer task={task} personName={person.name} />
        </>
      )}
    </div>
  );
}
