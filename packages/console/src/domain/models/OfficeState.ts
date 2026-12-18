import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';

export type ConnectionStatus = 'connecting' | 'online' | 'offline';

/** A task the office is still starting: reading it, finding someone for it. It can be cancelled until it settles. */
export type StartingTask = {
  readonly startId: string;
  readonly floorId: string;
  readonly prompt: string;
  readonly target: StartTarget;
  readonly cancelling: boolean;
};

export type StartTarget =
  | { readonly kind: 'auto' }
  | { readonly kind: 'person'; readonly staffId: string }
  | { readonly kind: 'agentType'; readonly agentTypeId: string }
  | { readonly kind: 'skills'; readonly skillIds: string[] };

export type OfficeState = {
  readonly connection: ConnectionStatus;
  readonly snapshot?: OfficeSnapshot;
  readonly transcripts: Readonly<Record<string, readonly TranscriptEntry[]>>;
  readonly starting: readonly StartingTask[];
};

export const INITIAL_STATE: OfficeState = {
  connection: 'connecting',
  transcripts: {},
  starting: [],
};
