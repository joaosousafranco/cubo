import { type ActionKind, AS_YOU_KINDS, type AutonomyLevel } from '@cubo/contract/kernel/Autonomy';
import type { RuleKind } from '@cubo/contract/kernel/Rules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
import { AlwaysNotOfferedFailure } from '../../models/AlwaysNotOfferedFailure';
import { CommandNotAllowedFailure } from '../../models/CommandNotAllowedFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ExactRequests, type TaskFolderKind } from '../../models/ExactRequests';
import type { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import type { InvalidRuleFailure } from '../../models/InvalidRuleFailure';
import { LimitRefusedFailure } from '../../models/LimitRefusedFailure';
import { NoPendingPermissionFailure } from '../../models/NoPendingPermissionFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OFFICE_ADDRESS_REFUSAL, OfficeAddresses } from '../../models/OfficeAddresses';
import { OfficeAddressRefusedFailure } from '../../models/OfficeAddressRefusedFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type PermissionDecision,
  PermissionPolicy,
  type TaskAutonomy,
} from '../../models/PermissionPolicy';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RequestKinds } from '../../models/RequestKinds';
import type { ReviewInput } from '../../models/ReviewInput';
import type { RulePlace } from '../../models/Rule';
import type { StorageFailure } from '../../models/StorageFailure';
import type {
  AskedCommand,
  CommandWords,
  NamedFiles,
  PermissionOption,
  PermissionOptionKind,
  PermissionRequest,
  Reported,
  Task,
} from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { TERMINAL_TITLE_MAX } from '../../models/Terminal';
import { UnknownPermissionOptionFailure } from '../../models/UnknownPermissionOptionFailure';
import {
  VARIABLE_NAME_MAX,
  VARIABLE_NAME_REFUSAL,
  VariableNameRefusedFailure,
} from '../../models/VariableNameRefusedFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ActingLog } from '../acting-log/ActingLog';
import { FloorLead } from '../floor-lead/FloorLead';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

/** The office answers every request once and keeps the trust itself: only these answers are shown or sent. */
const ONCE_KINDS: readonly PermissionOptionKind[] = ['allow_once', 'reject_once'];
const NO_ONCE_ANSWER = 'The agent offered no one-time answer.';
const SHARED_ANSWER_ID = 'The agent offered two answers under one id.';
const CANCELLED: PermissionDecision = { outcome: 'cancelled' };

/** How many of a task's requests may wait behind the one on its card. */
export const MAX_QUEUED_CARDS = 20;
export const QUEUE_FULL_REFUSAL = 'Too many requests of this task already wait for an answer.';
/** What the office's own tools tell an agent when the line is full, so it does not read as your refusal. */
export const QUEUE_FULL_TOLD =
  'Too many requests of this task already wait for the user. Wait for their answers before asking again.';

/** The desk's answer, with why nobody was asked where that is not for the answer to say. No harness is told. */
export type DeskDecision = PermissionDecision & { readonly unasked?: string };
/** The longest title a card, the journal and what was done as you show whole, and the longest text the last keeps. */
export const CARD_TITLE_MAX = 300;
export const ACTED_DETAIL_MAX = 4000;
/** A variable name no program needs: with "=" it sets another variable, and control characters hide what it is. */
const UNFIT_NAME = /[=\p{Cc}]/u;

type Waiting = {
  readonly request: PermissionRequest;
  readonly kind: ActionKind | 'plan';
  readonly resolve: (decision: PermissionDecision) => void;
  /** What allowing it lets the harness start in a terminal without asking again. */
  readonly starts?: AskedCommand;
  /** Set on the card of a terminal: what it starts is listed once it has started, not when it is allowed. */
  readonly ofTerminal?: true;
  /** What “Always” would keep of it; left out where it is not offered. */
  readonly exact?: string;
};

/** A request told of, or listed as done under your name, kept so the program that does it is not told again. */
type Listed = {
  readonly kind: ActionKind;
  readonly request: PermissionRequest;
  readonly starts?: AskedCommand;
};

/** A command a harness is about to start in a terminal, with the folder it would run in and the task's own. */
export type CommandToStart = {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly taskFolder: string;
  /** On Windows, the command's lines as `cmd.exe` runs them, for the dial to read too. */
  readonly caretless?: readonly string[];
};

/** An action that went ahead: on its own (go), on its own and told (tell), or because you allowed it (ask). */
export type GoneAhead = {
  readonly task: Task;
  readonly kind: ActionKind | 'plan';
  readonly level: AutonomyLevel;
  readonly title: string;
  /** How many characters the title leaves out. */
  readonly titleCut?: number;
  readonly detail?: string;
  /** How many characters the text leaves out. */
  readonly detailCut?: number;
  /** Part of the request was not read, so the text is not all it did. */
  readonly partlyUnread?: true;
};

