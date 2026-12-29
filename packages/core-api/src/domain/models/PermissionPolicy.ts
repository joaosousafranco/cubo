import type { ToolKind } from '@cubo/contract/kernel/AgentActivity';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type ActionKind,
  AS_YOU_KINDS,
  AUTONOMY_LEVELS,
  Autonomy,
  type AutonomyLevel,
  type AutonomyLevels,
  PRESET_LEVELS,
} from '@cubo/contract/kernel/Autonomy';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventPin, type EventPinState } from './EventPin';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RequestKinds } from './RequestKinds';
import type { CommandWords, PermissionOption, PermissionRequest, Reported, Task } from './Task';

export type PermissionDecision = (
  | { readonly outcome: 'selected'; readonly optionId: string }
  | { readonly outcome: 'cancelled' }
) & {
  /** The title of the limit that refused it, for the office's own tools to say; no harness is told. */
  readonly limit?: string;
};

const SAFE_KINDS: readonly ToolKind[] = ['read', 'search', 'think'];

/** The rows a command can fall on, the one that says the most about it first. */
const COMMAND_KINDS: readonly ActionKind[] = ['pullRequest', 'commit', 'network', 'delete', 'run'];

/** What the dial reads of a request: its own words, and the command's where the harness gives them apart. */
type Dialled = Pick<PermissionRequest, 'toolKind' | 'actionKind' | 'title' | 'detail'> &
  Pick<CommandWords, 'commandParts' | 'caretless'>;

/** A request with what its call's earlier reports filled in, marked. */
type Read = Pick<PermissionRequest, 'toolKind' | 'title' | 'detail'> & Reported;

/** How much a task may do alone: the dial's levels and whether it shows its plan first. */
export type TaskAutonomy = { readonly levels: AutonomyLevels; readonly planFirst: boolean };
const PULL_REQUEST = /\bpull[- ]request\b|\bmerge[- ]request\b|\b(?:pr|mr)\s+create\b/i;
/** A word that is `git`, or ends in it where another character stood against it. */
const GIT_WORD = /\bgit$/i;
/** git's options that may take their value in the next word, in lower case. */
const VALUE_OPTIONS: ReadonlySet<string> = new Set([
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--config-env',
  '--super-prefix',
  '--attr-source',
]);
const GIT_VERBS: readonly (readonly [ActionKind, RegExp])[] = [
  ['commit', /^(?:commit|push|tag|merge|rebase|cherry-pick)\b/i],
  ['network', /^(?:clone|fetch|pull)\b/i],
  ['delete', /^clean\b/i],
];
const RESET = /^reset$/i;
const HARD = /^--hard\b/i;
const NETWORK =
  /\b(?:npm|pnpm|yarn|bun)\s+(?:i|install|add|ci)\b|\bnpx\s|\bpip3?\s+install\b|\buv\s+(?:add|pip)\b|\bcargo\s+(?:add|install)\b|\bgo\s+(?:get|install)\b|\bgem\s+install\b|\b(?:apt|apt-get|brew|choco|winget)\s+install\b|\bdotnet\s+(?:add|restore)\b|\bcurl\b|\bwget\b|\binvoke-webrequest\b/i;
