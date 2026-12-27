import type { EventTriggerProposalView } from '@cubo/contract/kernel/EventSources';
import { lazy, Suspense } from 'react';

/** Loaded when a proposal is first shown: the initial bundle stays within its budget. */
const EventProposalCard = lazy(async () => ({
  default: (await import('./EventProposalCard')).EventProposalCard,
}));

/** The card of what an agent proposes; nothing to decide with shows until all it would set up does. */
export function LazyEventProposalCard({ proposal }: { proposal: EventTriggerProposalView }) {
  return (
    <Suspense>
      <EventProposalCard proposal={proposal} />
    </Suspense>
  );
}
