import { MAX_NOTICES, type Notice, type NoticeBody } from '@cubo/contract/contract/Notices';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';

import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NoticeStore } from '../../ports/NoticeStore';
import { type OfficeEvent, OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';

/** People who leave within this long of the first named in a leaving notice are named in it too. */
export const LEFT_FOLD_MS = 60 * 1000;

/** The most names a leaving notice takes in by folding; people leaving after that get a notice of their own. */
export const LEFT_FOLD_MAX_NAMES = 50;

/** A new notice taken into an earlier one, which keeps its place in the list's history by its id. */
type Fold = { readonly into: Notice; readonly body: NoticeBody };

type Seen = {
  readonly status: Task['status'];
  readonly permissionId?: string;
  readonly asks?: boolean;
};

/**
 * The office's notifications: what services announce, and what the board sees in task changes itself (a raised hand, a failed
 * task). It keeps the newest {@link MAX_NOTICES}; whoever hears the office's events (the hub) hands each to {@link heard} and
 * sends the notices it gives back out at once.
 */
@Injectable()
export class NoticeBoard {
  private notices: readonly Notice[] = [];
  private readonly seen = new Map<string, Seen>();
  /** When the latest leaving notice was first posted: folding moves its time on, but not the start of its minute. */
  private leftStarted?: { readonly id: string; readonly at: string };

  constructor(
    @Inject(forwardRef(() => OfficeEvents)) private readonly events: OfficeEvents,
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

  /** The notices an event raises, kept: the one a service announces, or those the board sees in a task's change. */
  heard(event: OfficeEvent): readonly Notice[] {
    if (event.type === 'notice') return [this.post(event.notice)];
    if (event.type === 'task.changed') return this.watch(event.task);
    return [];
  }

  markRead(ids: readonly string[]): void {
    this.change(
      this.notices.map((notice) => (ids.includes(notice.id) ? { ...notice, read: true } : notice)),
    );
  }

  markAllRead(): void {
    this.change(this.notices.map((notice) => ({ ...notice, read: true })));
  }

  clearRead(): void {
    this.change(this.notices.filter((notice) => !notice.read));
  }

  /**
   * The tasks are gone with their floor: their notices go too, and the board forgets what it saw of them. The windows
   * are told even when the notices cannot be saved.
   */
  async dropTasks(taskIds: readonly string[]): Promise<Result<void, StorageFailure>> {
    for (const taskId of taskIds) this.seen.delete(taskId);
    this.notices = this.notices.filter(
      (notice) => !('taskId' in notice && taskIds.includes(notice.taskId)),
    );
    const saved = await this.store.save(this.notices);
    this.events.publish({ type: 'office.changed' });
    return saved;
  }

  private post(body: NoticeBody): Notice {
    const at = this.clock.now();
    const fold = this.toldFold(body) ?? this.leftFold(body, at);
    const notice: Notice = fold
      ? { ...fold.body, id: fold.into.id, at, read: false }
      : { ...body, id: this.ids.newId('notice'), at, read: false };
    if (notice.kind === 'left' && !fold) this.leftStarted = { id: notice.id, at };
    const others = this.notices.filter((each) => each !== fold?.into);
    this.change([notice, ...others].slice(0, MAX_NOTICES));
    return notice;
  }

  /** The task's went-ahead notice not read yet: a new report counts into it instead of adding another. */
  private toldFold(body: NoticeBody): Fold | undefined {
    if (body.kind !== 'told') return undefined;
    const into = this.notices.find(
      (each): each is Extract<Notice, { kind: 'told' }> =>
        each.kind === 'told' && !each.read && each.taskId === body.taskId,
    );
    return into ? { into, body: { ...body, count: (into.count ?? 1) + 1 } } : undefined;
  }

  /**
   * The leaving notice not read yet, first posted less than {@link LEFT_FOLD_MS} ago, with room for the new names (at most
   * {@link LEFT_FOLD_MAX_NAMES}): people leaving now join it.
   */
  private leftFold(body: NoticeBody, at: string): Fold | undefined {
    if (body.kind !== 'left') return undefined;
    const started = (notice: Notice) =>
      this.leftStarted?.id === notice.id ? this.leftStarted.at : notice.at;
    const into = this.notices.find(
      (each): each is Extract<Notice, { kind: 'left' }> =>
        each.kind === 'left' &&
        !each.read &&
        Date.parse(at) - Date.parse(started(each)) < LEFT_FOLD_MS &&
        each.names.length + body.names.length <= LEFT_FOLD_MAX_NAMES,
    );
    return into ? { into, body: { ...body, names: [...into.names, ...body.names] } } : undefined;
  }

  /** A task raised its hand, or failed, since the board last saw it. */
  private watch(task: Task): readonly Notice[] {
    const before = this.seen.get(task.id);
    const permission = task.status === 'waiting' ? task.pendingPermission : undefined;
    const [question] = task.needsReply ?? [];
    this.seen.set(task.id, {
      status: task.status,
      ...(permission ? { permissionId: permission.id } : {}),
      ...(question ? { asks: true } : {}),
    });
    const about = {
      taskId: task.id,
      title: task.title,
      ...(task.staffId ? { staffId: task.staffId } : {}),
    };
    const posted: Notice[] = [];
    if (permission && before?.permissionId !== permission.id) {
      const { title: question, titleCut: questionCut } = permission;
      posted.push(
        this.post({
          kind: 'needsYou',
          ...about,
          question,
          ...(questionCut ? { questionCut } : {}),
        }),
      );
    }
    if (question && !before?.asks) {
      posted.push(this.post({ kind: 'needsYou', ...about, question: question.text }));
    }
    if (task.status === 'failed' && task.failure && before?.status !== 'failed') {
      posted.push(this.post({ kind: 'taskFailed', ...about, message: task.failure.message }));
    }
    return posted;
  }

  private change(notices: readonly Notice[]): void {
    this.notices = notices;
    void this.store.save(notices);
    this.events.publish({ type: 'office.changed' });
  }
}
