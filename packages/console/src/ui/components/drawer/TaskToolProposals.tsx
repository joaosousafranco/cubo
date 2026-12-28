import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useRef } from 'react';
import { useSnapshot } from '../../app/OfficeHooks';
import { DecidedNote, type DecidedSay } from './DecidedNote';
import { LazyToolProposalCard } from './LazyToolProposalCard';

/** The tools this task asked to install, as cards in its conversation, each with where the user's decision stands. */
export function TaskToolProposals({ task }: { task: TaskView }) {
  const { toolProposals } = useSnapshot();
  const decided = useRef<DecidedSay>(null);
  const cards = toolProposals.filter((proposal) => proposal.taskIds.includes(task.id));
  return (
    <>
      {/* Outside the cards, so the words stay when a removed card goes. */}
      <DecidedNote ref={decided} />
      {cards.map((proposal) => (
        <LazyToolProposalCard
          key={proposal.id}
          proposal={proposal}
          onCleared={() => decided.current?.say(proposal.tool, 'cleared')}
        />
      ))}
    </>
  );
}
