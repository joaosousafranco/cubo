import { lastReply, parseTurnReading, turnReadingInstruction } from '../../models/oracle/TurnReading';
import { askForReply, isOpen, isSubTask, type Task } from '../../models/task/Task';
import type { Clock } from '../../ports/System';
import type { FloorLead, LeadDecision } from '../lead/FloorLead';
import type { OfficeOracle } from '../oracle/OfficeOracle';
import type { TaskJournal } from './TaskJournal';
import type { TasksService } from './TasksService';

/**
 * Reads the end of each turn the user waits on: when the reply asks the user to decide, answer
 * or do something, the task needs their reply, with the questions it asks. Sub-tasks report to a colleague and are never
 * read, nor is a task whose colleagues still work for it. Questions wait in line with the office's other background ones,
 * and a reply the task has moved past since is dropped. On a floor with a lead, the lead sees the questions first: when it
 * answers them all, its answer goes to the person and the user is not asked.
 */
export class TurnReader {
  constructor(
    private readonly journal: TaskJournal,
    private readonly oracle: Pick<OfficeOracle, 'askInLine'>,
    private readonly clock: Clock,
    private readonly lead: {
      readonly desk: Pick<FloorLead, 'answer'>;
      readonly messages: Pick<TasksService, 'send'>;
    },
  ) {}

  async read(task: Task): Promise<void> {
    if (isSubTask(task) || this.withColleagues(task.id)) return;
    const [entries] = await this.journal.transcript(task.id);
    const reply = lastReply(entries ?? []);
    if (!reply) return;
    const [answer, failure] = await this.oracle.askInLine({
      kind: 'reply',
      instruction: turnReadingInstruction(reply),
    });
    if (failure) return;
    const read = parseTurnReading(answer);
    const decision: LeadDecision =
      read.length > 0 ? await this.lead.desk.answer(task, reply, read) : { kind: 'user', questions: read };
    const current = this.journal.get(task.id);
    if (current?.turns !== task.turns) return;
    if (decision.kind === 'answered') {
      await this.lead.messages.send(task.id, decision.message);
      return;
    }
    const asked = askForReply(current, decision.questions, this.clock.now());
    if (asked !== current) this.journal.save(asked);
  }

  private withColleagues(taskId: string): boolean {
    return this.journal.all().some((task) => task.parentTaskId === taskId && isOpen(task));
  }
}
