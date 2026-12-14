import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { type AgentType, harnessIdOf } from '../../models/agent-type/AgentType';
import type { Floor } from '../../models/floor/Floor';
import { autoHireOn } from '../../models/floor/StaffingPolicy';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { checkForPerson, departmentFor, hasWork, isBusy, peopleWorking } from '../../models/staff/Staffing';
import type { StaffMember } from '../../models/staff/StaffMember';
import { TaskNotFoundFailure } from '../../models/task/failures/TaskNotFoundFailure';
import { createTask, isActive, isOpen, isSubTask, type Task, type TaskStatus } from '../../models/task/Task';
import { DelegationRefusedFailure } from '../../models/teamwork/failures/DelegationRefusedFailure';
import {
  colleaguesSection,
  describeDelegation,
  describeDismissal,
  describeStarted,
  reportMessage,
  shareMessage,
  startedPrompt,
  subTaskPrompt,
  TO_ANYONE,
  TO_NEW_HIRE,
  who,
} from '../../models/teamwork/Teamwork';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { Clock, IdGenerator } from '../../ports/System';
import type { HireNamer } from '../staff/HireNamer';
import type { StaffService } from '../staff/StaffService';
import type { TaskJournal } from '../tasks/TaskJournal';
import type { SettingsProvider, TaskRunner } from '../tasks/TaskRunner';
import type { TasksService } from '../tasks/TasksService';

/** Free: no open task. Working: a turn of theirs runs. Has work: open tasks, none running now. */
export type ColleagueStatus = 'free' | 'working' | 'has work';

export type Colleague = {
  readonly name: string;
  readonly agentTypeId: string;
  readonly agentTypeTitle: string;
  readonly department?: string;
  readonly isYou: boolean;
  readonly status: ColleagueStatus;
  readonly openTasks: number;
};

export type DelegateInput = { readonly agentType: string; readonly brief: string; readonly to?: string };

export type StartTaskInput = { readonly prompt: string; readonly agentType?: string };

export type TeamworkFailure = DelegationRefusedFailure | StorageFailure;

type Floorplan = {
  readonly floor: Floor;
  readonly people: readonly StaffMember[];
  readonly types: readonly AgentType[];
  readonly tasks: readonly Task[];
};

type Chosen = { readonly kind: 'person'; readonly person: StaffMember } | { readonly kind: 'hire' };

/** A sub-task still on its way to a report. */
const GOING: readonly TaskStatus[] = ['queued', 'starting', 'working', 'waiting'];

const refuse = <T>(message: string): Result<T, DelegationRefusedFailure> => Fail(new DelegationRefusedFailure(message));

/** What the agents of a floor do together: who works there, sub-tasks, separate tasks and reports. */
export class TeamworkService {
  constructor(
    private readonly journal: TaskJournal,
    private readonly floors: Repository<Floor>,
    private readonly staff: Repository<StaffMember>,
    private readonly agentTypes: Repository<AgentType>,
    private readonly staffService: Pick<StaffService, 'hireForTask'>,
    private readonly tasks: Pick<TasksService, 'create' | 'send' | 'close'>,
    private readonly runner: Pick<TaskRunner, 'pump' | 'dismiss'>,
    private readonly settings: SettingsProvider,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly names: Pick<HireNamer, 'pick'>,
    private readonly clock: Clock,
  ) {}