/** Knows the limits a task may not break: the one a request breaks, if any. */
export type LimitKeeper = {
  broken(
    task: Task,
    request: PermissionRequest & CommandWords,
  ): Promise<{ readonly title: string } | undefined>;
  /** The limit that stops a value in a program's environment, if any. */
  brokenByValue(place: RulePlace, value: string): { readonly title: string } | undefined;
  /** A request you allowed for good: it goes ahead without asking, after limits and abilities. */
  allowed(
    task: Task,
    request: PermissionRequest & Reported,
    digest?: string,
  ): Promise<{ readonly title: string; readonly kind?: RuleKind } | undefined>;
};

/** Hears what went ahead, to tell you and to log what was done as you. */
export type PermissionWatcher = { goneAhead(action: GoneAhead): void };

/**
 * Answers what agents ask to do: the floor's limits, the agent type's abilities and the task's dial decide what goes ahead on
 * its own, and the rest waits for the user. What went ahead is told to the acting log.
 */
@Injectable()
export class PermissionDesk {
  private readonly waiting = new Map<string, Waiting>();
  /** Requests that came while another of their task waited, shown one at a time. */
  private readonly queued = new Map<string, Waiting[]>();
  /** Who waits for a task to have no card left. */
  private readonly clearing = new Map<string, () => void>();
  /** The commands the person allowed in the turn running, each for one start. */
  private readonly allowed = new Map<string, AskedCommand[]>();
  /** The requests told of or listed as done as you in the turn running, each covering one start. */
  private readonly listed = new Map<string, Listed[]>();
  /** Tasks whose turn was cancelled: nothing more of it starts. */
  private readonly halted = new Set<string>();
  private terminalAsks = 0;

  constructor(
    private readonly journal: TaskJournal,
    private readonly clock: Clock,
    /** The agent types, for what their people may not do. */
    private readonly agentTypes: AgentTypesRepository,
    private readonly watcher: ActingLog,
    private readonly limits: RulesService,
    private readonly permissionPolicy: PermissionPolicy,
    private readonly taskLifecycle: TaskLifecycle,
    /** Approving a plan approves the task's intended change to the floor's spec. */
    private readonly specChanges: SpecChangeService,
    private readonly office: OfficeAddresses,
    private readonly ids: IdGenerator,
    @Inject(forwardRef(() => FloorLead)) private readonly lead: FloorLead,
    /** What a card and the journal show: nothing in them reads as other than it is. */
    private readonly written: WrittenOutTexts,
    /** When a request is the very one you allowed for good, or the very one another card holds. */
    private readonly exactRequests: ExactRequests,
    private readonly requestKinds: RequestKinds,
  ) {}

  /**
   * `reviewInput` is the request's full text. It is kept off the request so that nothing that stores, shows or tells a
   * request can carry it: the desk keeps only digests of it, for “Always” and the Needs-you rows.
   */
  async ask(
    taskId: string,
    request: Omit<PermissionRequest, 'requestedAt' | 'titleCut'> &
      CommandWords &
      Reported &
      NamedFiles & { readonly starts?: AskedCommand },
    reviewInput?: ReviewInput,
  ): Promise<DeskDecision> {
    const task = this.journal.get(taskId);
    // After a stop no card appears. A restarted task asks about its folder before its turn starts.
    if (!task || (this.halted.has(taskId) && !request.access)) {
      return CANCELLED;
    }
    // What the limits match against goes no further than them: not to the console, the journal or the director.
    const {
      command,
      commandContext,
      commandLabel,
      otherShell,
      caretless,
      commandParts,
      starts,
      // What the reports filled in is for deciding here: the card shows the request as filled in.
      asAsked,
      reportedKind,
      // For a workshop alone.
      unlocated: _unlocated,
      // For “Always” and the limits, never for a card.
      locations,
      destinations,
      // What “Always” covers is the office's to say.
      always: _always,
      digest: _digest,
      ...asked
    } = request;
    const held: PermissionRequest = {
      ...asked,
      // The office names each card itself, so no harness chooses what an answer settles.
      id: this.ids.newId('permission'),
      options: request.options.filter((o) => ONCE_KINDS.includes(o.kind)),
      requestedAt: this.clock.now(),
    };
    const reported: Reported = {
      ...(asAsked ? { asAsked } : {}),
      ...(reportedKind ? { reportedKind } : {}),
    };
    const digest = this.exactRequests.sameAs(held.id, { ...held, ...reported }, reviewInput);
    const full = { ...held, digest };
    // What a limit, an ability or the office's address reads: the kind the reports gave where the request names none.
    const kind = this.requestKinds.of({ ...full, reportedKind });
    const kinded = kind ? { ...full, toolKind: kind } : full;
    // Where nobody could answer it, or one id would name two answers, it is refused.
    const unanswerable = this.unanswerable(request.options, full.options);
    if (unanswerable) {
      this.noteRefused(taskId, full.title, unanswerable);
      return CANCELLED;
    }
    // A question is the user's to answer: no limit, ability or dial applies to it.
    if (full.question) return this.wait(task, full, 'shape') ?? this.refusalOf(full);
    const ownWords = asAsked ? [asAsked.title, asAsked.detail ?? ''] : [];
    if (this.reachesOffice(kinded, [...(caretless ?? []), ...ownWords])) {
      this.noteRefused(taskId, full.title, OFFICE_ADDRESS_REFUSAL);
      return this.refusalOf(full);
    }
    const words = { command, commandContext, commandLabel, otherShell, caretless };
    const limit = await this.limitOn(task, { ...kinded, destinations }, words);
    if (limit) return { ...this.refusalOf(full), limit };
    const [agentType] = await this.agentTypes.get(task.agentTypeId);
    const refusal = agentType ? this.permissionPolicy.abilityRefusal(agentType, kinded) : undefined;
    if (refusal) {
      this.journal.addEntry(taskId, {
        kind: 'permission',
        ...this.entryTitle(full.title),
        outcome: 'auto-denied',
      });
      return refusal;
    }
    const read = { ...full, ...reported };
    const exact = this.exactRequests.ofRequest(
      { ...read, locations },
      reviewInput,
      this.folderKind(task),
    );
    const otherTitle = await this.coveredButForItsTitle(taskId, read, { commandParts, caretless });
    const ruled = await this.ruled(taskId, read, { commandParts, caretless }, exact);
    // Gone, or ended: the dial allows nothing for it. A task stopped while set up, with no card up, never halted the desk.
    if (!ruled || this.ended(ruled.task)) return CANCELLED;
    const { standing, dial } = ruled;
    if (dial.decision?.outcome === 'selected') {
      const optionId = dial.decision.optionId;
      const option = full.options.find((o) => o.id === optionId);
      this.journal.addEntry(taskId, {
        kind: 'permission',
        ...this.entryTitle(full.title),
        outcome: 'auto-allowed',
        optionName: option!.name,
        ...(standing ? { rule: standing.title } : {}),
      });
      this.tellGoneAhead(ruled.task, dial.kind, dial.level, full);
      this.noteListed(taskId, dial.kind, dial.level, full, starts);
      // An “Always” rule allowed this very request, so the start of its command is not asked about again. A rule typed
      // for a title says nothing of the command: its start is read on its own.
      if (standing?.kind === 'exact' && full.toolKind === 'execute' && starts) {
        this.givePass(taskId, starts);
      }
      // A standing rule reads every request on an open dial: whether it approves a plan is the task's own dial's call.
      if (this.isPlan(task, full)) await this.approvePlan(task);
      return dial.decision;
    }
    const passing = {
      // Allowing a card that could not be read whole passes no command to start without being asked.
      ...(full.toolKind === 'execute' && starts && !full.partlyUnread ? { starts } : {}),
      ...(exact ? { exact } : {}),
    };
    const card = otherTitle ? { ...full, otherTitle } : full;
    return (
      this.wait(ruled.task, card, dial.kind, passing) ?? {
        ...this.refusalOf(full),
        unasked: QUEUE_FULL_TOLD,
      }
    );
  }

