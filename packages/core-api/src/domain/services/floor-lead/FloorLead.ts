import type { LeadEntry, LeadEntryKind } from '@cubo/contract/kernel/Lead';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LeadEntriesRepository } from '../../../repositories/lead-entries-repository/LeadEntriesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { AgentType } from '../../models/AgentType';
import type { Floor } from '../../models/Floor';
import { FloorHasLeadFailure } from '../../models/FloorHasLeadFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorRules } from '../../models/FloorRules';
import type { HiddenAgentTypeFailure } from '../../models/HiddenAgentTypeFailure';
import type { InvalidStaffFailure } from '../../models/InvalidStaffFailure';
import { MAX_ANSWERS_IN_A_ROW } from '../../models/LeadAnswer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LeadAnswerText } from '../../models/LeadAnswerText';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Staffing } from '../../models/Staffing';
import type { StaffMember } from '../../models/StaffMember';
import { StaffNotFoundFailure } from '../../models/StaffNotFoundFailure';
import { StaffNotOnFloorFailure } from '../../models/StaffNotOnFloorFailure';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { MAX_OPTIONS, type ReplyQuestion } from '../../models/TurnReading';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeOracle } from '../office-oracle/OfficeOracle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
import { type HireFailure, StaffService } from '../staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

/** How many entries the seats keep, every floor together: the oldest go first. */
export const MAX_LEAD_ENTRIES = 300;

/** What the lead made of a person's questions: it answered them all, or they go to the user, with its suggestions. */
export type LeadDecision =
  | { readonly kind: 'answered'; readonly message: string }
  | { readonly kind: 'user'; readonly questions: readonly ReplyQuestion[] };

export type SeatFailure =
  | FloorNotFoundFailure
  | StaffNotFoundFailure
  | StaffNotOnFloorFailure
  | HiddenAgentTypeFailure
  | InvalidStaffFailure
  | StorageFailure;

export type HireLeadFailure = FloorHasLeadFailure | HireFailure | SeatFailure;

/** The person at a floor's head desk, the floor, and their agent type when it is still there. */
export type Seated = {
  readonly floor: Floor;
  readonly lead: StaffMember;
  readonly type: AgentType | undefined;
};

/** What the seat log keeps of something the director did. */
export type Entry = Omit<LeadEntry, 'id' | 'at' | 'floorId' | 'leadId' | 'leadName'>;

/**
 * A floor's lead, which the user sees as the floor director: any person on the floor, whatever their agent type, sits at
 * the head desk, in a department of their own. The director hands out the work the office decides about, answers its
 * people's questions when it can settle them all, and proposes rules for the user's OK. It changes no rule and no
 * autonomy. The seat keeps a log of what it did, newest first, whoever sat there.
 */
@Injectable()
export class FloorLead {
  private entries: readonly LeadEntry[] = [];

