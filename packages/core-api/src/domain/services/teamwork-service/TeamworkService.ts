import type { SpecScenario } from '@cubo/contract/kernel/Spec';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { AgentType } from '../../models/AgentType';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypeRules } from '../../models/AgentTypeRules';
import { DelegationRefusedFailure } from '../../models/DelegationRefusedFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventPin } from '../../models/EventPin';
import type { Floor } from '../../models/Floor';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IntendedChanges } from '../../models/IntendedChanges';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LibraryProposals } from '../../models/LibraryProposals';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeText } from '../../models/SpecChangeText';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Staffing } from '../../models/Staffing';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffingPolicies } from '../../models/StaffingPolicies';
import type { StaffMember } from '../../models/StaffMember';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task, TaskStatus } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Teamwork, TO_ANYONE, TO_NEW_HIRE } from '../../models/Teamwork';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HireNamer } from '../hire-namer/HireNamer';
import { PeopleLeaving } from '../people-leaving/PeopleLeaving';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffReservations } from '../staff-reservations/StaffReservations';
import { StaffService } from '../staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import { TaskRunner } from '../task-runner/TaskRunner';
import { TasksService } from '../tasks-service/TasksService';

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

export type DelegateInput = {
  readonly agentType: string;
  readonly brief: string;
  readonly to?: string;
  /** Ids of scenarios of the delegating task's intended change that the colleague owns. */
  readonly scenarios?: readonly string[];
};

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

/** What the agents of a floor do together: who works there, sub-tasks, separate tasks and reports. */
@Injectable()
export class TeamworkService {
  constructor(
    private readonly journal: TaskJournal,
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly agentTypes: AgentTypesRepository,
    @Inject(forwardRef(() => StaffService)) private readonly staffService: StaffService,
    @Inject(forwardRef(() => TasksService)) private readonly tasks: TasksService,
    @Inject(forwardRef(() => TaskRunner)) private readonly runner: TaskRunner,
    private readonly settings: SettingsService,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly names: HireNamer,
    private readonly clock: Clock,
    private readonly staffing: Staffing,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly agentTypeRules: AgentTypeRules,
    private readonly teamwork: Teamwork,
    private readonly staffingPolicies: StaffingPolicies,
    private readonly specChanges: SpecChangeService,
    private readonly intendedChanges: IntendedChanges,
    private readonly specChangeText: SpecChangeText,
    @Inject(forwardRef(() => PeopleLeaving)) private readonly leaving: PeopleLeaving,
    private readonly reservations: StaffReservations,
    private readonly libraryProposals: LibraryProposals,
    private readonly eventPin: EventPin,
  ) {}

