import type { PackageManager } from './ToolCatalogue';

/** Where a proposal is: `pending` waits for the user; the others follow from what the user and the install did. */
export const TOOL_PROPOSAL_STATES = [
  'pending',
  'approved',
  'installing',
  'installed',
  'failed',
  'cancelled',
  'skipped',
  'declined',
  'cannot-install',
  'expired',
] as const;
export type ToolProposalState = (typeof TOOL_PROPOSAL_STATES)[number];

/** A tool an agent asks the user to let the office install. */
export type ToolProposal = {
  readonly id: string;
  readonly floorId: string;
  /** The tool's name: a catalogue name, or one checked as a short word. */
  readonly tool: string;
  /** The package id each manager gives it. */
  readonly ids: Readonly<Partial<Record<PackageManager, string>>>;
  /** The agent's own words: shown to the user as the agent's, never as the office's. */
  readonly why: string;
  readonly instead?: string;
  readonly evidence?: string;
  /** Every task that asked for it. */
  readonly taskIds: readonly string[];
  readonly state: ToolProposalState;
  readonly createdAt: string;
  readonly updatedAt: string;
};