  /** Why no answer to a request could be told from another, or none could be given at all. */
  private unanswerable(
    offered: readonly PermissionOption[],
    once: readonly PermissionOption[],
  ): string | undefined {
    if (new Set(offered.map(({ id }) => id)).size < offered.length) return SHARED_ANSWER_ID;
    return offered.length > 0 && once.length === 0 ? NO_ONCE_ANSWER : undefined;
  }

  /**
   * Whether a rule typed for the title on the card would have let the request go ahead, had the agent asked under that
   * title: the card says so, as it otherwise shows a title a rule names and asks all the same.
   */
  private async coveredButForItsTitle(
    taskId: string,
    request: PermissionRequest & Reported,
    words: Pick<CommandWords, 'commandParts' | 'caretless'>,
  ): Promise<true | undefined> {
    const { title, asAsked } = request;
    if (!asAsked || asAsked.title === title) return undefined;
    const asShown = { ...request, asAsked: { ...asAsked, title } };
    const ruled = await this.ruled(taskId, asShown, words, undefined, ['allow']);
    return ruled?.standing && ruled.dial.decision?.outcome === 'selected' ? true : undefined;
  }

  /**
   * What a standing rule and the task's dial say of a request. The task is read again once the rules are, as its mode or
   * the automation that holds it may have changed meanwhile.
   */
  private async ruled(
    taskId: string,
    request: PermissionRequest & Reported,
    words: Pick<CommandWords, 'commandParts' | 'caretless'>,
    exact: string | undefined,
    covering: readonly RuleKind[] = ['exact', 'allow'],
  ) {
    const found = await this.limits.allowed(this.journal.get(taskId)!, request, exact);
    const task = this.journal.get(taskId);
    if (!task) return undefined;
    const pin = this.pinOf(task);
    // Pinned careful, a standing rule covers reads only.
    const standing =
      found &&
      covering.includes(found.kind ?? 'allow') &&
      this.permissionPolicy.standingCovers(pin, request)
        ? found
        : undefined;
    const dial = this.permissionPolicy.dialDecision(
      standing ? ALLOW_ALL : this.permissionPolicy.autonomyOf(task, pin),
      { ...request, ...words },
    );
    return { task, standing, dial };
  }

  /** Whether the task works in a copy of its own, its parent's included, or in the floor's folder. */
  private folderKind(task: Task): TaskFolderKind {
    const parent = task.parentTaskId ? this.journal.get(task.parentTaskId) : undefined;
    return this.taskLifecycle.folderOf(task, parent) ? 'own copy' : "floor's folder";
  }

