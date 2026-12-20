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
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IntendedChanges } from '../../models/IntendedChanges';
import { type LeadAnswer, MAX_ANSWERS_IN_A_ROW } from '../../models/LeadAnswer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LeadAnswerText } from '../../models/LeadAnswerText';
import type { SpecCapability } from '../../models/SpecCapability';
import type { Contradiction, SpecChange } from '../../models/SpecChange';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeText } from '../../models/SpecChangeText';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecText } from '../../models/SpecText';
import type { StaffMember } from '../../models/StaffMember';
import type { StorageFailure } from '../../models/StorageFailure';
import type { PermissionRequest, Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCards } from '../../models/TaskCard';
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
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../spec-service/SpecService';
import { type HireFailure, StaffService } from '../staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCardBoard } from '../task-card-board/TaskCardBoard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

/** How many entries the seats keep, every floor together: the oldest go first. */
export const MAX_LEAD_ENTRIES = 300;

/** What the lead made of a person's questions: it answered them all, or they go to the user, with its suggestions. */
export type LeadDecision =
  | { readonly kind: 'answered'; readonly message: string }
  | { readonly kind: 'user'; readonly questions: readonly ReplyQuestion[] };

/** What the lead made of a question asked mid-turn: the option it picked, or the user's, with the option it leaned to. */
export type MidTurnDecision =
  | { readonly kind: 'answered'; readonly optionId: string; readonly by: string }
  | { readonly kind: 'user'; readonly recommendedOptionId?: string };

/** The lead asked about a task's questions, and what it said. */
type Consulted = {
  readonly seated: Seated;
  readonly about: { readonly taskId: string; readonly taskTitle: string; readonly staffId: string };
  readonly read: LeadAnswer;
};

export type HireLeadFailure = FloorHasLeadFailure | HireFailure;

/** The person at a floor's head desk, the floor, and their agent type when it is still there. */
export type Seated = {
  readonly floor: Floor;
  readonly lead: StaffMember;
  readonly type: AgentType | undefined;
};

/** What the seat log keeps of something the director did. */
export type Entry = Omit<LeadEntry, 'id' | 'at' | 'floorId' | 'leadId' | 'leadName'>;

/**
 * A floor's lead, which the user sees as the floor director: a person the user hires for the head desk, in a department
 * of their own, who stays until fired. The director hands out the work the office decides about, answers its
 * people's questions when it can settle them all, and proposes rules for the user's OK. It changes no rule and no
 * autonomy. The seat keeps a log of what it did, newest first, whoever sat there.
 */
