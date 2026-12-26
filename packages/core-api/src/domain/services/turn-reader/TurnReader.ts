import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PermissionPolicy } from '../../models/PermissionPolicy';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TurnReading } from '../../models/TurnReading';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
import { FloorLead, type LeadDecision } from '../floor-lead/FloorLead';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeOracle } from '../office-oracle/OfficeOracle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import { TasksService } from '../tasks-service/TasksService';

/**
 * Reads the end of each turn the user waits on: when the reply asks the user to decide, answer
 * or do something, the task needs their reply, with the questions it asks. Sub-tasks report to a colleague and are never
 * read, nor is a task whose colleagues still work for it. Questions wait in line with the office's other background ones,
 * and a reply the task has moved past since is dropped. On a floor with a lead, the lead sees the questions first: when it
 * answers them all, its answer goes to the person and the user is not asked.
 */
@Injectable()
export class TurnReader {
  constructor(
    private readonly journal: TaskJournal,
    private readonly oracle: OfficeOracle,
    private readonly clock: Clock,
    @Inject(forwardRef(() => FloorLead)) private readonly desk: FloorLead,
    @Inject(forwardRef(() => TasksService)) private readonly messages: TasksService,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly turnReading: TurnReading,
    private readonly permissionPolicy: PermissionPolicy,
  ) {}

  async read(task: Task): Promise<void> {
    if (this.taskLifecycle.isSubTask(task) || this.withColleagues(task.id)) return;
    const [entries] = await this.journal.transcript(task.id);
    const reply = this.turnReading.lastReply(entries ?? []);
    if (!reply) return;
    const [answer, failure] = await this.oracle.askInLine({
      kind: 'reply',
      floorId: task.floorId,
      folder: this.taskLifecycle.folderOf(task, this.journal.parentOf(task)),
      instruction: this.turnReading.turnReadingInstruction(reply),
    });
    if (failure) return;
    const read = this.turnReading.parseTurnReading(answer);
    // A task that starts on events, or came from one, is the user's to answer: the floor's lead does not.
    const pinned = this.permissionPolicy.pinOf(task, (id) => this.journal.get(id)) !== 'free';
    const decision: LeadDecision =
      read.length > 0 && !pinned
        ? await this.desk.answer(task, reply, read)
        : { kind: 'user', questions: read };
    const current = this.journal.get(task.id);
    if (current?.turns !== task.turns) return;
    if (decision.kind === 'answered') {
      await this.messages.send(task.id, decision.message);
      return;
    }
    const asked = this.taskLifecycle.askForReply(current, decision.questions, this.clock.now());
    if (asked !== current) this.journal.save(asked);
  }

  private withColleagues(taskId: string): boolean {
    return this.journal
      .all()
      .some((task) => task.parentTaskId === taskId && this.taskLifecycle.isOpen(task));
  }
}
