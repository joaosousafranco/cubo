import type { ComponentProps } from 'react';

import { LazyPart } from '../LazyPart';
import { LazySource } from '../LazySource';
import type { ToolProposalCard } from './ToolProposalCard';

// The card loads with the first proposal shown: most tasks and offices have none.
const CARD = new LazySource<ComponentProps<typeof ToolProposalCard>>(
  async () => (await import('./ToolProposalCard')).ToolProposalCard,
);

export function LazyToolProposalCard(props: ComponentProps<typeof ToolProposalCard>) {
  return <LazyPart source={CARD} props={props} />;
}
