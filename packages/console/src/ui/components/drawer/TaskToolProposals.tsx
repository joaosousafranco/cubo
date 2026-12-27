import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useSnapshot } from '../../app/OfficeHooks';
import { LazyToolProposalCard } from './LazyToolProposalCard';

/** The tools this task asked to install, as cards in its conversation, each with where the user's decision stands. */
export function TaskToolProposals({ task }: { task: TaskView }) {
  const { toolProposals } = useSnapshot();
  return toolProposals
    .filter((proposal) => proposal.taskIds.includes(task.id))
    .map((proposal) => <LazyToolProposalCard key={proposal.id} proposal={proposal} />);
}
