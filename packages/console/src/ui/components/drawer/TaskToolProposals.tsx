import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { lazy, Suspense } from 'react';
import { useSnapshot } from '../../app/OfficeHooks';

// The card loads with the first proposal a task has: most tasks have none.
const ToolProposalCard = lazy(() =>
  import('./ToolProposalCard').then((each) => ({ default: each.ToolProposalCard })),
);

/** The tools this task asked to install, as cards in its conversation, each with where the user's decision stands. */
export function TaskToolProposals({ task }: { task: TaskView }) {
  const { toolProposals } = useSnapshot();
  const asked = toolProposals.filter((proposal) => proposal.taskIds.includes(task.id));
  if (asked.length === 0) return null;
  return (
    <Suspense fallback={null}>
      {asked.map((proposal) => (
        <ToolProposalCard key={proposal.id} proposal={proposal} />
      ))}
    </Suspense>
  );
}