  /** Who works on the calling task's floor, oldest hire first. */
  async colleagues(taskId: string): Promise<Result<readonly Colleague[], TaskNotFoundFailure | TeamworkFailure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const [plan, failure] = await this.floorplan(task.floorId);
    if (failure) return Fail(failure);
    const { floor, people, types, tasks } = plan;
    return Ok(
      [...people]
        .sort((a, b) => a.hiredAt.localeCompare(b.hiredAt))
        .map((member) => {
          const department = floor.departments.find((d) => d.id === member.departmentId)?.name;
          return {
            name: member.name,
            agentTypeId: member.agentTypeId,
            agentTypeTitle: titleOf(types, member.agentTypeId),
            ...(department ? { department } : {}),
            isYou: member.id === task.staffId,
            status: isBusy(member.id, tasks) ? 'working' : hasWork(member.id, tasks) ? 'has work' : 'free',
            openTasks: tasks.filter((t) => t.staffId === member.id && isOpen(t)).length,
          };
        }),
    );
  }

  /**
   * A person, mid-turn, gives part of their task to a colleague of an agent type as a sub-task, and decides who takes it:
   * anyone of the type (someone free, else the least busy), a colleague by name, or a new hire. The sub-task works in the
   * task's folder, in the task's run mode, and starts at once unless the office is at its limit. A sub-task cannot delegate.
   */
  async delegate(taskId: string, input: DelegateInput): Promise<Result<string, TeamworkFailure>> {
    const brief = input.brief.trim();
    if (!brief) return refuse('Write a brief: what the colleague should do, with everything they need to know.');
    const from = this.journal.get(taskId);
    if (!from) return refuse('That task does not exist.');
    if (this.settings.current().teamwork === 'alone') {
      return refuse(
        'The office has people work alone, so nothing goes to colleagues. Do this part yourself, or say in your reply ' +
          'what is left and which agent type could do it.',
      );
    }
    if (isSubTask(from)) {
      return refuse(
        'This is a sub-task, which cannot be delegated further. Do your part, and say in your reply what is left and who ' +
          'could do it: your reply goes back to the colleague who gave you this work.',
      );
    }
    if (!isActive(from)) return refuse(`Only a task in a turn can delegate; this one is ${from.status}.`);
    const [plan, planFailure] = await this.floorplan(from.floorId);
    if (planFailure) return Fail(planFailure);
    const [target, typeFailure] = findType(plan.types, input.agentType);
    if (typeFailure) return Fail(typeFailure);
    const [chosen, choiceFailure] = this.choose(plan, target, input.to);
    if (choiceFailure) return Fail(choiceFailure);

    const [taken, takenFailure] = await this.take(plan, target, chosen);
    if (takenFailure) return Fail(takenFailure);
    const by = this.by(plan, from);
    // The brief is not empty, so the sub-task is valid.
    const task = createTask({
      id: this.ids.newId(),
      floorId: from.floorId,
      staffId: taken.person.id,
      agentTypeId: target.id,
      harnessId: harnessIdOf(target, this.settings.current().officeHarnessId),
      prompt: subTaskPrompt(brief, by.who, from.title),
      runMode: from.runMode,
      ...(from.levels ? { levels: from.levels } : {}),
      now: this.clock.now(),
      parentTaskId: from.id,
    })[0]!;
    this.journal.save(task);
    this.runner.pump();
    this.events.publish({
      type: 'notice',
      notice: {
        kind: 'delegated',
        taskId: task.id,
        parentTaskId: from.id,
        title: task.title,
        ...(by.name ? { byName: by.name } : {}),
        staffId: taken.person.id,
        toName: taken.person.name,
        agentTypeId: target.id,
      },
    });
    const [floor] = await this.floors.get(from.floorId);
    const department = floor?.departments.find((d) => d.id === taken.person.departmentId)?.name;
    return Ok(
      describeDelegation(
        {
          outcome: taken.outcome,
          staffName: taken.person.name,
          typeTitle: target.title,
          ...(department ? { department } : {}),
        },
        this.settings.current().teamwork === 'lean',
      ),
    );
  }

  /**
   * Starts a task of the user's own from another task, when the office split the user's request into separate tasks: on the
   * same floor, in the same run mode, in its own folder. The office picks its type unless one is named, and never splits it
   * again. A sub-task cannot start tasks.
   */
  async startTask(taskId: string, input: StartTaskInput): Promise<Result<string, TeamworkFailure>> {
    const prompt = input.prompt.trim();
    if (!prompt) return refuse('Write the task: a one-line title, then what to do and what done looks like.');
    const from = this.journal.get(taskId);
    if (!from) return refuse('That task is no longer open.');
    if (isSubTask(from)) {
      return refuse('A sub-task cannot start tasks of its own: say in your reply which tasks should be started.');
    }
    const [plan, planFailure] = await this.floorplan(from.floorId);
    if (planFailure) return Fail(planFailure);
    const named = input.agentType?.trim();
    const [type, typeFailure] = named ? findType(plan.types, named) : [undefined, undefined];
    if (typeFailure) return Fail(typeFailure);
    const [started, failure] = await this.tasks.create({
      floorId: from.floorId,
      prompt: startedPrompt(prompt, this.by(plan, from).who, from.title),
      target: type ? { kind: 'agentType', agentTypeId: type.id } : { kind: 'auto' },
      runMode: from.runMode,
      maySplit: false,
      startedFrom: from.id,
    });
    if (failure) return refuse(messageOf(failure, 'The office could not start it.'));
    const typeTitle = titleOf(plan.types, started.task.agentTypeId);
    return Ok(describeStarted(started.task.title, started.outcome, who(started.staffName, typeTitle)));
  }

  /**
   * The lead of a task lets a colleague go from it: their part stops and closes without a report, and they no longer belong
   * to the task, so they go to the lounge. Delegating to them by name brings them back.
   */
  async dismiss(taskId: string, name: string): Promise<Result<string, TeamworkFailure>> {
    const from = this.journal.get(taskId);
    if (!from) return refuse('That task does not exist.');
    if (isSubTask(from)) {
      return refuse('This is a sub-task, which has nobody to dismiss: only the lead of the task lets colleagues go.');
    }
    const [plan, planFailure] = await this.floorplan(from.floorId);
    if (planFailure) return Fail(planFailure);
    const wanted = name.trim();
    const person = plan.people.find((m) => m.name.toLowerCase() === wanted.toLowerCase());
    const theirs = plan.tasks.filter(
      (t) => person && t.parentTaskId === from.id && t.staffId === person.id && !t.dismissedAt,
    );
    if (!person || theirs.length === 0) {
      return refuse(
        `Nobody called "${wanted}" helps on this task. Only a colleague you gave part of it to can be dismissed.`,
      );
    }
    for (const subTask of theirs) {
      // A turn running is cancelled and its end ignored: nothing reports.
      await this.runner.dismiss(subTask.id);
      // The sub-task is in the journal: it was just read from it, and closing keeps it.
      this.journal.save({ ...this.journal.get(subTask.id)!, dismissedAt: this.clock.now() });
    }
    this.events.publish({ type: 'office.changed' });
    return Ok(describeDismissal(person.name));
  }

  /**
   * A turn ended. A sub-task reports to its task and closes, which frees its person; a task takes in the reports that waited
   * for it. When the office keeps hand-offs few, the reports wait for every sub-task of the task and go together.
   */
  async turnEnded(task: Task): Promise<void> {
    if (await this.askToShare(task)) return;
    const parentId = task.parentTaskId ?? task.id;
    const ended = this.journal.all().filter((t) => t.parentTaskId === parentId && t.status === 'idle');
    if (this.settings.current().teamwork !== 'lean') {
      for (const subTask of isSubTask(task) ? [task] : ended) await this.report(parentId, [subTask]);
      return;
    }
    const going = this.journal.all().some((t) => t.parentTaskId === parentId && GOING.includes(t.status));
    if (!going && ended.length > 0) await this.report(parentId, ended);
  }

  /**
   * The sub-tasks' last replies go to their task's person, in one message, and the sub-tasks close. A stopped or failed task
   * takes no message: the reports wait and go after its next turn. A closed task gets none.
   */
  private async report(parentId: string, subTasks: readonly Task[]): Promise<void> {
    const parent = this.journal.get(parentId);
    if (parent?.status === 'stopped' || parent?.status === 'failed') return;
    if (parent && isOpen(parent)) {
      const [plan] = await this.floorplan(parent.floorId);
      const reports: string[] = [];
      for (const subTask of subTasks) {
        const person = plan?.people.find((m) => m.id === subTask.staffId);
        const by = who(person?.name, titleOf(plan?.types ?? [], subTask.agentTypeId));
        const [entries] = await this.journal.transcript(subTask.id);
        const replies = (entries ?? []).flatMap((entry) => (entry.kind === 'agent' ? [entry.text] : []));
        reports.push(reportMessage(by, subTask.title, replies.at(-1)));
      }
      await this.tasks.send(parent.id, reports.join('\n\n---\n\n'));
    }
    for (const subTask of subTasks) await this.tasks.close(subTask.id);
  }

  /**
   * A lead who did a whole turn alone, giving nothing out, when the office shares work out: asked once to share the task
   * out, starting with its requirements, or to say it was small enough to do alone. Not a sub-task, a task waiting on the
   * user's answer, one a playbook or a repeat moves on, or one with no colleague type to give parts to.
   */
  private async askToShare(task: Task): Promise<boolean> {
    if (this.settings.current().teamwork !== 'share') return false;
    const lead = this.journal.get(task.id);
    if (lead?.status !== 'idle' || isSubTask(lead) || lead.sharingAsked || lead.playbook || lead.repeat) return false;
    if ((lead.needsReply?.length ?? 0) > 0) return false;
    if (this.journal.all().some((t) => t.parentTaskId === lead.id || t.startedFrom === lead.id)) return false;
    const [plan] = await this.floorplan(lead.floorId);
    const own = plan?.types.find((type) => type.id === lead.agentTypeId);
    if (!plan || !own || own.temporary || !colleaguesSection(own, plan.types)) return false;
    this.journal.save({ ...lead, sharingAsked: true });
    await this.tasks.send(lead.id, shareMessage(own, plan.types));
    return true;
  }

  /** Who gives the work out: "Rui (Developer)", for the brief, and their name, for the notice. */
  private by(plan: Floorplan, from: Task): { readonly who: string; readonly name?: string } {
    const person = plan.people.find((m) => m.id === from.staffId);
    return { who: who(person?.name, titleOf(plan.types, from.agentTypeId)), ...(person ? { name: person.name } : {}) };
  }

  /** The agent's staffing choice: a person of the type, or a hire. */
  private choose(plan: Floorplan, target: AgentType, to: string | undefined): Result<Chosen, DelegationRefusedFailure> {
    const choice = to?.trim() ?? '';
    const { maxWorking, autoHire } = this.settings.current();
    const hiring = autoHireOn(plan.floor, autoHire);
    if (choice.toLowerCase() === TO_NEW_HIRE) {
      if (!hiring) {
        return refuse(
          'Automatic hiring is off on this floor, so the office cannot hire. Give it to someone who works here.',
        );
      }
      if (peopleWorking(plan.tasks) >= maxWorking) {
        return refuse(
          `The office is at its limit of ${maxWorking} people working at once, so it cannot hire now. Give it to someone ` +
            'who works here.',
        );
      }
      return Ok({ kind: 'hire' });
    }
    const ofType = plan.people.filter((m) => m.agentTypeId === target.id);
    if (!choice || choice.toLowerCase() === TO_ANYONE) {
      const openTasks = (m: StaffMember) => plan.tasks.filter((t) => t.staffId === m.id && isOpen(t)).length;
      const [first] = [...ofType].sort(
        (a, b) =>
          Number(hasWork(a.id, plan.tasks)) - Number(hasWork(b.id, plan.tasks)) ||
          openTasks(a) - openTasks(b) ||
          a.hiredAt.localeCompare(b.hiredAt),
      );
      if (first) return Ok({ kind: 'person', person: first });
      if (hiring) return Ok({ kind: 'hire' });
      return refuse(
        `Nobody on this floor is a ${target.title}, and automatic hiring is off on this floor, so nobody can take it.`,
      );
    }
    const named = plan.people.find((m) => m.name.toLowerCase() === choice.toLowerCase());
    if (!named) {
      return refuse(
        `Nobody called "${choice}" works on this floor. colleagues_list shows who does; or use to "${TO_ANYONE}" or ` +
          `"${TO_NEW_HIRE}".`,
      );
    }
    if (named.agentTypeId !== target.id) {
      return refuse(
        `${named.name} is not a ${target.title}. Hand it to a ${target.title}, or name ${target.id} only with someone of ` +
          'that type.',
      );
    }
    return Ok({ kind: 'person', person: named });
  }

  /** Whoever was chosen takes the sub-task: hired now, or there already, starting now or once the office has room. */
  private async take(
    plan: Floorplan,
    target: AgentType,
    chosen: Chosen,
  ): Promise<
    Result<{ readonly person: StaffMember; readonly outcome: 'assigned' | 'hired' | 'queued' }, TeamworkFailure>
  > {
    if (chosen.kind === 'person') {
      const { decision } = checkForPerson(chosen.person, plan.tasks, this.settings.current().maxWorking);
      return Ok({ person: chosen.person, outcome: decision.kind === 'queue' ? 'queued' : 'assigned' });
    }
    const [hired, failure] = await this.staffService.hireForTask({
      floorId: plan.floor.id,
      agentTypeId: target.id,
      name: await this.names.pick(plan.people.map((m) => m.name)),
      department: departmentFor(plan.floor, target, plan.people),
    });
    if (failure) return refuse(messageOf(failure, 'The office could not hire anyone.'));
    return Ok({ person: hired, outcome: 'hired' });
  }

  private async floorplan(floorId: string): Promise<Result<Floorplan, TeamworkFailure>> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return refuse('The floor of this task was removed.');
    const [everyone, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    const [types, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    return Ok({
      floor,
      people: everyone.filter((m) => m.floorId === floorId),
      types,
      tasks: this.journal.all(),
    });
  }
}

/** A failure in words: its message or reason when it has one. */
function messageOf(failure: object, fallback: string): string {
  const message = 'message' in failure ? failure.message : undefined;
  const reason = 'reason' in failure ? failure.reason : undefined;
  return typeof message === 'string' ? message : typeof reason === 'string' ? reason : fallback;
}

function titleOf(types: readonly AgentType[], agentTypeId: string): string {
  return types.find((type) => type.id === agentTypeId)?.title ?? agentTypeId;
}

/** An agent type by its id or its title, as an agent names it. */
function findType(types: readonly AgentType[], name: string): Result<AgentType, DelegationRefusedFailure> {
  const wanted = name.trim().toLowerCase();
  const found = types.find((type) => type.id.toLowerCase() === wanted || type.title.toLowerCase() === wanted);
  if (found) return Ok(found);
  const known = [...types]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((type) => `${type.id} (${type.title})`)
    .join(', ');
  return refuse(`There is no agent type called "${name.trim()}". The office has: ${known}.`);
}
