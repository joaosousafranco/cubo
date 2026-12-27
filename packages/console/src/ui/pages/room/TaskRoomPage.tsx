import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { ArrowLeft, Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { TaskPanel } from '../../components/drawer/TaskPanel';
import { queuedText } from '../../components/people/StatusBadge';
import { Button } from '../../components/primitives/button';
import { LazyEventProposalCard } from '../../components/repeat/LazyEventProposalCard';

/** A task still waiting for someone: what it asks, and whom it waits for. */
function Waiting({ task }: { task: TaskView }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const queuedFor = selectors.queuedForOf(useSnapshot(), task);
  return (
    <div className="flex flex-col gap-3 p-6">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Clock className="size-4" />
        {queuedText(t, queuedFor)}
      </p>
      <p className="rounded-lg border bg-muted/40 p-3 text-sm whitespace-pre-wrap">{task.prompt}</p>
    </div>
  );
}

/**
 * The task room as a page: the whole task in one place, its conversation, changes, flow and browser, with the plan pinned,
 * who is on it now and how it ends. Another task of the tree opens in its own room.
 */
export function TaskRoomPage() {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { floorId, taskId } = useParams();
  const snapshot = useSnapshot();
  const navigate = useNavigate();
  const task = selectors.taskById(snapshot, taskId);
  if (!task) return <Navigate to={`/floors/${floorId}/tasks`} replace />;
  const person = selectors.personById(snapshot, task.staffId);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-2 sm:px-6">
        <Button size="sm" variant="ghost" asChild>
          <Link to={`/floors/${task.floorId}/tasks?selected=${task.id}`}>
            <ArrowLeft />
            {t('room.backToTasks')}
          </Link>
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{task.title}</h1>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col">
        {snapshot.eventTriggerProposals
          .filter((proposal) => proposal.taskId === task.id)
          .map((proposal) => (
            <div key={proposal.id} className="border-b p-4">
              <LazyEventProposalCard proposal={proposal} />
            </div>
          ))}
        {person ? (
          <TaskPanel
            key={task.id}
            task={task}
            person={person}
            asPage
            onOpenTask={(other) => void navigate(`/floors/${other.floorId}/tasks/${other.id}`)}
          />
        ) : (
          <Waiting task={task} />
        )}
      </div>
    </div>
  );
}
