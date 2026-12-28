import type { ToolKind } from '@cubo/contract/kernel/AgentActivity';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type ActionKind,
  AUTONOMY_LEVELS,
  Autonomy,
  type AutonomyLevel,
  type AutonomyLevels,
  PRESET_LEVELS,
} from '@cubo/contract/kernel/Autonomy';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventPin, type EventPinState } from './EventPin';

import type { CommandWords, PermissionOption, PermissionRequest, Task } from './Task';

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

/** How much a task may do alone: the dial's levels and whether it shows its plan first. */
export type TaskAutonomy = { readonly levels: AutonomyLevels; readonly planFirst: boolean };
const PULL_REQUEST = /\bpull[- ]request\b|\bmerge[- ]request\b|\b(?:pr|mr)\s+create\b/i;
/**
 * `git` and the options before its verb, some with a value of their own in the next word. A value never starts with "-",
 * so there is one way to read the words and no run of options makes the match slow.
 */
const GIT = String.raw`\bgit\s+(?:(?:-c|--(?:git-dir|work-tree|namespace|config-env|super-prefix|attr-source))\s+[^-\s]\S*\s+|-\S+\s+)*`;
const COMMIT = new RegExp(String.raw`${GIT}(?:commit|push|tag|merge|rebase|cherry-pick)\b`, 'i');
const NETWORK = new RegExp(
  String.raw`\b(?:npm|pnpm|yarn|bun)\s+(?:i|install|add|ci)\b|\bnpx\s|\bpip3?\s+install\b|\buv\s+(?:add|pip)\b|\bcargo\s+(?:add|install)\b|\bgo\s+(?:get|install)\b|\bgem\s+install\b|\b(?:apt|apt-get|brew|choco|winget)\s+install\b|\bdotnet\s+(?:add|restore)\b|\bcurl\b|\bwget\b|\binvoke-webrequest\b|${GIT}(?:clone|fetch|pull)\b`,
  'i',
);
const DELETE = new RegExp(
  String.raw`(?:^|[\s;&|${'`'}(])(?:rm|rmdir|del|rd)\s|\bremove-item\b|${GIT}(?:clean|reset\s+--hard)\b`,
  'i',
);
/** A quoted text, or the character a backslash keeps: one word, or part of one, whatever it holds. */
const KEPT_TOGETHER = /"(?:[^"\\\n]|\\.)*"|'[^'\n]*'|\\./g;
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

  /** Whether a standing "always allow" rule may stand in for the dial: not at all under an unreadable pin, only for reads under a careful one. */
  standingCovers(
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
    const own = this.ownKindOf(request, planFirst);
    if (own === 'plan') return own;
    const kinds = [own, ...this.partKindsOf(request)];
    return COMMAND_KINDS.find((kind) => kinds.includes(kind)) ?? own;
  }

  /**
   * The rows the command's words read as, apart from the request's own title and text. A form that names no row says
   * nothing, so it never makes a request stricter than its own words do.
   */
  private partKindsOf({
    toolKind,
    commandParts = [],
    caretless = [],
  }: Dialled): readonly ActionKind[] {
    if (toolKind !== 'execute') return [];
    const lines = [...commandParts.flatMap((words) => this.linesOf(words)), ...caretless];
    return lines.map((line) => this.commandKindOf(line)).filter((kind) => kind !== 'run');
  }

  /** Words as one line: joined as they are, and with each word that holds a space kept as one, in quotes. */
  private linesOf(words: readonly string[]): readonly string[] {
    const quoted = words.map((word) => (/\s/.test(word) ? `"${word.replaceAll('"', '')}"` : word));
    return [words.join(' '), quoted.join(' ')];
  }

  /** The row a command's text falls on. */
  private commandKindOf(text: string): ActionKind {
    // Also read with each quoted or escaped text as a plain word, so that an option's value with a space in it does not
    // hide the verb after it.
    const reads = [text, text.replace(KEPT_TOGETHER, '_')];
    const found = (pattern: RegExp) => reads.some((read) => pattern.test(read));
    if (found(PULL_REQUEST)) return 'pullRequest';
    if (found(COMMIT)) return 'commit';
    if (found(NETWORK)) return 'network';
    if (found(DELETE)) return 'delete';
    return 'run';
  }

  /** The row a request falls on by its kind, or by its own title and text. */
  private ownKindOf(request: Dialled, planFirst: boolean): ActionKind | 'plan' {
    if (request.actionKind === 'outside') return 'outside';
    const kind = request.toolKind;
    if (kind === 'switch_mode') return planFirst ? 'plan' : 'read';
    if (kind !== undefined && SAFE_KINDS.includes(kind)) return 'read';
    if (kind === 'fetch') return 'network';
    if (kind === 'edit') return 'edit';
    if (kind === 'delete' || kind === 'move') return 'delete';
    const text = `${request.title}\n${request.detail ?? ''}`;
    if (kind === 'execute') return this.commandKindOf(text);
    if (SCHEDULE.test(text)) return 'schedule';
    if (SHAPE.test(text)) return 'shape';
    return 'run';
  }

  /**
   * The dial's answer: a plan to approve always asks; otherwise the row's level, the strictest where the command reads as
   * more than one. Tell and go allow the call once; with no option that allows it once (the office never answers
   * "always"), it asks after all.
   */
  dialDecision(
    autonomy: TaskAutonomy,
    request: PermissionRequest & Pick<CommandWords, 'commandParts' | 'caretless'>,
  ): DialDecision {
    const kind = this.actionKindOf(request, autonomy.planFirst);
    const level = kind === 'plan' ? 'ask' : this.strictestLevelOf(autonomy, kind, request);
    const option = level === 'ask' ? undefined : this.allowOnce(request.options);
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

  /** The strictest level of the rows a request reads as: the one named, its own words' and its command's. */
  private strictestLevelOf(
    { levels, planFirst }: TaskAutonomy,
    named: ActionKind,
    request: Dialled,
  ): AutonomyLevel {
    const own = this.ownKindOf(request, planFirst);
    const kinds = [named, ...(own === 'plan' ? [] : [own]), ...this.partKindsOf(request)];
    return this.stricterFirst(kinds.map((kind) => this.levelOf(levels, kind, request)))[0]!;
  }

  private stricterFirst(levels: readonly AutonomyLevel[]): readonly AutonomyLevel[] {
    return levels.toSorted((a, b) => AUTONOMY_LEVELS.indexOf(a) - AUTONOMY_LEVELS.indexOf(b));
  }

  private allowOnce(options: readonly PermissionOption[]): PermissionOption | undefined {
    return options.find((o) => o.kind === 'allow_once');
  }
}
