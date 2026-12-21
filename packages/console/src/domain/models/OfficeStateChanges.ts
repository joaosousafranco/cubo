import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';

import type { ConnectionStatus, OfficeState, StartingTask } from './OfficeState';
import type { SnapshotSharing } from './SnapshotSharing';

/**
 * How the office's state changes: starts, the connection, server events and transcripts. A snapshot from the server keeps
 * every slice and entity that did not change, so what reads only those is not drawn again.
 */
export class OfficeStateChanges {
  constructor(private readonly sharing: SnapshotSharing) {}

  withStarting(state: OfficeState, start: StartingTask): OfficeState {
    return { ...state, starting: [...state.starting, start] };
  }

  withoutStarting(state: OfficeState, startId: string): OfficeState {
    return { ...state, starting: state.starting.filter((start) => start.startId !== startId) };
  }

  /** Marks a start as being cancelled; unchanged when it has settled meanwhile. */
  withCancelling(state: OfficeState, startId: string): OfficeState {
    if (!state.starting.some((start) => start.startId === startId)) return state;
    return {
      ...state,
      starting: state.starting.map((start) =>
        start.startId === startId ? { ...start, cancelling: true } : start,
      ),
    };
  }

  withConnection(state: OfficeState, connection: ConnectionStatus): OfficeState {
    return state.connection === connection ? state : { ...state, connection };
  }

  applyServerEvent(state: OfficeState, event: ServerEvent): OfficeState {
    switch (event.type) {
      case 'snapshot': {
        const snapshot = this.sharing.keepSnapshot(state.snapshot, event.snapshot);
        return snapshot === state.snapshot ? state : { ...state, snapshot };
      }
      case 'tasks': {
        if (!state.snapshot) return state;
        const tasks = this.sharing.keepList(
          state.snapshot.tasks,
          this.mergeById(state.snapshot.tasks, event.tasks),
        );
        return tasks === state.snapshot.tasks
          ? state
          : { ...state, snapshot: { ...state.snapshot, tasks } };
      }
      case 'notice': {
        const snapshot = state.snapshot;
        if (!snapshot || snapshot.notices.some((notice) => notice.id === event.notice.id))
          return state;
        return {
          ...state,
          snapshot: { ...snapshot, notices: [event.notice, ...snapshot.notices] },
        };
      }
      case 'transcript': {
        const current = state.transcripts[event.taskId];
        if (!current) return state;
        const entries = event.replace ? event.entries : this.mergeById(current, event.entries);
        return { ...state, transcripts: { ...state.transcripts, [event.taskId]: entries } };
      }
      case 'terminal':
      case 'browser':
        // Terminal output and browser pictures go straight to the pane showing them, not into the state.
        return state;
    }
  }

  /** Starts following a transcript, so live entries are kept while the full one loads. */
  followTranscript(state: OfficeState, taskId: string): OfficeState {
    return state.transcripts[taskId]
      ? state
      : { ...state, transcripts: { ...state.transcripts, [taskId]: [] } };
  }

  /** Takes in a loaded transcript; entries that arrived live while it loaded are newer and win. */
  withLoadedTranscript(
    state: OfficeState,
    taskId: string,
    loaded: readonly TranscriptEntry[],
  ): OfficeState {
    const live = state.transcripts[taskId] ?? [];
    return {
      ...state,
      transcripts: { ...state.transcripts, [taskId]: this.mergeById(loaded, live) },
    };
  }

  private mergeById<T extends { readonly id: string }>(
    current: readonly T[],
    changes: readonly T[],
  ): T[] {
    const changed = new Map(changes.map((item) => [item.id, item]));
    const merged = current.map((item) => {
      const update = changed.get(item.id);
      changed.delete(item.id);
      return update ?? item;
    });
    return [...merged, ...changed.values()];
  }
}