  constructor(
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly rules: RulesService,
    private readonly store: LeadEntriesRepository,
    private readonly oracle: OfficeOracle,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    @Inject(forwardRef(() => StaffService)) private readonly staffing: StaffService,
    private readonly floorRules: FloorRules,
    private readonly staffingCheck: Staffing,
    private readonly leadAnswerText: LeadAnswerText,
    private readonly journal: TaskJournal,
    private readonly taskLifecycle: TaskLifecycle,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [entries, failure] = await this.store.list();
    if (failure) return Fail(failure);
    this.entries = [...entries].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_LEAD_ENTRIES);
    return Ok(undefined);
  }

  list(): readonly LeadEntry[] {
    return this.entries;
  }

  /**
   * Seats a person of the floor at its head desk, in the director's office, or, with `null`, leaves the desk empty. Whoever
   * leaves the desk goes back to the department the staffing rules pick; an empty director's office goes away.
   */
  async seat(floorId: string, staffId: string | null): Promise<Result<void, SeatFailure>> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const before = await this.seatedOn(floor.id);
    if (staffId === null) {
      if (!floor.lead) return Ok(undefined);
      const { lead: _lead, ...empty } = floor;
      const [, saveFailure] = await this.floors.save(empty);
      if (saveFailure) return Fail(saveFailure);
      if (before) {
        this.record(floor.id, before.lead, { kind: 'left' });
        const [, movedFailure] = await this.moveOut(before.lead);
        if (movedFailure) return Fail(movedFailure);
      }
      this.events.publish({ type: 'office.changed' });
      return Ok(undefined);
    }
    const [member, memberFailure] = await this.staff.get(staffId);
    if (memberFailure) return Fail(memberFailure);
    if (!member) return Fail(new StaffNotFoundFailure(staffId));
    if (member.floorId !== floor.id) return Fail(new StaffNotOnFloorFailure(staffId, floor.id));
    if (before?.lead.id === member.id) return Ok(undefined);
    const office = this.floorRules.directorDepartment(floor, { id: this.ids.newId('lead') });
    const [, saveFailure] = await this.floors.save({
      ...office.floor,
      lead: { staffId: member.id, since: this.clock.now() },
    });
    if (saveFailure) return Fail(saveFailure);
    if (member.departmentId !== office.department.id) {
      const [, movedFailure] = await this.staffing.update(member.id, {
        departmentId: office.department.id,
      });
      if (movedFailure) return Fail(movedFailure);
    }
    if (before) {
      this.record(floor.id, before.lead, { kind: 'left' });
      const [, movedFailure] = await this.moveOut(before.lead);
      if (movedFailure) return Fail(movedFailure);
    }
    this.record(floor.id, member, { kind: 'seated' });
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /**
   * The user hires a floor director: a new person of the type, straight into the director's office, seated at the head
   * desk. A floor whose desk is taken keeps its director: the user unseats them first.
   */
  async hire(floorId: string, agentTypeId: string): Promise<Result<StaffMember, HireLeadFailure>> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    if (await this.seatedOn(floor.id)) return Fail(new FloorHasLeadFailure(floor.id));
    const office = this.floorRules.directorDepartment(floor, { id: this.ids.newId('lead') });
    const [, saveFailure] = await this.floors.save(office.floor);
    if (saveFailure) return Fail(saveFailure);
    const [member, hireFailure] = await this.staffing.hire({
      floorId: floor.id,
      departmentId: office.department.id,
      agentTypeId,
    });
    if (hireFailure) {
      // Nobody was hired: the floor goes back to how it was, without an empty director's office.
      await this.floors.save(floor);
      return Fail(hireFailure);
    }
    const [, seatFailure] = await this.seat(floor.id, member.id);
    if (seatFailure) return Fail(seatFailure);
    return Ok(member);
  }

  /** The person at the floor's head desk, while they still work on the floor. */
  director(floorId: string): Promise<Seated | undefined> {
    return this.seatedOn(floorId);
  }

  /** Keeps something the director did in the seat's log. */
  note(floorId: string, director: StaffMember, entry: Entry & { kind: LeadEntryKind }): void {
    this.record(floorId, director, entry);
  }

  /** A person leaving the head desk goes from the director's office to the department the staffing rules pick. */
  private async moveOut(member: StaffMember): Promise<Result<void, SeatFailure>> {
    const [floor, floorFailure] = await this.floors.get(member.floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor || !this.floorRules.findDepartment(floor, member.departmentId)?.director)
      return Ok(undefined);
    const [type] = await this.agentTypes.get(member.agentTypeId);
    const [everyone, listFailure] = await this.staff.list();
    if (listFailure) return Fail(listFailure);
    if (!type) return Ok(undefined);
    const choice = this.staffingCheck.departmentFor(floor, type, everyone);
    const departmentId = choice.kind === 'existing' ? choice.department.id : this.ids.newId('lead');
    if (choice.kind === 'new') {
      const [withDepartment] = this.floorRules.addDepartment(floor, {
        id: departmentId,
        name: choice.name,
        defaultAgentTypeId: type.id,
      });
      // A department of that name is the director's own: the person stays where they are.
      if (!withDepartment) return Ok(undefined);
      const [, saveFailure] = await this.floors.save(withDepartment);
      if (saveFailure) return Fail(saveFailure);
    }
    const [, movedFailure] = await this.staffing.update(member.id, { departmentId });
    return movedFailure ? Fail(movedFailure) : Ok(undefined);
  }

  /** How the triage question opens on a floor with a lead: the lead hands out the work. */
  async triagePreface(floorId: string): Promise<string> {
    const seated = await this.seatedOn(floorId);
    return seated ? this.leadAnswerText.leadTriagePreface(seated.lead.name, seated.floor.name) : '';
  }

  /** The lead handed a task out: the log keeps who got it. */
  async gave(task: Task, staffName?: string): Promise<void> {
    const seated = await this.seatedOn(task.floorId);
    if (!seated) return;
    this.record(task.floorId, seated.lead, {
      kind: 'gave',
      taskId: task.id,
      taskTitle: task.title,
      ...(task.staffId ? { staffId: task.staffId } : {}),
      ...(staffName ? { text: staffName } : {}),
    });
  }

  /**
   * A person's turn ended asking questions: the lead answers them when it can settle them all. Otherwise they go to the
   * user, with what the lead would answer first among the quick answers. A lead's own questions, and the questions of a
   * task the lead answered too often in a row, go to the user.
   */
  async answer(
    task: Task,
    reply: string,
    questions: readonly ReplyQuestion[],
  ): Promise<LeadDecision> {
    const toUser: LeadDecision = { kind: 'user', questions };
    const seated = await this.seatedOn(task.floorId);
    if (!seated || !task.staffId || task.staffId === seated.lead.id) return toUser;
    const { floor } = seated;
    const about = { taskId: task.id, taskTitle: task.title, staffId: task.staffId };
    if (this.answeredInARow(task.id) >= MAX_ANSWERS_IN_A_ROW) {
      this.record(floor.id, seated.lead, { kind: 'passed', ...about });
      return toUser;
    }
    const [person] = await this.staff.get(task.staffId);
    const [personType] = await this.agentTypes.get(task.agentTypeId);
    const instructions = this.rules
      .forPlace({ floorId: floor.id, agentTypeId: task.agentTypeId })
      .filter((rule) => rule.kind === 'instruction')
      .map((rule) => rule.text);
    const [answer, failure] = await this.oracle.askInLine({
      kind: 'lead',
      floorId: floor.id,
      folder: this.taskLifecycle.folderOf(task, this.journal.parentOf(task)),
      instruction: this.leadAnswerText.leadAnswerInstruction({
        lead: { name: seated.lead.name, instructions: seated.type?.instructions },
        floorName: floor.name,
        person: {
          name: person?.name ?? task.agentTypeId,
          type: personType?.title ?? task.agentTypeId,
        },
        task: { title: task.title, prompt: task.prompt },
        reply,
        questions,
        instructions,
      }),
      ...(seated.type ? { harnessId: seated.type.harnessId } : {}),
    });
    if (failure) return toUser;
    const read = this.leadAnswerText.parseLeadAnswer(answer, questions.length);
    if (read.rule) {
      const [rule] = await this.rules.add({
        kind: 'instruction',
        title: read.rule.title,
        text: read.rule.text,
        floorId: floor.id,
        proposedBy: { name: seated.lead.name, taskId: task.id },
        suggested: true,
      });
      if (rule)
        this.record(floor.id, seated.lead, { kind: 'proposed', ...about, text: rule.title });
    }
    const answers = read.answers.flatMap((each) => (each ? [each] : []));
    if (answers.length === questions.length) {
      const message = this.leadAnswerText.leadAnswerMessage(seated.lead.name, questions, answers);
      this.record(floor.id, seated.lead, { kind: 'answered', ...about, text: message });
      this.events.publish({
        type: 'notice',
        notice: {
          kind: 'leadAnswered',
          taskId: task.id,
          title: task.title,
          staffId: task.staffId,
          leadName: seated.lead.name,
          count: questions.length,
        },
      });
      return { kind: 'answered', message };
    }
    this.record(floor.id, seated.lead, {
      kind: 'passed',
      ...about,
      text: `${answers.length}/${questions.length}`,
    });
    return {
      kind: 'user',
      questions: this.leadAnswerText.withSuggestions(questions, read.answers, MAX_OPTIONS),
    };
  }

  /** The person at the floor's head desk, while they still work on the floor. */
  private async seatedOn(floorId: string): Promise<Seated | undefined> {
    const [floor] = await this.floors.get(floorId);
    if (!floor?.lead) return undefined;
    const [lead] = await this.staff.get(floor.lead.staffId);
    if (!lead || lead.floorId !== floor.id) return undefined;
    const [type] = await this.agentTypes.get(lead.agentTypeId);
    return { floor, lead, type };
  }

  /** How many times in a row the lead answered a task's questions, since they last went to the user. */
  private answeredInARow(taskId: string): number {
    let count = 0;
    for (const entry of this.entries) {
      if (entry.taskId !== taskId) continue;
      if (entry.kind === 'passed') break;
      if (entry.kind === 'answered') count += 1;
    }
    return count;
  }

  private record(floorId: string, lead: StaffMember, entry: Entry & { kind: LeadEntryKind }): void {
    const kept: LeadEntry = {
      id: this.ids.newId('lead'),
      floorId,
      at: this.clock.now(),
      leadId: lead.id,
      leadName: lead.name,
      ...entry,
    };
    const all = [kept, ...this.entries];
    for (const gone of all.slice(MAX_LEAD_ENTRIES)) void this.store.remove(gone.id);
    this.entries = all.slice(0, MAX_LEAD_ENTRIES);
    void this.store.save(kept);
    this.events.publish({ type: 'office.changed' });
  }
}