@Injectable()
export class FloorLead {
  private entries: readonly LeadEntry[] = [];
  /** The hire under way on each floor, so a second one waits for it and finds the desk taken. */
  private readonly hirings = new Map<string, Promise<unknown>>();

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
    private readonly leadAnswerText: LeadAnswerText,
    private readonly journal: TaskJournal,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly cardBoard: TaskCardBoard,
    private readonly taskCards: TaskCards,
    private readonly spec: SpecService,
    private readonly specChanges: SpecChangeService,
    private readonly specChangeText: SpecChangeText,
    private readonly specText: SpecText,
    private readonly intended: IntendedChanges,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [entries, failure] = await this.store.list();
    if (failure) return Fail(failure);
    const [kept] = this.trimmed([...entries].sort((a, b) => b.at.localeCompare(a.at)));
    this.entries = kept;
    return Ok(undefined);
  }

  /** Removes an entry from the log and the store, as when a conflict it told about is over. */
  forget(entryId: string): void {
    if (!this.entries.some((entry) => entry.id === entryId)) return;
    this.entries = this.entries.filter((entry) => entry.id !== entryId);
    void this.store.remove(entryId);
    this.events.publish({ type: 'office.changed' });
  }

  list(): readonly LeadEntry[] {
    return this.entries;
  }

  /**
   * The user hires the floor's director: a new person of the floor director type, straight into the director's office,
   * seated at the head desk. They stay until they are fired; a floor whose desk is taken keeps its director.
   */
  async hire(floorId: string): Promise<Result<StaffMember, HireLeadFailure>> {
    const before = this.hirings.get(floorId) ?? Promise.resolve();
    const hiring = before.catch(() => undefined).then(() => this.hireNow(floorId));
    this.hirings.set(floorId, hiring);
    try {
      return await hiring;
    } finally {
      if (this.hirings.get(floorId) === hiring) this.hirings.delete(floorId);
    }
  }

  private async hireNow(floorId: string): Promise<Result<StaffMember, HireLeadFailure>> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    if (await this.seatedOn(floor.id)) return Fail(new FloorHasLeadFailure(floor.id));
    const office = this.floorRules.directorDepartment(floor, { id: this.ids.newId('lead') });
    const [, saveFailure] = await this.floors.save(office.floor);
    if (saveFailure) return Fail(saveFailure);
    const [member, hireFailure] = await this.staffing.hireDirector({
      floorId: floor.id,
      departmentId: office.department.id,
    });
    if (hireFailure) {
      // Nobody was hired: the floor goes back to how it was, without an empty director's office.
      await this.floors.save(floor);
      return Fail(hireFailure);
    }
    const [, seatFailure] = await this.seatHired(office.floor, member);
    if (seatFailure) return Fail(seatFailure);
    return Ok(member);
  }

  /**
   * The director leaves the office: the head desk is left empty, and the log keeps that they left. The overlaps they were
   * told about are forgotten, so the next director hears of the ones still on.
   */
  async leave(member: StaffMember): Promise<Result<void, StorageFailure>> {
    const [floor, floorFailure] = await this.floors.get(member.floorId);
    if (floorFailure) return Fail(floorFailure);
    if (floor?.lead?.staffId !== member.id) return Ok(undefined);
    const { lead: _lead, ...empty } = floor;
    const [, saveFailure] = await this.floors.save(empty);
    if (saveFailure) return Fail(saveFailure);
    for (const entry of this.conflictsOf(floor.id)) this.forget(entry.id);
    this.record(floor.id, member, { kind: 'left' });
    return Ok(undefined);
  }

  /**
   * The floor closes: its head desk is left empty first, so nothing opens a desk on it while its tasks go, and the overlaps
   * told on it are forgotten. Its records go with the floor's data folder, so the store is not written.
   */
  async floorClosing(floor: Floor): Promise<Result<void, StorageFailure>> {
    if (floor.lead) {
      const { lead: _lead, ...empty } = floor;
      const [, saveFailure] = await this.floors.save(empty);
      if (saveFailure) return Fail(saveFailure);
    }
    const told = new Set(this.conflictsOf(floor.id));
    this.entries = this.entries.filter((entry) => !told.has(entry));
    return Ok(undefined);
  }

  /** The overlaps the floor's director was told about. */
  private conflictsOf(floorId: string): readonly LeadEntry[] {
    return this.entries.filter((entry) => entry.kind === 'conflict' && entry.floorId === floorId);
  }

  /**
   * What the floor does, for the director's answer: the asking task's card and its parent's, the other cards, the
   * index of the floor's spec and the intended change of the asking task's tree. A task the board has no card for is
   * described by its own title and first line.
   */
  private async briefing(
    task: Task,
  ): Promise<{ asking: string; floor: string; spec: string; intended: string }> {
    const [cards, own, parent] = await Promise.all([
      this.cardBoard.cardsOf(task.floorId),
      this.cardBoard.cardOf(task.id),
      task.parentTaskId ? this.cardBoard.cardOf(task.parentTaskId) : undefined,
    ]);
    const asking = [own, parent].flatMap((card) => (card ? [card] : []));
    const others = cards.filter((card) => !asking.some((each) => each.taskId === card.taskId));
    return {
      asking:
        asking.length > 0
          ? asking.map((card) => this.taskCards.describe(card)).join('\n')
          : `${task.title}\nGoal: ${task.prompt.trim().split('\n', 1)[0]}`,
      floor: others.map((card) => this.taskCards.describe(card)).join('\n\n'),
      spec: this.spec.index(task.floorId),
      intended: this.intendedOf(task),
    };
  }

  /** The intended change of the task's tree, described; empty when it records none. */
  private intendedOf(task: Task): string {
    const change = this.specChanges.of(task.parentTaskId ?? task.id);
    return change ? this.specChangeText.describe(change) : '';
  }

  /**
   * Asks the director, once, whether a task's intended change contradicts a scenario the floor's spec keeps, and gives
   * the contradictions they name: about scenarios of the kept capabilities the change touches (holding a requirement it
   * changes or removes, or named by an add), never one the change itself changes or removes. Nothing is asked when the
   * change touches no kept capability, as when it only adds to new ones, or when the floor has no director; nothing
   * comes back when the model cannot answer. The question is written when its turn in the floor's line comes: a change
   * replaced or gone by then, or that no longer touches a kept capability, gives its turn up without asking the model.
   */
  async contradiction(task: Task, change: SpecChange): Promise<readonly Contradiction[]> {
    const seated = await this.seatedOn(task.floorId);
    if (!seated || this.touchedCapabilities(change).length === 0) return [];
    const { floor, lead, type } = seated;
    const given = new AbortController();
    let shown: readonly SpecCapability[] = [];
    const [answer, failure] = await this.oracle.askInFloorLine({
      kind: 'spec-check',
      floorId: floor.id,
      folder: this.taskLifecycle.folderOf(task, this.journal.parentOf(task)),
      signal: given.signal,
      instruction: async () => {
        shown = this.touchedCapabilities(change);
        // An aborted question is never opened: the turn goes to the next question in line.
        if (this.specChanges.of(change.id)?.updatedAt !== change.updatedAt) given.abort();
        if (shown.length === 0) given.abort();
        return this.specChangeText.contradictionInstruction({
          lead: { name: lead.name, instructions: type?.instructions },
          floorName: floor.name,
          change: this.specChangeText.describe(change),
          context: shown.map((capability) => this.specText.capabilityText(capability)).join('\n\n'),
        });
      },
      ...(type ? { harnessId: type.harnessId } : {}),
    });
    if (failure) return [];
    return this.specChangeText.parseContradiction(
      answer,
      shown,
      this.intended.touched(change.deltas),
    );
  }

  /** The floor's kept capabilities a change touches: holding a requirement it changes or removes, or named by an add. */
  private touchedCapabilities(change: SpecChange): readonly SpecCapability[] {
    const touched = this.intended.touched(change.deltas);
    const named = new Set(
      change.deltas.flatMap((delta) =>
        delta.kind === 'add' && delta.capabilityId ? [delta.capabilityId] : [],
      ),
    );
    return this.spec
      .kept(change.floorId)
      .filter(
        (capability) =>
          named.has(capability.id) ||
          capability.requirements.some((requirement) => touched.includes(requirement.id)),
      );
  }

  /** The person at the floor's head desk, while they still work on the floor. */
  director(floorId: string): Promise<Seated | undefined> {
    return this.seatedOn(floorId);
  }

  /** Keeps something the director did in the seat's log. */
  note(floorId: string, director: StaffMember, entry: Entry & { kind: LeadEntryKind }): void {
    this.record(floorId, director, entry);
  }

  /** Seats the director just hired, in their office, at the floor's head desk. */
  private async seatHired(
    floor: Floor,
    member: StaffMember,
  ): Promise<Result<void, StorageFailure>> {
    const [, saveFailure] = await this.floors.save({
      ...floor,
      lead: { staffId: member.id, since: this.clock.now() },
    });
    if (saveFailure) return Fail(saveFailure);
    this.record(floor.id, member, { kind: 'seated' });
    return Ok(undefined);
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
    const consulted = await this.consult(task, reply, questions, false);
    if (!consulted) return toUser;
    const { read } = consulted;
    const answers = read.answers.flatMap((each) => (each ? [each] : []));
    if (answers.length === questions.length) {
      const message = this.leadAnswerText.leadAnswerMessage(
        consulted.seated.lead.name,
        questions,
        answers,
      );
      this.answered(consulted, message, questions.length);
      return { kind: 'answered', message };
    }
    this.passed(consulted, `${answers.length}/${questions.length}`);
    return {
      kind: 'user',
      questions: this.leadAnswerText.withSuggestions(questions, read.answers, MAX_OPTIONS),
    };
  }

  /**
   * A person asks the user to pick an option in the middle of their turn: the lead picks one when it can settle it, and
   * otherwise the question stays the user's, with the option the lead leaned to recommended. Only an answer that names
   * one option exactly counts; the refusals are not the lead's to pick.
   */
  async answerMidTurn(task: Task, request: PermissionRequest): Promise<MidTurnDecision> {
    const options = request.options.filter((option) => !option.kind.startsWith('reject'));
    // Only refusals on offer: nothing is the director's to pick.
    if (options.length === 0) return { kind: 'user' };
    const question: ReplyQuestion = {
      text: request.title,
      options: options.map((option) => option.name),
    };
    const consulted = await this.consult(task, request.detail ?? '', [question], true);
    if (!consulted) return { kind: 'user' };
    const said = consulted.read.answers[0]?.trim().toLowerCase() ?? '';
    const picked = options.find((option) => option.name.trim().toLowerCase() === said);
    if (picked) {
      const message = this.leadAnswerText.leadAnswerMessage(
        consulted.seated.lead.name,
        [question],
        [picked.name],
      );
      this.answered(consulted, message, 1);
      return { kind: 'answered', optionId: picked.id, by: consulted.seated.lead.name };
    }
    this.passed(consulted, '0/1');
    const named = said
      ? options.filter((option) => said.includes(option.name.trim().toLowerCase()))
      : [];
    return named.length === 1
      ? { kind: 'user', recommendedOptionId: named[0]!.id }
      : { kind: 'user' };
  }

  /**
   * Asks the lead about a person's questions in its floor's line, and proposes the rule it gives for the user's OK.
   * Nothing when the floor has no lead, the questions are the lead's own or a task without a person's, the lead
   * answered the task too often in a row, or its model could not answer.
   */
  private async consult(
    task: Task,
    reply: string,
    questions: readonly ReplyQuestion[],
    midTurn: boolean,
  ): Promise<Consulted | undefined> {
    const seated = await this.seatedOn(task.floorId);
    if (!seated || !task.staffId || task.staffId === seated.lead.id) return undefined;
    const { floor } = seated;
    const about = { taskId: task.id, taskTitle: task.title, staffId: task.staffId };
    if (this.answeredInARow(task.id) >= MAX_ANSWERS_IN_A_ROW) {
      this.record(floor.id, seated.lead, { kind: 'passed', ...about });
      return undefined;
    }
    const [person] = await this.staff.get(task.staffId);
    const [personType] = await this.agentTypes.get(task.agentTypeId);
    const instructions = this.rules
      .forPlace({ floorId: floor.id, agentTypeId: task.agentTypeId })
      .filter((rule) => rule.kind === 'instruction')
      .map((rule) => rule.text);
    const [answer, failure] = await this.oracle.askInFloorLine({
      kind: 'lead',
      floorId: floor.id,
      folder: this.taskLifecycle.folderOf(task, this.journal.parentOf(task)),
      instruction: async () =>
        this.leadAnswerText.leadAnswerInstruction({
          ...(await this.briefing(task)),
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
          ...(midTurn ? { midTurn } : {}),
        }),
      ...(seated.type ? { harnessId: seated.type.harnessId } : {}),
    });
    if (failure) return undefined;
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
    return { seated, about, read };
  }

  /** The lead answered a person's questions: the log keeps its answer, and the user is told. */
  private answered({ seated, about }: Consulted, message: string, count: number): void {
    this.record(seated.floor.id, seated.lead, { kind: 'answered', ...about, text: message });
    this.events.publish({
      type: 'notice',
      notice: {
        kind: 'leadAnswered',
        taskId: about.taskId,
        title: about.taskTitle,
        staffId: about.staffId,
        leadName: seated.lead.name,
        count,
      },
    });
  }

  /** The lead left a person's questions to the user: the log keeps how many it answered. */
  private passed({ seated, about }: Consulted, text: string): void {
    this.record(seated.floor.id, seated.lead, { kind: 'passed', ...about, text });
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

  /** The entries the seats keep and the ones that go: the oldest past the limit, but never a conflict that is still told. */
  private trimmed(all: readonly LeadEntry[]): [readonly LeadEntry[], readonly LeadEntry[]] {
    const gone = new Set(all.slice(MAX_LEAD_ENTRIES).filter((entry) => entry.kind !== 'conflict'));
    return [all.filter((entry) => !gone.has(entry)), [...gone]];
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
    const [entries, gone] = this.trimmed([kept, ...this.entries]);
    for (const each of gone) void this.store.remove(each.id);
    this.entries = entries;
    void this.store.save(kept);
    this.events.publish({ type: 'office.changed' });
  }
}
