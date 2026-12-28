import { type ActionKind, AS_YOU_KINDS, type AutonomyLevel } from '@cubo/contract/kernel/Autonomy';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ActingRecordsRepository } from '../../../repositories/acting-records-repository/ActingRecordsRepository';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
import type { GoneAhead, PermissionWatcher } from '../permission-desk/PermissionDesk';

/** How many acts the log keeps: the oldest go first. */
export const MAX_ACTS = 300;

/** Something a person did under your name, outside the office: committed and pushed, opened a pull request, wrote out. */
export type ActingRecord = {
  readonly id: string;
  readonly floorId: string;
  readonly taskId: string;
  readonly taskTitle: string;
  readonly staffId?: string;
  readonly kind: ActionKind;
  readonly title: string;
  /** How many characters the title leaves out. */
  readonly titleCut?: number;
  readonly detail?: string;
  /** How many characters the text leaves out. */
  readonly detailCut?: number;
  /** Part of the request was not read, so the text is not all it did. */
  readonly partlyUnread?: true;
  /** How it went ahead: you allowed it (ask), it told you (tell), or it just went (go). */
  readonly level: AutonomyLevel;
  readonly at: string;
};

/**
 * Hears what went ahead: tells you about what the dial says to tell, and keeps the log of everything done as you, newest
 * first, each on its task.
 */
@Injectable()
export class ActingLog implements PermissionWatcher {
  private acts: readonly ActingRecord[] = [];

  constructor(
    private readonly store: ActingRecordsRepository,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [acts, failure] = await this.store.list();
    if (failure) return Fail(failure);
    this.acts = [...acts].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_ACTS);
    return Ok(undefined);
  }

  list(): readonly ActingRecord[] {
    return this.acts;
  }

  goneAhead(action: GoneAhead): void {
    const { task, kind, level, title, titleCut, detail, detailCut, partlyUnread } = action;
    if (level === 'tell' && kind !== 'plan') {
      this.events.publish({
        type: 'notice',
        notice: {
          kind: 'told',
          taskId: task.id,
          title: task.title,
          action: title,
          ...(titleCut ? { actionCut: titleCut } : {}),
          actionKind: kind,
          ...(task.staffId ? { staffId: task.staffId } : {}),
        },
      });
    }
    if (kind === 'plan' || !AS_YOU_KINDS.includes(kind)) return;
    const act: ActingRecord = {
      id: this.ids.newId('act'),
      floorId: task.floorId,
      taskId: task.id,
      taskTitle: task.title,
      ...(task.staffId ? { staffId: task.staffId } : {}),
      kind,
      title,
      ...(titleCut ? { titleCut } : {}),
      ...(detail ? { detail } : {}),
      ...(detailCut ? { detailCut } : {}),
      ...(partlyUnread ? { partlyUnread } : {}),
      level,
      at: this.clock.now(),
    };
    const kept = [act, ...this.acts];
    for (const gone of kept.slice(MAX_ACTS)) void this.store.remove(gone.id);
    this.acts = kept.slice(0, MAX_ACTS);
    void this.store.save(act);
    this.events.publish({ type: 'office.changed' });
  }
}