  /** Who works on the calling task's floor, oldest hire first. */
  async colleagues(
    taskId: string,
  ): Promise<Result<readonly Colleague[], TaskNotFoundFailure | TeamworkFailure>> {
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
            agentTypeTitle: this.titleOf(types, member.agentTypeId),
            ...(department ? { department } : {}),
            isYou: member.id === task.staffId,
            status: this.staffing.isBusy(member.id, tasks)
              ? 'working'
              : this.staffing.hasWork(member.id, tasks)
                ? 'has work'
                : 'free',
            openTasks: tasks.filter((t) => t.staffId === member.id && this.taskLifecycle.isOpen(t))
              .length,
          };
        }),
    );
  }

  /**
   * A person, mid-turn, gives part of their task to a colleague of an agent type as a sub-task, and decides who takes it:
   * anyone of the type (someone free, else the least busy), a colleague by name, or a new hire. The sub-task works in the
   * task's folder, in the task's run mode, and starts at once unless the office is at its limit. A sub-task cannot delegate.
   * Whoever takes it is reserved from the moment they are picked or hired until the sub-task is saved, so no sweep lets
   * them go with the sub-task on its way to them.
   */
  async delegate(taskId: string, input: DelegateInput): Promise<Result<string, TeamworkFailure>> {
    const brief = input.brief.trim();
    if (!brief)
      return this.refuse(
        'Write a brief: what the colleague should do, with everything they need to know.',
      );
    const from = this.journal.get(taskId);
    if (!from) return this.refuse('That task does not exist.');
    if (this.settings.current().teamwork === 'alone') {
      return this.refuse(
        'The office has people work alone, so nothing goes to colleagues. Do this part yourself, or say in your reply ' +
          'what is left and which agent type could do it.',
      );
    }
    if (this.taskLifecycle.isSubTask(from)) {
      return this.refuse(
        'This is a sub-task, which cannot be delegated further. Do your part, and say in your reply what is left and who ' +
          'could do it: your reply goes back to the colleague who gave you this work.',
      );
    }
    if (!this.taskLifecycle.isActive(from))
      return this.refuse(`Only a task in a turn can delegate; this one is ${from.status}.`);
    const [owned, unknown] = this.ownedScenarios(from, input.scenarios ?? []);
    if (unknown) return Fail(unknown);
    const [plan, planFailure] = await this.floorplan(from.floorId);
    if (planFailure) return Fail(planFailure);
    const [target, typeFailure] = this.findType(plan, input.agentType, from);
    if (typeFailure) return Fail(typeFailure);
    const [chosen, choiceFailure] = this.choose(plan, target, input.to);
    if (choiceFailure) return Fail(choiceFailure);

    const [taken, takenFailure] = await this.take(plan, target, chosen);
    if (takenFailure) return Fail(takenFailure);
    try {
      this.saveSubTask(plan, from, target, taken.person, brief, owned);
    } finally {
      this.reservations.release(taken.person.id);
    }
    this.runner.pump();
    const [floor] = await this.floors.get(from.floorId);
    const department = floor?.departments.find((d) => d.id === taken.person.departmentId)?.name;
    return Ok(
      this.teamwork.describeDelegation(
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

  /** The sub-task, in the journal, for the person who takes it. */
  private saveSubTask(
    plan: Floorplan,
    from: Task,
    target: AgentType,
    person: StaffMember,
    brief: string,
    owned: readonly SpecScenario[],
  ): void {
    const by = this.by(plan, from);
    // The brief is not empty, so the sub-task is valid.
    const task = this.taskLifecycle.createTask({
      id: this.ids.newId('sub'),
      floorId: from.floorId,
      staffId: person.id,
      agentTypeId: target.id,
      harnessId: this.agentTypeRules.harnessIdOf(target, this.settings.current().officeHarnessId),
      prompt: this.teamwork.subTaskPrompt(
        brief,
        by.who,
        from.title,
        this.specChangeText.briefBlock(owned),
      ),
      runMode: from.runMode,
      ...(from.levels ? { levels: from.levels } : {}),
      now: this.clock.now(),
      parentTaskId: from.id,
      ...this.roundOf(from),
    })[0]!;
    this.journal.save(task);
  }

  /**
   * A task that came from one held to careful mode by an event trigger, its own or that of one it came from, starts with
   * its own mark, so the pin does not lift when the one it came from stops or ends its turn while it still runs. Only top-level tasks delegate or start tasks.
   */
  private roundOf(from: Task): { eventRound?: true } {
    return this.eventPin.stateOf(from, (id) => this.journal.get(id)) === 'free'
      ? {}
      : { eventRound: true };
  }

  /**
   * The scenarios a colleague owns, by their ids, of the intended change of the delegating task's tree, in the change's
   * order. An id the change does not have is refused, naming the ones it has.
   */
  private ownedScenarios(
    from: Task,
    ids: readonly string[],
  ): Result<readonly SpecScenario[], DelegationRefusedFailure> {
    if (ids.length === 0) return Ok([]);
    const change = this.specChanges.of(from.parentTaskId ?? from.id);
    const known = change ? this.intendedChanges.scenarios(change.deltas) : [];
    const unknown = ids.filter((id) => !known.some((scenario) => scenario.id === id));
    if (unknown.length > 0) {
      const has =
        known.length > 0
          ? `It has: ${known.map((scenario) => scenario.id).join(', ')}.`
          : 'It has none: record it with spec_intend first.';
      return Fail(
        new DelegationRefusedFailure(
          `These scenarios are not in your task's intended change: ${unknown.join(', ')}. ${has}`,
        ),
      );
    }
    return Ok(known.filter((scenario) => ids.includes(scenario.id)));
  }

  /**
   * Starts a task of the user's own from another task, when the office split the user's request into separate tasks: on the
   * same floor, in the same run mode, in its own folder. The office picks its type unless one is named, and never splits it
   * again. A sub-task cannot start tasks.
   */
  async startTask(taskId: string, input: StartTaskInput): Promise<Result<string, TeamworkFailure>> {
    const prompt = input.prompt.trim();
    if (!prompt)
      return this.refuse(
        'Write the task: a one-line title, then what to do and what done looks like.',
      );
    const from = this.journal.get(taskId);
    if (!from) return this.refuse('That task is no longer open.');
    if (this.taskLifecycle.isSubTask(from)) {
      return this.refuse(
        'A sub-task cannot start tasks of its own: say in your reply which tasks should be started.',
      );
    }
    const [plan, planFailure] = await this.floorplan(from.floorId);
    if (planFailure) return Fail(planFailure);
    const named = input.agentType?.trim();
    const [type, typeFailure] = named ? this.findType(plan, named, from) : [undefined, undefined];
    if (typeFailure) return Fail(typeFailure);
    const [started, failure] = await this.tasks.create({
      floorId: from.floorId,
      prompt: this.teamwork.startedPrompt(prompt, this.by(plan, from).who, from.title),
      target: type ? { kind: 'agentType', agentTypeId: type.id } : { kind: 'auto' },
      runMode: from.runMode,
      maySplit: false,
      startedFrom: from.id,
      ...this.roundOf(from),
    });
    if (failure) return this.refuse(this.messageOf(failure, 'The office could not start it.'));
    const typeTitle = this.titleOf(plan.types, started.task.agentTypeId);
    return Ok(
      this.teamwork.describeStarted(
        started.task.title,
        started.outcome,
        this.teamwork.who(started.staffName, typeTitle),
      ),
    );
  }

  /**
   * The lead of a task lets a colleague go from it: their part stops and closes without a report, and they no longer belong
   * to the task, so they leave the floor once nothing else holds them. Delegating to them by name while they are still
   * here brings them back.
   */
  async dismiss(taskId: string, name: string): Promise<Result<string, TeamworkFailure>> {
    const from = this.journal.get(taskId);
    if (!from) return this.refuse('That task does not exist.');
    if (this.taskLifecycle.isSubTask(from)) {
      return this.refuse(
        'This is a sub-task, which has nobody to dismiss: only the lead of the task lets colleagues go.',
      );
    }
    const [plan, planFailure] = await this.floorplan(from.floorId);
    if (planFailure) return Fail(planFailure);
    const wanted = name.trim();
    const person = plan.people.find((m) => m.name.toLowerCase() === wanted.toLowerCase());
    const theirs = plan.tasks.filter(
      (t) => person && t.parentTaskId === from.id && t.staffId === person.id && !t.dismissedAt,
    );
    if (!person || theirs.length === 0) {
      return this.refuse(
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
    await this.leaving.sweep(from.floorId);
    return Ok(this.teamwork.describeDismissal(person.name));
  }

  /**
   * A turn ended. A sub-task reports to its task and closes, which frees its person; a task takes in the reports that waited
   * for it. When the office keeps hand-offs few, the reports wait for every sub-task of the task and go together.
   */
  async turnEnded(task: Task): Promise<void> {
    const parentId = task.parentTaskId ?? task.id;
    const ended = this.journal
      .all()
      .filter((t) => t.parentTaskId === parentId && t.status === 'idle');
    if (this.settings.current().teamwork !== 'lean') {
      for (const subTask of this.taskLifecycle.isSubTask(task) ? [task] : ended)
        await this.report(parentId, [subTask]);
      return;
    }
    const going = this.journal
      .all()
      .some((t) => t.parentTaskId === parentId && GOING.includes(t.status));
    if (!going && ended.length > 0) await this.report(parentId, ended);
  }

  /**
   * The sub-tasks' last replies go to their task's person, in one message, and the sub-tasks close. A stopped or failed task
   * takes no message: the reports wait and go after its next turn. A closed task gets none.
   */
  private async report(parentId: string, subTasks: readonly Task[]): Promise<void> {
    const parent = this.journal.get(parentId);
    if (parent?.status === 'stopped' || parent?.status === 'failed') return;
    if (parent && this.taskLifecycle.isOpen(parent)) {
      const [plan] = await this.floorplan(parent.floorId);
      const reports: string[] = [];
      for (const subTask of subTasks) {
        const person = plan?.people.find((m) => m.id === subTask.staffId);
        const by = this.teamwork.who(
          person?.name,
          this.titleOf(plan?.types ?? [], subTask.agentTypeId),
        );
        const [entries] = await this.journal.transcript(subTask.id);
        const replies = (entries ?? []).flatMap((entry) =>
          entry.kind === 'agent' ? [entry.text] : [],
        );
        reports.push(this.teamwork.reportMessage(by, subTask.title, replies.at(-1)));
      }
      await this.tasks.send(parent.id, reports.join('\n\n---\n\n'));
    }
    for (const subTask of subTasks) await this.tasks.close(subTask.id);
  }

  /** Who gives the work out: "Rui (Developer)", for the brief, and their name, for the notice. */
  private by(plan: Floorplan, from: Task): { readonly who: string; readonly name?: string } {
    const person = plan.people.find((m) => m.id === from.staffId);
    return {
      who: this.teamwork.who(person?.name, this.titleOf(plan.types, from.agentTypeId)),
      ...(person ? { name: person.name } : {}),
    };
  }

  /** The agent's staffing choice: a person of the type, or a hire. */
  private choose(
    plan: Floorplan,
    target: AgentType,
    to: string | undefined,
  ): Result<Chosen, DelegationRefusedFailure> {
    const choice = to?.trim() ?? '';
    const { maxWorking, autoHire } = this.settings.current();
    const hiring = this.staffingPolicies.autoHireOn(plan.floor, autoHire);
    if (choice.toLowerCase() === TO_NEW_HIRE) {
      if (!hiring) {
        return this.refuse(
          'Automatic hiring is off on this floor, so the office cannot hire. Give it to someone who works here.',
        );
      }
      if (this.staffing.peopleWorking(plan.tasks) >= maxWorking) {
        return this.refuse(
          `The office is at its limit of ${maxWorking} people working at once, so it cannot hire now. Give it to someone ` +
            'who works here.',
        );
      }
      return Ok({ kind: 'hire' });
    }
    const ofType = plan.people.filter((m) => m.agentTypeId === target.id);
    if (!choice || choice.toLowerCase() === TO_ANYONE) {
      const openTasks = (m: StaffMember) =>
        plan.tasks.filter((t) => t.staffId === m.id && this.taskLifecycle.isOpen(t)).length;
      const [first] = [...ofType].sort(
        (a, b) =>
          Number(this.staffing.hasWork(a.id, plan.tasks)) -
            Number(this.staffing.hasWork(b.id, plan.tasks)) ||
          openTasks(a) - openTasks(b) ||
          a.hiredAt.localeCompare(b.hiredAt),
      );
      if (first) return Ok({ kind: 'person', person: first });
      if (hiring) return Ok({ kind: 'hire' });
      return this.refuse(
        `Nobody on this floor is a ${target.title}, and automatic hiring is off on this floor, so nobody can take it.`,
      );
    }
    const named = plan.people.find((m) => m.name.toLowerCase() === choice.toLowerCase());
    if (!named) {
      return this.refuse(
        `Nobody called "${choice}" works on this floor. colleagues_list shows who does; or use to "${TO_ANYONE}" or ` +
          `"${TO_NEW_HIRE}".`,
      );
    }
    if (named.agentTypeId !== target.id) {
      return this.refuse(
        `${named.name} is not a ${target.title}. Hand it to a ${target.title}, or name ${target.id} only with someone of ` +
          'that type.',
      );
    }
    return Ok({ kind: 'person', person: named });
  }

  /**
   * Whoever was chosen takes the sub-task: hired now, or there already, starting now or once the office has room. They come
   * back reserved for it; the caller releases them once the sub-task is saved.
   */
  private async take(
    plan: Floorplan,
    target: AgentType,
    chosen: Chosen,
  ): Promise<
    Result<
      { readonly person: StaffMember; readonly outcome: 'assigned' | 'hired' | 'queued' },
      TeamworkFailure
    >
  > {
    if (chosen.kind === 'person') {
      const [, goneFailure] = await this.held(chosen.person);
      if (goneFailure) return Fail(goneFailure);
      const { decision } = this.staffing.checkForPerson(
        chosen.person,
        plan.tasks,
        this.settings.current().maxWorking,
      );
      return Ok({
        person: chosen.person,
        outcome: decision.kind === 'queue' ? 'queued' : 'assigned',
      });
    }
    const [hired, failure] = await this.staffService.hireForTask({
      floorId: plan.floor.id,
      agentTypeId: target.id,
      name: await this.names.pick(plan.people.map((m) => m.name)),
      department: this.staffing.departmentFor(plan.floor, target, plan.people),
      // Reserved by the staff service before they are on the floor.
      reserve: true,
    });
    if (failure) return this.refuse(this.messageOf(failure, 'The office could not hire anyone.'));
    return Ok({ person: hired, outcome: 'hired' });
  }

  /**
   * The person picked, reserved for the sub-task now. They were picked from the floor as read before, so one who has left
   * since, or is on their way out, is let go of again and refused.
   */
  private async held(person: StaffMember): Promise<Result<void, TeamworkFailure>> {
    this.reservations.reserve(person.id);
    const leaving = this.staffService.isLeaving(person.id);
    const [current, failure] = await this.staff.get(person.id);
    if (!failure && current && !leaving) return Ok(undefined);
    this.reservations.release(person.id);
    if (failure) return Fail(failure);
    return this.refuse(
      `${person.name} has just left the floor. Delegate again: colleagues_list shows who works here now.`,
    );
  }

  private async floorplan(floorId: string): Promise<Result<Floorplan, TeamworkFailure>> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return this.refuse('The floor of this task was removed.');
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

  private refuse<T>(message: string): Result<T, DelegationRefusedFailure> {
    return Fail(new DelegationRefusedFailure(message));
  }

  /** A failure in words: its message or reason when it has one. */
  private messageOf(failure: object, fallback: string): string {
    const message = 'message' in failure ? failure.message : undefined;
    const reason = 'reason' in failure ? failure.reason : undefined;
    return typeof message === 'string' ? message : typeof reason === 'string' ? reason : fallback;
  }

  private titleOf(types: readonly AgentType[], agentTypeId: string): string {
    return types.find((type) => type.id === agentTypeId)?.title ?? agentTypeId;
  }

  /** An agent type by its id or its title, as an agent names it. */
  private findType(
    plan: Pick<Floorplan, 'types' | 'tasks'>,
    name: string,
    from: Task,
  ): Result<AgentType, DelegationRefusedFailure> {
    const wanted = name.trim().toLowerCase();
    // A type another task proposed is not the office's to hand work to until the user keeps it.
    const choices = plan.types.filter(
      (type) => !type.hidden && this.libraryProposals.visibleTo(type.proposal, from, plan.tasks),
    );
    const found = choices.find(
      (type) => type.id.toLowerCase() === wanted || type.title.toLowerCase() === wanted,
    );
    if (found) return Ok(found);
    const known = [...choices]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((type) => `${type.id} (${type.title})`)
      .join(', ');
    return this.refuse(`There is no agent type called "${name.trim()}". The office has: ${known}.`);
  }
}