  /** Whether an event trigger holds the task to careful mode. */
  private pinOf(task: Task) {
    return this.permissionPolicy.pinOf(task, (id) => this.journal.get(id));
  }

  /**
   * Whether a command a harness is about to start in a terminal may start: in a task whose dial asks for it, the person
   * is asked, unless they just allowed that very command. Limits are read before this, by `checkCommand`. A card shows
   * the command, its arguments and folder, and of the environment only the names. Gives the level it may start at.
   */
  async commandToStart(
    taskId: string,
    run: CommandToStart,
  ): Promise<Result<AutonomyLevel, CommandNotAllowedFailure | TaskNotFoundFailure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    if (this.ended(task)) return Fail(new CommandNotAllowedFailure('withdrawn'));
    if (this.usePass(taskId, run)) return Ok('ask');
    const request: PermissionRequest = {
      id: 'terminal',
      title: this.lineOf(run),
      toolKind: 'execute',
      options: this.terminalOptions('terminal'),
      requestedAt: this.clock.now(),
    };
    const exact = this.exactRequests.ofStart(run, this.folderKind(task));
    // A rule typed for a title says nothing of a command's folder or variables: only “Always” starts one.
    const ruled = await this.ruled(taskId, request, this.dialWordsOf(run), exact, ['exact']);
    if (!ruled) return Fail(new TaskNotFoundFailure(taskId));
    // Stopped while the rules were read.
    if (this.ended(ruled.task)) return Fail(new CommandNotAllowedFailure('withdrawn'));
    const { dial } = ruled;
    if (dial.decision) return Ok(dial.level);
    this.terminalAsks += 1;
    const id = `terminal-${this.terminalAsks}`;
    const cardId = this.ids.newId('permission');
    const asking = this.wait(
      ruled.task,
      {
        ...request,
        id: cardId,
        options: this.terminalOptions(id),
        detail: this.shownOf(run),
        digest: this.exactRequests.startSameAs(cardId, run),
      },
      dial.kind,
      { ofTerminal: true, ...(exact ? { exact } : {}) },
    );
    if (!asking) return Fail(new CommandNotAllowedFailure('crowded'));
    const decision = await asking;
    if (decision.outcome === 'cancelled') return Fail(new CommandNotAllowedFailure('withdrawn'));
    return decision.optionId === `allow:${id}`
      ? Ok('ask')
      : Fail(new CommandNotAllowedFailure('denied'));
  }

  /**
   * A terminal's program has started. It is told, and listed if it acts under your name, as a request is, unless a
   * request was just told or listed for it.
   */
  commandStarted(taskId: string, run: CommandToStart, level: AutonomyLevel): void {
    const task = this.journal.get(taskId);
    if (!task) return;
    const request: PermissionRequest = {
      id: 'terminal',
      title: this.lineOf(run),
      toolKind: 'execute',
      detail: this.shownOf(run),
      options: [],
      requestedAt: this.clock.now(),
    };
    const kind = this.permissionPolicy.actionKindOf(
      { ...request, detail: undefined, ...this.dialWordsOf(run) },
      false,
    );
    // A command is never on the plan's row: only leaving plan mode is.
    if (kind === 'plan' || this.useListing(taskId, run, kind)) return;
    if (this.isHeard(kind, level)) this.tellGoneAhead(task, kind, level, request);
  }

  /** Whether what went ahead is told to the user or listed under their name. */
  private isHeard(kind: ActionKind, level: AutonomyLevel): boolean {
    return level === 'tell' || AS_YOU_KINDS.includes(kind);
  }

  private noteListed(
    taskId: string,
    kind: ActionKind | 'plan',
    level: AutonomyLevel,
    request: PermissionRequest,
    starts?: AskedCommand,
  ): void {
    if (request.toolKind !== 'execute' || kind === 'plan' || !this.isHeard(kind, level)) return;
    const entry: Listed = { kind, request, ...(starts ? { starts } : {}) };
    this.listed.set(taskId, [...(this.listed.get(taskId) ?? []), entry]);
  }

  /**
   * Spends the listing of the request this start does: the one that names this very command. A request that shows no
   * variables stands only for a start with none of its own, and one that only shows a line only for a start in the
   * task's folder. A request told of as less than acting as you never stands for a start that does, as its words may not
   * show what runs. Anything else is listed again, as a second entry is better than a missing one.
   */
  private useListing(taskId: string, run: CommandToStart, kind: ActionKind): boolean {
    const listings = this.listed.get(taskId) ?? [];
    const line = this.lineOf(run);
    const noVariables = Object.keys(run.env).length === 0;
    const bare = noVariables && run.cwd === run.taskFolder;
    const asYou = AS_YOU_KINDS.includes(kind);
    const at = listings.findIndex((listed) => {
      const { request, starts } = listed;
      if (asYou && !AS_YOU_KINDS.includes(listed.kind)) return false;
      return starts
        ? this.sameCommand(starts, run) && (starts.env !== undefined || noVariables)
        : bare &&
            [request.title, request.detail ?? ''].some((text) => this.unquoted(text) === line);
    });
    if (at < 0) return false;
    listings.splice(at, 1);
    return true;
  }

  private lineOf(run: CommandToStart): string {
    return this.wordsOf(run).join(' ');
  }

  private wordsOf({ command, args }: CommandToStart): readonly string[] {
    return [command, ...args];
  }

  /** What the dial reads of a command to start: its words still apart. */
  private dialWordsOf(run: CommandToStart): Pick<CommandWords, 'commandParts' | 'caretless'> {
    return { commandParts: [this.wordsOf(run)], caretless: run.caretless };
  }

  /** A card may show its command line between backticks. */
  private unquoted(text: string): string {
    const line = text.trim();
    return line.length > 1 && line.startsWith('`') && line.endsWith('`') ? line.slice(1, -1) : line;
  }

  /** Each card's answers are its own, so an answer meant for the card before it never settles this one. */
  private terminalOptions(id: string): readonly PermissionOption[] {
    return [
      { id: `allow:${id}`, name: 'Allow', kind: 'allow_once' },
      { id: `reject:${id}`, name: 'Reject', kind: 'reject_once' },
    ];
  }

  private ended({ id, status }: Task): boolean {
    return (
      this.halted.has(id) || status === 'stopped' || status === 'failed' || status === 'closed'
    );
  }

  private shownOf({ command, args, cwd, env }: CommandToStart): string {
    const names = Object.keys(env);
    return JSON.stringify(
      { command, args, cwd, ...(names.length > 0 ? { environment: names } : {}) },
      null,
      2,
    );
  }

  /** Spends the pass of a command the person allowed, if one says this very command. */
  private usePass(taskId: string, run: CommandToStart): boolean {
    const passes = this.allowed.get(taskId) ?? [];
    const at = passes.findIndex((pass) => this.sameCommand(pass, run));
    if (at < 0) return false;
    passes.splice(at, 1);
    return true;
  }

  /**
   * The same command and arguments, in the folder the request named or else the task's own, with the environment the
   * request gave, or none where it gave none: a variable the card never showed is asked about.
   */
  private sameCommand(pass: AskedCommand, run: CommandToStart): boolean {
    const { env } = pass;
    return (
      pass.command === run.command &&
      pass.args.length === run.args.length &&
      pass.args.every((arg, index) => arg === run.args[index]) &&
      (pass.cwd ?? run.taskFolder) === run.cwd &&
      Object.keys(env ?? {}).length === Object.keys(run.env).length &&
      Object.entries(env ?? {}).every(([name, value]) => run.env[name] === value)
    );
  }

  /** A command the person allowed, or an “Always” rule of theirs, may start once without asking. */
  private givePass(taskId: string, starts: AskedCommand): void {
    this.allowed.set(taskId, [...(this.allowed.get(taskId) ?? []), starts]);
  }

  /** A start of the task begins: what an earlier stop halted may ask again. */
  startBegins(taskId: string): void {
    this.halted.delete(taskId);
  }

  /** Whether a card of the task waits for an answer. */
  isAsking(taskId: string): boolean {
    return this.waiting.has(taskId);
  }

  /** A turn starts: nothing of an earlier one carries over. */
  turnStarted(taskId: string): void {
    this.halted.delete(taskId);
    this.allowed.delete(taskId);
    this.listed.delete(taskId);
  }

  /** The turn ended: what still waits is withdrawn and the passes it gave are gone. */
  turnEnded(taskId: string): void {
    this.withdraw(taskId);
    this.allowed.delete(taskId);
    this.listed.delete(taskId);
  }

  /**
   * Whether the office's own refusals leave a command a harness asks to start: one with an unfit variable name may not,
   * which is looked at first, one that names the office may not, nor
   * one that breaks a limit of its floor or agent type, as they are now, in its words or in a value of its environment.
   * The office's address is not looked for in the environment. Nobody is asked here. A refusal is noted under a title
   * cut as a tab's is, and names a variable but never its value; the checks read the whole command.
   */
  async checkCommand(
    taskId: string,
    asked: {
      readonly title: string;
      readonly env?: Readonly<Record<string, string>>;
    } & CommandWords,
  ): Promise<
    Result<
      void,
      | LimitRefusedFailure
      | OfficeAddressRefusedFailure
      | TaskNotFoundFailure
      | VariableNameRefusedFailure
    >
  > {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const { title, env = {}, ...words } = asked;
    const request: PermissionRequest = {
      id: '',
      title,
      toolKind: 'execute',
      options: [],
      requestedAt: this.clock.now(),
    };
    if (!Object.keys(env).every((name) => this.isVariableName(name))) {
      this.noteRefused(taskId, title, VARIABLE_NAME_REFUSAL, TERMINAL_TITLE_MAX);
      return Fail(new VariableNameRefusedFailure());
    }
    if (this.reachesOffice(request, words.caretless)) {
      this.noteRefused(taskId, title, OFFICE_ADDRESS_REFUSAL, TERMINAL_TITLE_MAX);
      return Fail(new OfficeAddressRefusedFailure());
    }
    const limit = await this.limitOn(task, request, words, TERMINAL_TITLE_MAX);
    if (limit) return Fail(new LimitRefusedFailure(limit));
    for (const [variable, value] of Object.entries(env)) {
      const broken = this.limits.brokenByValue(task, value);
      if (!broken) continue;
      const rule = `${broken.title} (${this.written.writtenOut(variable)})`;
      this.noteRefused(taskId, title, rule, TERMINAL_TITLE_MAX);
      return Fail(new LimitRefusedFailure(broken.title, variable));
    }
    return Ok(undefined);
  }

  private isVariableName(name: string): boolean {
    return name.length > 0 && name.length <= VARIABLE_NAME_MAX && !UNFIT_NAME.test(name);
  }

  /** The title of the limit a request breaks, if any, noted in the task as refused. */
  private async limitOn(
    task: Task,
    request: PermissionRequest & Pick<NamedFiles, 'destinations'>,
    words: CommandWords,
    titleMax?: number,
  ): Promise<string | undefined> {
    const limit = await this.limits.broken(
      task,
      { ...request, ...words },
      this.journal.parentOf(task),
    );
    if (!limit) return undefined;
    this.noteRefused(task.id, request.title, limit.title, titleMax);
    return limit.title;
  }

  /** Notes in the task a request the office refused on its own, and why. */
  private noteRefused(taskId: string, title: string, rule: string, titleMax?: number): void {
    this.journal.addEntry(taskId, {
      kind: 'permission',
      ...this.entryTitle(title, titleMax),
      outcome: 'auto-denied',
      rule,
    });
  }

  /**
   * Whether a fetch or a command names the office's own address. This is a nudge, not a barrier: it reads the words of the
   * request, so a command that builds the address another way, or a harness that follows a redirect to it, gets through.
   * The office's own browser and HTTP tools check at the protocol level; this only keeps an honest agent off it.
   */
  private reachesOffice(
    { toolKind, title, detail }: PermissionRequest,
    caretless: readonly string[] = [],
  ): boolean {
    return (
      (toolKind === 'fetch' || toolKind === 'execute') &&
      this.office.named([title, detail ?? '', ...caretless].join('\n'))
    );
  }

  /**
   * Puts a request on the task's card, or in line behind the one there. Nothing where the line is full: that is noted,
   * and the caller refuses it.
   */
  private wait(
    task: Task,
    asked: PermissionRequest,
    kind: ActionKind | 'plan',
    extra: Pick<Waiting, 'starts' | 'ofTerminal' | 'exact'> = {},
  ): Promise<PermissionDecision> | undefined {
    const inLine = this.queued.get(task.id) ?? [];
    if (inLine.length >= MAX_QUEUED_CARDS) {
      this.noteRefused(task.id, asked.title, QUEUE_FULL_REFUSAL);
      return undefined;
    }
    // Only a top-level task records an intended change, so only its plan shows one to approve.
    const topLevel = !task.parentTaskId && !task.desk;
    const request: PermissionRequest = {
      ...asked,
      ...(kind === 'plan' && topLevel ? { planApproval: true } : {}),
      ...(extra.exact ? { always: true } : {}),
    };
    return new Promise((resolve) => {
      const entry: Waiting = { request, kind, resolve, ...extra };
      if (this.waiting.has(task.id)) this.queued.set(task.id, [...inLine, entry]);
      else this.show(task.id, entry);
    });
  }

  /**
   * Puts a request on the task's card; a task that cannot wait on one has it withdrawn. A question asked inside the
   * session goes to the floor's director as well, without keeping it waiting any longer, unless the task is pinned to
   * careful mode (an event trigger's): then only the user answers.
   */
  private show(taskId: string, entry: Waiting): void {
    const task = this.journal.get(taskId)!;
    const [waiting, failure] = this.taskLifecycle.permissionRequested(
      task,
      this.onCard(entry),
      this.clock.now(),
    );
    if (failure) {
      entry.resolve(CANCELLED);
      return;
    }
    this.journal.save(waiting);
    this.waiting.set(taskId, entry);
    const { request } = entry;
    if (
      request.question &&
      !request.access &&
      task.status !== 'starting' &&
      this.pinOf(task) === 'free'
    )
      void this.askDirector(task, request);
  }

  /**
   * A request as its card shows it: the characters that cannot be read written out, and a long title cut, with how much
   * was left out for the card to say, and the whole of it in the card's text. A question is read whole. What the desk
   * keeps is the request as asked.
   */
  private onCard({ request, ofTerminal }: Waiting): PermissionRequest {
    const { title, detail, question } = request;
    const { shown, more } = question ? { shown: title, more: 0 } : this.cut(title, CARD_TITLE_MAX);
    // A terminal's card already holds the whole command in its text.
    const text =
      more && !ofTerminal
        ? [title, detail].filter((part) => part !== undefined).join('\n\n')
        : detail;
    return {
      ...request,
      title: this.written.writtenOut(shown),
      ...(more ? { titleCut: more } : {}),
      ...(text === undefined ? {} : { detail: this.written.writtenOut(text) }),
    };
  }

  /** A text no longer than `max`, and how many of its characters that leaves out. */
  private cut(text: string, max: number): { readonly shown: string; readonly more: number } {
    return { shown: text.slice(0, max), more: Math.max(0, text.length - max) };
  }

  /** A request's title as the journal keeps it: cut, then written out. */
  private entryTitle(title: string, max = CARD_TITLE_MAX) {
    const { shown, more } = this.cut(title, max);
    return { title: this.written.writtenOut(shown), ...(more ? { titleCut: more } : {}) };
  }

  private showNext(taskId: string): void {
    const [next, ...rest] = this.queued.get(taskId) ?? [];
    if (!next) return;
    this.queued.set(taskId, rest);
    this.show(taskId, next);
  }

  /** Whether a request asks to approve the task's plan, by the task's own dial. */
  private isPlan(task: Task, request: PermissionRequest): boolean {
    const { planFirst } = this.permissionPolicy.autonomyOf(task);
    return this.permissionPolicy.actionKindOf(request, planFirst) === 'plan';
  }

  /** The plan went ahead: its intended change is approved. The plan's approval never waits on or fails for it. */
  private async approvePlan(task: Task): Promise<void> {
    // The plan is done, so the task no longer shows its plan first: the harness goes back to the mode that asks.
    this.journal.save({ ...this.journal.get(task.id)!, planFirst: false });
    try {
      await this.specChanges.approved(task);
    } catch {
      // The plan stays approved; the change just shows as not approved.
    }
  }

  /**
   * The floor's director picks an option for a question that still waits, or recommends the one it leaned to. A question
   * the user answered first keeps the user's answer, and anything that goes wrong leaves the question to the user.
   */
  private async askDirector(task: Task, request: PermissionRequest): Promise<void> {
    try {
      const decision = await this.lead.answerMidTurn(task, request);
      if (!this.waitsFor(task.id, request)) return;
      // The task may have been pinned to careful mode while the director thought: then the answer is the user's alone.
      const current = this.journal.get(task.id);
      if (!current || this.pinOf(current) !== 'free') return;
      if (decision.kind === 'answered') {
        this.settle(task.id, request.id, decision.optionId, decision.by);
        return;
      }
      if (decision.recommendedOptionId)
        this.recommend(task.id, request, decision.recommendedOptionId);
    } catch {
      // The question just waits for the user.
    }
  }

  /** Whether this very request is the one the task waits on. */
  private waitsFor(taskId: string, request: PermissionRequest): boolean {
    const pending = this.waiting.get(taskId)?.request;
    return pending?.id === request.id;
  }

  /** The waiting request shows the option the director leaned to as the recommended one, and no other. */
  private recommend(taskId: string, request: PermissionRequest, optionId: string): void {
    const pending = this.waiting.get(taskId)!;
    const recommended: PermissionRequest = {
      ...request,
      options: request.options.map((option) => this.recommendedIf(option, option.id === optionId)),
    };
    const [saved] = this.taskLifecycle.permissionRecommended(
      this.journal.get(taskId)!,
      this.onCard({ ...pending, request: recommended }),
      this.clock.now(),
    );
    if (!saved) return;
    this.journal.save(saved);
    this.waiting.set(taskId, { ...pending, request: recommended });
  }

  private recommendedIf(option: PermissionOption, recommended: boolean): PermissionOption {
    const { recommended: _recommended, ...plain } = option;
    return recommended ? { ...plain, recommended: true } : plain;
  }

  /**
   * "Always" on a card: keeps a rule of the task's floor for the request exactly as it was asked, unless one already
   * covers it. A card that is gone, or a question, saves none, and neither does one "Always" is not offered on.
   */
  async allowForGood(
    taskId: string,
    cardId: string,
    title: string,
  ): Promise<
    Result<
      void,
      | NoPendingPermissionFailure
      | AlwaysNotOfferedFailure
      | InvalidRuleFailure
      | FloorNotFoundFailure
      | StorageFailure
    >
  > {
    const pending = this.waiting.get(taskId);
    if (pending?.request.id !== cardId || pending.request.question) {
      return Fail(new NoPendingPermissionFailure(taskId));
    }
    const { request, exact } = pending;
    if (!exact) return Fail(new AlwaysNotOfferedFailure(taskId));
    const task = this.journal.get(taskId)!;
    // A typed rule of its title starts no command, so it does not stand in for this one.
    if ((await this.limits.allowed(task, request, exact))?.kind === 'exact') return Ok(undefined);
    const [, failure] = await this.limits.add({
      kind: 'exact',
      ...this.exactRequests.shown(title),
      digest: exact,
      floorId: task.floorId,
    });
    return failure ? Fail(failure) : Ok(undefined);
  }

  /** The user's answer to a card. One for a card that is gone, or already answered, settles nothing. */
  answer(
    taskId: string,
    cardId: string,
    optionId: string,
  ): Result<void, NoPendingPermissionFailure | UnknownPermissionOptionFailure> {
    return this.settle(taskId, cardId, optionId);
  }

  /** Gives the waiting request its answer: the user's, or the floor director's when `answeredBy` names them. */
  private settle(
    taskId: string,
    cardId: string,
    optionId: string,
    answeredBy?: string,
  ): Result<void, NoPendingPermissionFailure | UnknownPermissionOptionFailure> {
    const pending = this.waiting.get(taskId);
    if (pending?.request.id !== cardId) {
      return Fail(new NoPendingPermissionFailure(taskId));
    }
    const option = pending.request.options.find((o) => o.id === optionId);
    if (!option) {
      return Fail(new UnknownPermissionOptionFailure(optionId));
    }
    this.waiting.delete(taskId);
    const outcome = option.kind.startsWith('allow') ? 'allowed' : 'denied';
    this.journal.addEntry(taskId, {
      kind: 'permission',
      ...this.entryTitle(pending.request.title),
      outcome,
      optionName: option.name,
      ...(pending.request.question ? { question: true } : {}),
      ...(answeredBy ? { answeredBy } : {}),
    });
    const [settled] = this.taskLifecycle.permissionSettled(
      this.journal.get(taskId)!,
      this.clock.now(),
    );
    this.journal.save(settled!);
    if (outcome === 'allowed' && !pending.request.question && !pending.ofTerminal) {
      this.tellGoneAhead(settled!, pending.kind, 'ask', pending.request);
      this.noteListed(taskId, pending.kind, 'ask', pending.request, pending.starts);
    }
    if (outcome === 'allowed' && pending.kind === 'plan') void this.approvePlan(settled!);
    if (outcome === 'allowed' && pending.starts) this.givePass(taskId, pending.starts);
    pending.resolve({ outcome: 'selected', optionId });
    this.showNext(taskId);
    this.tellCleared(taskId);
    return Ok(undefined);
  }

  private tellGoneAhead(
    task: Task,
    kind: ActionKind | 'plan',
    level: AutonomyLevel,
    request: PermissionRequest,
  ): void {
    const title = this.cut(request.title, CARD_TITLE_MAX);
    // A title that is cut is kept whole in the text, as on its card.
    const whole = (title.more ? [request.title, request.detail] : [request.detail])
      .filter(Boolean)
      .join('\n\n');
    const text = this.cut(whole, ACTED_DETAIL_MAX);
    // The text may have been cut before it reached the desk: what is listed leaves that out too.
    const left = text.more + (request.detailCut ?? 0);
    this.watcher.goneAhead({
      task,
      kind,
      level,
      title: this.written.writtenOut(title.shown),
      ...(title.more ? { titleCut: title.more } : {}),
      ...(whole ? { detail: this.written.writtenOut(text.shown) } : {}),
      ...(left ? { detailCut: left } : {}),
      ...(request.partlyUnread ? { partlyUnread: true as const } : {}),
    });
  }

  /** The task is stopped or interrupted: what waits is withdrawn, and nothing more of this turn starts. */
  cancel(taskId: string): void {
    this.halted.add(taskId);
    this.allowed.delete(taskId);
    this.listed.delete(taskId);
    this.withdraw(taskId);
  }

  /**
   * The session that asked before the task's turn is closing: its cards are withdrawn and the task goes on starting. The
   * next session may ask again.
   */
  withdrawBeforeSession(taskId: string): void {
    const task = this.journal.get(taskId);
    if (!task?.pendingPermission?.beforeSession) return;
    this.withdraw(taskId);
    this.journal.save(this.taskLifecycle.permissionSettled(task, this.clock.now())[0]!);
  }

  /** Resolves once no card of the task waits: each one in line answered, or all of them withdrawn. */
  cleared(taskId: string): Promise<void> {
    if (!this.waiting.has(taskId)) return Promise.resolve();
    return new Promise((resolve) => this.clearing.set(taskId, resolve));
  }

  private tellCleared(taskId: string): void {
    if (this.waiting.has(taskId)) return;
    this.clearing.get(taskId)?.();
    this.clearing.delete(taskId);
  }

  private withdraw(taskId: string): void {
    for (const queued of this.queued.get(taskId) ?? []) queued.resolve(CANCELLED);
    this.queued.delete(taskId);
    const pending = this.waiting.get(taskId);
    if (!pending) {
      return;
    }
    this.waiting.delete(taskId);
    this.journal.addEntry(taskId, {
      kind: 'permission',
      ...this.entryTitle(pending.request.title),
      outcome: 'cancelled',
    });
    pending.resolve(CANCELLED);
    this.tellCleared(taskId);
  }

  /** Refuses once where the request offers it; with no refusal on offer, the request is cancelled. */
  private refusalOf(request: PermissionRequest): PermissionDecision {
    const option = request.options.find((o) => o.kind === 'reject_once');
    return option ? { outcome: 'selected', optionId: option.id } : CANCELLED;
  }
}

/** The dial for a request you allowed for good: every row goes ahead. */
const ALLOW_ALL: TaskAutonomy = {
  levels: {
    read: 'go',
    edit: 'go',
    run: 'go',
    network: 'go',
    commit: 'go',
    pullRequest: 'go',
    outside: 'go',
    delete: 'go',
    schedule: 'go',
    shape: 'go',
  },
  planFirst: false,
};