const DELETE = /(?:^|[\s;&|`(])(?:rm|rmdir|del|rd)\s|\bremove-item\b/i;
/** git's network and delete verbs where they follow it directly. */
const DIRECT_GIT_NETWORK = /\bgit\s+(?:clone|fetch|pull)\b/i;
const DIRECT_GIT_DELETE = /\bgit\s+(?:clean|reset\s+--hard)\b/i;
/** A quoted text, or the character a backslash keeps: one word, or part of one, whatever it holds. */
const KEPT_TOGETHER = /"(?:[^"\\]|\\[\s\S])*"|'[^']*'|\\[\s\S]/g;
const SCHEDULE = /\bschedule_/i;
const SHAPE = /\b(?:rules|skills|playbooks|agent_types|notebook)_(?:add|write|change|remove)\b/i;
/** What the dial says about a request: its row, its level, and the answer the office gives on its own, if any. */
export type DialDecision = {
  readonly kind: ActionKind | 'plan';
  readonly level: AutonomyLevel;
  readonly decision?: PermissionDecision;
};
const WRITE_KINDS: readonly ToolKind[] = ['edit', 'delete', 'move'];

/** What an agent type's people may do beyond reading: both, unless the type says no. */
export type AgentAbilities = { readonly mayWrite?: boolean; readonly mayRun?: boolean };
/** What a pin that cannot be read gives: every row asks. */
const ALL_ASK: AutonomyLevels = {
  read: 'ask',
  edit: 'ask',
  run: 'ask',
  network: 'ask',
  commit: 'ask',
  pullRequest: 'ask',
  outside: 'ask',
  delete: 'ask',
  schedule: 'ask',
  shape: 'ask',
};
const READ_ONLY_KINDS: readonly ToolKind[] = [...SAFE_KINDS, 'fetch'];

/** Decides a permission request from the autonomy dial, the agent type's abilities and the run mode. */
@Injectable()
export class PermissionPolicy {
  constructor(
    private readonly autonomy: Autonomy,
    private readonly eventPin: EventPin,
    private readonly requestKinds: RequestKinds,
  ) {}

  /** Whether the task is held to careful mode by an event trigger, of its own or of the automation it came from. */
  pinOf(
    task: Pick<Task, 'repeat' | 'parentTaskId' | 'startedFrom'>,
    taskOf: (id: string) => Pick<Task, 'repeat' | 'parentTaskId' | 'startedFrom'> | undefined,
  ): EventPinState {
    return this.eventPin.stateOf(task, taskOf);
  }

  /**
   * A task's dial: the levels it was given, else the preset its run mode names. Held to careful mode by an event trigger,
   * each row is the stricter of the task's own and careful, and plan-first stays as the task has it; held by a pin that
   * cannot be read, every row asks. Nothing of the task is written.
   */
  autonomyOf(
    task: Pick<Task, 'runMode' | 'levels' | 'planFirst'>,
    pin: EventPinState = 'free',
  ): TaskAutonomy {
    const own = task.levels ?? PRESET_LEVELS[this.autonomy.presetOfRunMode(task.runMode)];
    return {
      levels: pin === 'free' ? own : this.pinned(own, pin),
      planFirst: task.planFirst ?? task.runMode === 'plan',
    };
  }

  /**
   * The ways a request reads: as its reports fill it in, with the kind they gave where it names none, and as it was asked.
   * One where the reports changed nothing. What decides on a request takes the strictest of them, so that a report never
   * loosens what the request's own words would get.
   */
  readingsOf<T extends Read>(request: T): readonly T[] {
    const { asAsked, reportedKind } = request;
    if (!asAsked && !reportedKind) return [request];
    const kind = this.requestKinds.of(request);
    const asked = asAsked ? { ...request, title: asAsked.title, detail: asAsked.detail } : request;
    return [{ ...request, ...(kind ? { toolKind: kind } : {}) }, asked];
  }

  /** Whether a standing "always allow" rule may stand in for the dial: not at all under an unreadable pin, only for reads under a careful one. */
  standingCovers(
    pin: EventPinState,
    request: Pick<PermissionRequest, 'toolKind' | 'actionKind' | 'title' | 'detail'> & Reported,
  ): boolean {
    return this.readingsOf(request).every((reading) => this.coversReading(pin, reading));
  }

  private coversReading(
    pin: EventPinState,
    request: Pick<PermissionRequest, 'toolKind' | 'actionKind' | 'title' | 'detail'>,
  ): boolean {
    if (pin === 'free') return true;
    // A plan is the user's to approve: a rule that names the same title never stands in for it.
    if (request.toolKind === 'switch_mode') return false;
    return pin === 'careful' && this.actionKindOf(request, false) === 'read';
  }

  /**
   * The row of the dial a request falls on; "plan" when it asks to leave plan mode and the task shows its plan first.
   * A command that reads as more than one row is named by the one that says the most about it.
   */
  actionKindOf(request: Dialled, planFirst: boolean): ActionKind | 'plan' {
    return this.namedOf(this.kindsOf(request, planFirst));
  }

  /** Every row a request reads as: one, unless it runs a command. */
  private kindsOf(request: Dialled, planFirst: boolean): readonly (ActionKind | 'plan')[] {
    if (request.actionKind === 'outside' || request.toolKind !== 'execute') {
      return [this.fixedKindOf(request, planFirst)];
    }
    const own = this.commandKindsIn(`${request.title}\n${request.detail ?? ''}`);
    const { commandParts = [], caretless = [] } = request;
    // A form of the words that names no row says nothing: only the request's own text can leave it on the run row.
    const lines = [...commandParts.flatMap((words) => this.linesOf(words)), ...caretless];
    return [
      ...(own.length > 0 ? own : ['run' as const]),
      ...lines.flatMap((line) => this.commandKindsIn(line)),
    ];
  }

  private namedOf(kinds: readonly (ActionKind | 'plan')[]): ActionKind | 'plan' {
    return COMMAND_KINDS.find((kind) => kinds.includes(kind)) ?? kinds[0]!;
  }

  /** Words as one line: joined as they are, and with the spaces within a word filled, so that it stays one word. */
  private linesOf(words: readonly string[]): readonly string[] {
    return [words.join(' '), words.map((word) => word.replace(/\s+/g, '_')).join(' ')];
  }

  /**
   * The rows a command's text names. Unquoted, every command in it counts. As written, the one that says the most counts,
   * both with git's options before its verb and with only the verbs that follow it directly, so that a command inside
   * quotes is still read.
   */
  private commandKindsIn(text: string): readonly ActionKind[] {
    const git = this.gitKindsIn(text);
    const direct: ActionKind[] = [];
    if (git.has('commit')) direct.push('commit');
    if (DIRECT_GIT_NETWORK.test(text)) direct.push('network');
    if (DIRECT_GIT_DELETE.test(text)) direct.push('delete');
    const unquoted = text.replace(KEPT_TOGETHER, '_');
    return [
      ...this.rowsOf(text, git).slice(0, 1),
      ...this.rowsOf(text, new Set(direct)).slice(0, 1),
      ...this.rowsOf(unquoted, this.gitKindsIn(unquoted)),
    ];
  }

  /** The rows of a text, the one that says the most first, given those its git commands fall on. */
  private rowsOf(text: string, git: ReadonlySet<ActionKind>): readonly ActionKind[] {
    const rows: ActionKind[] = [];
    if (PULL_REQUEST.test(text)) rows.push('pullRequest');
    if (git.has('commit')) rows.push('commit');
    if (git.has('network') || NETWORK.test(text)) rows.push('network');
    if (git.has('delete') || DELETE.test(text)) rows.push('delete');
    return rows;
  }

  /**
   * The rows of what git is told to do, read word by word: after `git` come its options, some with their value in the
   * next word, then the verb. A word that may be either a value or the verb is read as both.
   */
  private gitKindsIn(text: string): ReadonlySet<ActionKind> {
    const kinds = new Set<ActionKind>();
    let inGit = false;
    let valueNext = false;
    let reset = false;
    for (const word of text.split(/\s+/)) {
      if (reset && HARD.test(word)) kinds.add('delete');
      reset = inGit && RESET.test(word);
      for (const [kind, verb] of GIT_VERBS) if (inGit && verb.test(word)) kinds.add(kind);
      const option: boolean = inGit && word.length > 1 && word.startsWith('-');
      const value: boolean = valueNext && !word.startsWith('-');
      valueNext = option && VALUE_OPTIONS.has(word.toLowerCase());
      inGit = option || value || GIT_WORD.test(word);
    }
    return kinds;
  }

  /** The row of a request that runs no command: by its kind, or by what its title and text name. */
  private fixedKindOf(request: Dialled, planFirst: boolean): ActionKind | 'plan' {
    if (request.actionKind === 'outside') return 'outside';
    const kind = request.toolKind;
    if (kind === 'switch_mode') return planFirst ? 'plan' : 'read';
    if (kind !== undefined && SAFE_KINDS.includes(kind)) return 'read';
    if (kind === 'fetch') return 'network';
    if (kind === 'edit') return 'edit';
    if (kind === 'delete' || kind === 'move') return 'delete';
    const text = `${request.title}\n${request.detail ?? ''}`;
    if (SCHEDULE.test(text)) return 'schedule';
    if (SHAPE.test(text)) return 'shape';
    return 'run';
  }

  /**
   * The dial's answer, by the strictest of the request's readings. A request part of which was not read always asks.
   */
  dialDecision(
    autonomy: TaskAutonomy,
    request: PermissionRequest & Pick<CommandWords, 'commandParts' | 'caretless'> & Reported,
  ): DialDecision {
    const [first, ...rest] = this.readingsOf(request).map((reading) =>
      this.readingDecision(autonomy, reading),
    );
    const strictest = rest.reduce((kept, next) => this.stricterOf(kept, next), first!);
    return request.partlyUnread ? { kind: strictest.kind, level: 'ask' } : strictest;
  }

  /** The lower level; at one level, a plan, then the row that acts as you, and else the first. */
  private stricterOf(first: DialDecision, second: DialDecision): DialDecision {
    const rank = ({ kind, level }: DialDecision) =>
      AUTONOMY_LEVELS.indexOf(level) * 3 +
      (kind === 'plan' ? 0 : AS_YOU_KINDS.includes(kind) ? 1 : 2);
    return rank(second) < rank(first) ? second : first;
  }

  /**
   * The dial's answer to one reading: a plan to approve always asks; otherwise the row's level, the strictest where the command reads as
   * more than one. Tell and go allow the call once; with no option that allows it once (the office never answers
   * "always"), or with more than one, it asks after all.
   */
  private readingDecision(
    autonomy: TaskAutonomy,
    request: PermissionRequest & Pick<CommandWords, 'commandParts' | 'caretless'>,
  ): DialDecision {
    const kinds = this.kindsOf(request, autonomy.planFirst);
    const kind = this.namedOf(kinds);
    const level = kind === 'plan' ? 'ask' : this.strictestLevelOf(autonomy.levels, kinds, request);
    const option = level === 'ask' ? undefined : this.onlyAllowOnce(request.options);
    return option
      ? { kind, level, decision: { outcome: 'selected', optionId: option.id } }
      : { kind, level: 'ask' };
  }

  /**
   * The refusal of a request its agent type may not make: writing files, or running commands. It comes before the run mode,
   * so even a mode that allows everything refuses; a harness that never asks is not stopped.
   */
  abilityRefusal(
    abilities: AgentAbilities,
    request: Pick<PermissionRequest, 'toolKind' | 'options'>,
  ): PermissionDecision | undefined {
    const kind = request.toolKind;
    const refused =
      (abilities.mayWrite === false && kind !== undefined && WRITE_KINDS.includes(kind)) ||
      (abilities.mayRun === false && kind === 'execute');
    if (!refused) return undefined;
    const option = request.options.find((o) => o.kind === 'reject_once');
    return option ? { outcome: 'selected', optionId: option.id } : { outcome: 'cancelled' };
  }

  /**
   * A read-only conversation's answer to every request: reading, searching, thinking and fetching go ahead; anything else,
   * which could change something, is refused.
   */
  readOnlyDecision(request: Pick<PermissionRequest, 'toolKind' | 'options'>): PermissionDecision {
    const allowed = request.toolKind !== undefined && READ_ONLY_KINDS.includes(request.toolKind);
    const option = allowed
      ? this.allowOnce(request.options)
      : request.options.find((o) => o.kind === 'reject_once');
    return option ? { outcome: 'selected', optionId: option.id } : { outcome: 'cancelled' };
  }

  private pinned(own: AutonomyLevels, pin: EventPinState): AutonomyLevels {
    const base = pin === 'careful' ? PRESET_LEVELS.careful : ALL_ASK;
    const stricter = (kind: ActionKind): AutonomyLevel =>
      AUTONOMY_LEVELS.indexOf(own[kind]) < AUTONOMY_LEVELS.indexOf(base[kind])
        ? own[kind]
        : base[kind];
    return {
      read: stricter('read'),
      edit: stricter('edit'),
      run: stricter('run'),
      network: stricter('network'),
      commit: stricter('commit'),
      pullRequest: stricter('pullRequest'),
      outside: stricter('outside'),
      delete: stricter('delete'),
      schedule: stricter('schedule'),
      shape: stricter('shape'),
    };
  }

  /**
   * The row's level. A connector write, which the office puts on the outside row, is decided by the stricter of the
   * network and outside rows, so the outside row can tighten it but never loosens it below what the network row says.
   */
  private levelOf(
    levels: AutonomyLevels,
    kind: ActionKind,
    request: Pick<PermissionRequest, 'actionKind'>,
  ): AutonomyLevel {
    if (request.actionKind !== 'outside') return levels[kind];
    return AUTONOMY_LEVELS.indexOf(levels.outside) <= AUTONOMY_LEVELS.indexOf(levels.network)
      ? levels.outside
      : levels.network;
  }

  /** The strictest level of the rows a request reads as. */
  private strictestLevelOf(
    levels: AutonomyLevels,
    kinds: readonly (ActionKind | 'plan')[],
    request: Dialled,
  ): AutonomyLevel {
    const each = kinds
      .filter((kind) => kind !== 'plan')
      .map((kind) => this.levelOf(levels, kind, request));
    return each.toSorted((a, b) => AUTONOMY_LEVELS.indexOf(a) - AUTONOMY_LEVELS.indexOf(b))[0]!;
  }

  private allowOnce(options: readonly PermissionOption[]): PermissionOption | undefined {
    return options.find((o) => o.kind === 'allow_once');
  }

  /** The one-time allow the dial may give by itself: none where there are several to choose between. */
  private onlyAllowOnce(options: readonly PermissionOption[]): PermissionOption | undefined {
    const once = options.filter((o) => o.kind === 'allow_once');
    return once.length === 1 ? once[0] : undefined;
  }
}
