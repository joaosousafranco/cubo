import type { ToolKind } from '@cubo/contract/kernel/AgentActivity';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  ACTION_KINDS,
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

import type { PermissionOption, PermissionRequest, Task } from './Task';

export type PermissionDecision =
  { readonly outcome: 'selected'; readonly optionId: string } | { readonly outcome: 'cancelled' };

const SAFE_KINDS: readonly ToolKind[] = ['read', 'search', 'think'];

/** How much a task may do alone: the dial's levels and whether it shows its plan first. */
export type TaskAutonomy = { readonly levels: AutonomyLevels; readonly planFirst: boolean };
const PULL_REQUEST = /\bpull[- ]request\b|\bmerge[- ]request\b|\b(?:pr|mr)\s+create\b/i;
const COMMIT = /\bgit\s+(?:-[Cc]\s+\S+\s+|-\S+\s+)*(?:commit|push|tag|merge|rebase|cherry-pick)\b/i;
const NETWORK =
  /\b(?:npm|pnpm|yarn|bun)\s+(?:i|install|add|ci)\b|\bnpx\s|\bpip3?\s+install\b|\buv\s+(?:add|pip)\b|\bcargo\s+(?:add|install)\b|\bgo\s+(?:get|install)\b|\bgem\s+install\b|\b(?:apt|apt-get|brew|choco|winget)\s+install\b|\bdotnet\s+(?:add|restore)\b|\bcurl\b|\bwget\b|\binvoke-webrequest\b|\bgit\s+(?:clone|fetch|pull)\b/i;
const DELETE =
  /(?:^|[\s;&|`(])(?:rm|rmdir|del|rd)\s|\bremove-item\b|\bgit\s+(?:clean|reset\s+--hard)\b/i;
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

  /**
   * Whether a task's dial is the careful preset's, or stricter in every row: such a task is answered by the person alone,
   * never by the floor's director. A custom dial counts when no row lets people do more than the careful preset does.
   */
  isCareful(task: Pick<Task, 'runMode' | 'levels' | 'planFirst'>): boolean {
    const { levels } = this.autonomyOf(task);
    return ACTION_KINDS.every(
      (kind) =>
        AUTONOMY_LEVELS.indexOf(levels[kind]) <=
        AUTONOMY_LEVELS.indexOf(PRESET_LEVELS.careful[kind]),
    );
  }

  /** Whether a standing "always allow" rule may stand in for the dial: not at all under an unreadable pin, only for reads under a careful one. */
  standingCovers(
    pin: EventPinState,
    request: Pick<PermissionRequest, 'toolKind' | 'actionKind' | 'title' | 'detail'>,
  ): boolean {
    if (pin === 'free') return true;
    return pin === 'careful' && this.actionKindOf(request, false) === 'read';
  }

  /** The row of the dial a request falls on; "plan" when it asks to leave plan mode and the task shows its plan first. */
  actionKindOf(
    request: Pick<PermissionRequest, 'toolKind' | 'actionKind' | 'title' | 'detail'>,
    planFirst: boolean,
  ): ActionKind | 'plan' {
    if (request.actionKind === 'outside') return 'outside';
    const kind = request.toolKind;
    if (kind === 'switch_mode') return planFirst ? 'plan' : 'read';
    if (kind !== undefined && SAFE_KINDS.includes(kind)) return 'read';
    if (kind === 'fetch') return 'network';
    if (kind === 'edit') return 'edit';
    if (kind === 'delete' || kind === 'move') return 'delete';
    const text = `${request.title}\n${request.detail ?? ''}`;
    if (kind === 'execute') {
      if (PULL_REQUEST.test(text)) return 'pullRequest';
      if (COMMIT.test(text)) return 'commit';
      if (NETWORK.test(text)) return 'network';
      if (DELETE.test(text)) return 'delete';
      return 'run';
    }
    if (SCHEDULE.test(text)) return 'schedule';
    if (SHAPE.test(text)) return 'shape';
    return 'run';
  }

  /**
   * The dial's answer: a plan to approve always asks; otherwise the row's level. Tell and go allow the call once; with no
   * option that allows it, it asks after all.
   */
  dialDecision(autonomy: TaskAutonomy, request: PermissionRequest): DialDecision {
    const kind = this.actionKindOf(request, autonomy.planFirst);
    const level = kind === 'plan' ? 'ask' : this.levelOf(autonomy.levels, kind, request);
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
    const option =
      request.options.find((o) => o.kind === 'reject_once') ??
      request.options.find((o) => o.kind === 'reject_always');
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
      : (request.options.find((o) => o.kind === 'reject_once') ??
        request.options.find((o) => o.kind === 'reject_always'));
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

  private allowOnce(options: readonly PermissionOption[]): PermissionOption | undefined {
    return (
      options.find((o) => o.kind === 'allow_once') ?? options.find((o) => o.kind === 'allow_always')
    );
  }
}
