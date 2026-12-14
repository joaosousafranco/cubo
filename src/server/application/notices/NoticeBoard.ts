import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { MAX_NOTICES, type Notice, type NoticeBody } from '#shared/contract/Notices';

import type { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import type { Task } from '../../domain/models/task/Task';
import type { NoticeStore } from '../../domain/ports/NoticeStore';
import type { OfficeEvent, OfficeEvents } from '../../domain/ports/OfficeEvents';
import type { Clock, IdGenerator } from '../../domain/ports/System';

/** Where a notice goes once it is kept: the hub, which sends it to every window. */
export type NoticeOutlet = OfficeEvents & { notice(notice: Notice): void };

type Seen = { readonly status: Task['status']; readonly permissionId?: string; readonly asks?: boolean };

/**
 * The office's notifications: what services announce, and what the board sees in task changes itself (a raised hand, a failed
 * task). It keeps the newest {@link MAX_NOTICES}, passes every event on, and sends each new notice out at once.
 */
export class NoticeBoard implements OfficeEvents {
  private notices: readonly Notice[] = [];
  private readonly seen = new Map<string, Seen>();

  constructor(
    private readonly outlet: NoticeOutlet,
    private readonly store: NoticeStore,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [notices, failure] = await this.store.load();
    if (notices) this.notices = notices.slice(0, MAX_NOTICES);
    return failure ? Fail(failure) : Ok(undefined);
  }

  list(): readonly Notice[] {
    return this.notices;
  }

  publish(event: OfficeEvent): void {
    if (event.type === 'notice') {
      this.post(event.notice);
      return;
    }
    if (event.type === 'task.changed') this.watch(event.task);
    this.outlet.publish(event);
  }

  markRead(ids: readonly string[]): void {
    this.change(this.notices.map((notice) => (ids.includes(notice.id) ? { ...notice, read: true } : notice)));
  }

  markAllRead(): void {
    this.change(this.notices.map((notice) => ({ ...notice, read: true })));
  }

  clearRead(): void {
    this.change(this.notices.filter((notice) => !notice.read));
  }

  private post(body: NoticeBody): void {
    const notice: Notice = { ...body, id: this.ids.newId(), at: this.clock.now(), read: false };
    this.change([notice, ...this.notices].slice(0, MAX_NOTICES));
    this.outlet.notice(notice);
  }

  /** A task raised its hand, or failed, since the board last saw it. */
  private watch(task: Task): void {
    const before = this.seen.get(task.id);
    const permission = task.status === 'waiting' ? task.pendingPermission : undefined;
    const [question] = task.needsReply ?? [];
    this.seen.set(task.id, {
      status: task.status,
      ...(permission ? { permissionId: permission.id } : {}),
      ...(question ? { asks: true } : {}),
    });
    const about = { taskId: task.id, title: task.title, ...(task.staffId ? { staffId: task.staffId } : {}) };
    if (permission && before?.permissionId !== permission.id) {
      this.post({ kind: 'needsYou', ...about, question: permission.title });
    }
    if (question && !before?.asks) {
      this.post({ kind: 'needsYou', ...about, question: question.text });
    }
    if (task.status === 'failed' && task.failure && before?.status !== 'failed') {
      this.post({ kind: 'taskFailed', ...about, message: task.failure.message });
    }
  }

  private change(notices: readonly Notice[]): void {
    this.notices = notices;
    void this.store.save(notices);
    this.outlet.publish({ type: 'office.changed' });
  }
}
