import type { OfficeSnapshot } from '#shared/contract/OfficeSnapshot';
import type { ServerEvent } from '#shared/contract/ServerEvent';
import type { TranscriptEntry } from '#shared/kernel/Transcript';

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

export const INITIAL_STATE: OfficeState = { connection: 'connecting', transcripts: {}, starting: [] };

export function withStarting(state: OfficeState, start: StartingTask): OfficeState {
  return { ...state, starting: [...state.starting, start] };
}

export function withoutStarting(state: OfficeState, startId: string): OfficeState {
  return { ...state, starting: state.starting.filter((start) => start.startId !== startId) };
}

/** Marks a start as being cancelled; unchanged when it has settled meanwhile. */
export function withCancelling(state: OfficeState, startId: string): OfficeState {
  if (!state.starting.some((start) => start.startId === startId)) return state;
  return {
    ...state,
    starting: state.starting.map((start) => (start.startId === startId ? { ...start, cancelling: true } : start)),
  };
}

export function withConnection(state: OfficeState, connection: ConnectionStatus): OfficeState {
  return state.connection === connection ? state : { ...state, connection };
}

export function applyServerEvent(state: OfficeState, event: ServerEvent): OfficeState {
  switch (event.type) {
    case 'snapshot':
      return { ...state, snapshot: event.snapshot };
    case 'tasks':
      return state.snapshot
        ? { ...state, snapshot: { ...state.snapshot, tasks: mergeById(state.snapshot.tasks, event.tasks) } }
        : state;
    case 'notice': {
      const snapshot = state.snapshot;
      if (!snapshot || snapshot.notices.some((notice) => notice.id === event.notice.id)) return state;
      return { ...state, snapshot: { ...snapshot, notices: [event.notice, ...snapshot.notices] } };
    }
    case 'transcript': {
      const current = state.transcripts[event.taskId];
      if (!current) return state;
      const entries = event.replace ? event.entries : mergeById(current, event.entries);
      return { ...state, transcripts: { ...state.transcripts, [event.taskId]: entries } };
    }
    case 'terminal':
    case 'browser':
      // Terminal output and browser pictures go straight to the pane showing them, not into the state.
      return state;
  }
}

/** Starts following a transcript, so live entries are kept while the full one loads. */
export function followTranscript(state: OfficeState, taskId: string): OfficeState {
  return state.transcripts[taskId] ? state : { ...state, transcripts: { ...state.transcripts, [taskId]: [] } };
}

/** Takes in a loaded transcript; entries that arrived live while it loaded are newer and win. */
export function withLoadedTranscript(
  state: OfficeState,
  taskId: string,
  loaded: readonly TranscriptEntry[],
): OfficeState {
  const live = state.transcripts[taskId] ?? [];
  return { ...state, transcripts: { ...state.transcripts, [taskId]: mergeById(loaded, live) } };
}

function mergeById<T extends { readonly id: string }>(current: readonly T[], changes: readonly T[]): T[] {
  const changed = new Map(changes.map((item) => [item.id, item]));
  const merged = current.map((item) => {
    const update = changed.get(item.id);
    changed.delete(item.id);
    return update ?? item;
  });
  return [...merged, ...changed.values()];
}
