import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { ArrowUpToLine, ClipboardPlus, Clock, Pencil, UserMinus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FloorLeads } from '../../../domain/models/FloorLeads';
import { ModelChoices } from '../../../domain/models/ModelChoices';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { PersonContexts } from '../../../domain/models/PersonContexts';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useDrawer } from '../../app/useDrawer';
import { useDialogs } from '../dialogs/DialogsContext';
import { Avatar } from '../people/Avatar';
import { ContextSummary } from '../people/ContextSummary';
import { LeadBadge, LeadSeat } from '../people/LeadSeat';
import { PersonAsk, PersonRecord } from '../people/PersonCard';
import { leavesIn } from '../people/ReleaseCountdown';
import { TaskStatusBadge } from '../people/StatusBadge';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../primitives/sheet';
import { cn } from '../primitives/utils';
import { TaskPanel } from './TaskPanel';

/** A person and their work, opened from anywhere in the office. */
export function PersonDrawer() {
  const selectors = useInjection(OfficeSelectors);
  const modelChoices = useInjection(ModelChoices);
  const personContexts = useInjection(PersonContexts);
  const floorLeads = useInjection(FloorLeads);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const drawer = useDrawer();
  const { openDialog } = useDialogs();
  const opened = selectors.taskById(snapshot, drawer.taskId);
  // A task opened without its person follows it to whoever takes it.
  const person = selectors.personById(snapshot, drawer.staffId ?? opened?.staffId);
  if (!person) return opened && !opened.staffId ? <QueuedTaskSheet task={opened} /> : null;

  const tasks = selectors.openTasksOf(snapshot, person.id);
  const selected =
    selectors.taskById(snapshot, drawer.taskId) ?? selectors.currentTaskOf(snapshot, person.id);
  const department = selectors
    .floorById(snapshot, person.floorId)
    ?.departments.find((d) => d.id === person.departmentId);
  const leaves = leavesIn(selectors, person.releaseAt, t);
  const harness = selectors.harnessById(
    snapshot,
    selectors.agentTypeById(snapshot, person.agentTypeId)?.harnessId,
  );
  const model = person.modelId
    ? modelChoices.modelName(person.modelId, harness, (tier) => t(`models.tier.${tier}`))
    : undefined;
  const modelMissing = modelChoices.isModelMissing(person.modelId, harness);
  const effort = person.effort ? modelChoices.effortName(person.effort, harness) : undefined;
  const oneTask = selectors.hereForOneTask(snapshot, person);
  const context = personContexts.personContext(snapshot, person);
  // Work for the floor's director goes to their desk, as a message: the office sends it there.
  const giveTask = floorLeads.isLead(snapshot, person) ? t('lead.message') : t('drawer.giveTask');

  return (
    <Sheet open onOpenChange={(open) => !open && drawer.close()}>
      <SheetContent aria-describedby={undefined} className="lg:max-w-[60vw]">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-4 pr-12 sm:px-5">
          <Avatar look={person.look} name={person.name} size={52} />
          <div className="min-w-40 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <SheetTitle className="truncate font-display text-lg font-semibold">
                {person.name}
              </SheetTitle>
              {floorLeads.isLead(snapshot, person) && <LeadBadge />}
            </div>
            <SheetDescription className="truncate text-sm text-muted-foreground">
              {selectors.agentTypeById(snapshot, person.agentTypeId)?.title}
              {department ? ` · ${department.name}` : ''}
            </SheetDescription>
            {model && (
              <p className="truncate text-xs text-muted-foreground">
                {t('drawer.personModel', { model })}
              </p>
            )}
            {effort && (
              <p className="truncate text-xs text-muted-foreground">
                {t('drawer.personEffort', { effort })}
              </p>
            )}
            {context && (
              <div className="mt-2 max-w-sm">
                <ContextSummary context={context} />
              </div>
            )}
            {(person.autoHired || oneTask || leaves) && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {person.autoHired && <Badge variant="secondary">{t('drawer.autoHired')}</Badge>}
                {oneTask && (
                  <Badge variant="outline" title={t('drawer.oneTaskHint')}>
                    {t('drawer.oneTask')}
                  </Badge>
                )}
                {leaves && (
                  <span className="text-xs text-muted-foreground">
                    {t('floor.withoutWork', { time: leaves })}
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="flex gap-1 max-sm:w-full max-sm:justify-end">
            <Button
              size="sm"
              onClick={() =>
                openDialog({ kind: 'newTask', floorId: person.floorId, staffId: person.id })
              }
            >
              <ClipboardPlus />
              {giveTask}
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('drawer.edit')}
              onClick={() => openDialog({ kind: 'person', staffId: person.id })}
            >
              <Pencil />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('drawer.fire')}
              onClick={() => openDialog({ kind: 'fire', staffId: person.id })}
            >
              <UserMinus />
            </Button>
          </div>
        </header>
        {modelMissing && (
          <div
            role="alert"
            className="flex items-center gap-2 border-b bg-destructive/10 px-5 py-2 text-xs"
          >
            <span className="flex-1">{t('drawer.modelMissing', { model: person.modelId })}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => openDialog({ kind: 'person', staffId: person.id })}
            >
              {t('drawer.chooseModel')}
            </Button>
          </div>
        )}
        {tasks.length > 1 && (
          <nav
            aria-label={t('drawer.tasks')}
            className="flex gap-2 overflow-x-auto border-b px-5 py-2"
          >
            {tasks.map((task) => (
              <button
                key={task.id}
                type="button"
                aria-current={task.id === selected?.id ? 'true' : undefined}
                onClick={() => drawer.open({ staffId: person.id, taskId: task.id })}
                className={cn(
                  'flex max-w-56 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-xs',
                  task.id === selected?.id ? 'border-primary bg-primary/10' : 'hover:bg-accent',
                )}
              >
                <TaskStatusBadge task={task} className="px-0 bg-transparent" />
                <span className="truncate">{task.title}</span>
              </button>
            ))}
          </nav>
        )}
        {selected ? (
          <TaskPanel key={selected.id} task={selected} person={person} />
        ) : (
          <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-5">
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-muted-foreground">
                {t('drawer.noTasks', { name: person.name })}
              </p>
              <Button
                onClick={() =>
                  openDialog({ kind: 'newTask', floorId: person.floorId, staffId: person.id })
                }
              >
                <ClipboardPlus />
                {giveTask}
              </Button>
            </div>
            <PersonRecord person={person} />
            <LeadSeat person={person} />
            <div className="rounded-lg border p-3">
              <PersonAsk person={person} />
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** A task that waits in the queue for the first free person of its type. */
function QueuedTaskSheet({ task }: { task: TaskView }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const drawer = useDrawer();
  const { run } = useInjection(OfficeStore);
  const type = selectors.agentTypeById(snapshot, task.agentTypeId)?.title ?? task.agentTypeId;
  return (
    <Sheet open onOpenChange={(open) => !open && drawer.close()}>
      <SheetContent aria-describedby={undefined}>
        <header className="flex items-center gap-4 border-b px-5 py-4 pr-12">
          <div className="grid size-13 place-items-center rounded-full bg-muted text-muted-foreground">
            <Clock />
          </div>
          <div className="min-w-0 flex-1">
            <SheetTitle className="truncate font-display text-lg font-semibold">
              {task.title}
            </SheetTitle>
            <SheetDescription className="truncate text-sm text-muted-foreground">
              {t('drawer.queuedTask')} · {t('tasks.waitingFor', { type })}
            </SheetDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void run('tasks.prioritise', { taskId: task.id })}
          >
            <ArrowUpToLine />
            {t('drawer.makeNext')}
          </Button>
          {!task.desk && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void run('tasks.close', { taskId: task.id })}
            >
              <X />
              {t('drawer.close')}
            </Button>
          )}
        </header>
        <div className="flex flex-col gap-3 overflow-auto p-5">
          <p className="text-sm text-muted-foreground">{t('drawer.queuedHint', { type })}</p>
          <p className="rounded-lg border bg-muted/40 p-3 text-sm whitespace-pre-wrap">
            {task.prompt}
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
